from pathlib import Path
from typing import Any, Callable, Protocol
from urllib.parse import urlparse

import httpx

from app.document_processing.docling_parser import AssetExtractor, DoclingAssetPayload
from app.document_processing.models import DocumentStructure
from app.document_processing.models import SourceChunk
from app.document_processing.reducto_normalizer import normalize_reducto_payload


class ReductoClientLike(Protocol):
    def parse_document(self, *, source_path: Path, config: dict[str, Any]) -> dict[str, Any]:
        ...


class ReductoDocumentParser:
    def __init__(
        self,
        *,
        reducto_client: ReductoClientLike,
        parser_profile_id: str,
        parser_config: dict[str, Any] | None,
        parser_version: str | None = None,
        asset_extractor: AssetExtractor | None = None,
        asset_downloader: Callable[[str], bytes] | None = None,
    ):
        self._reducto_client = reducto_client
        self._parser_profile_id = parser_profile_id
        self._parser_config = parser_config or {}
        self._parser_version = parser_version
        self._asset_extractor = asset_extractor or AssetExtractor()
        self._asset_downloader = asset_downloader or self._download_asset_bytes

    def parse(self, *, document_id: str, source_path: Path) -> DocumentStructure:
        payload = self._reducto_client.parse_document(
            source_path=source_path,
            config=self._parser_config,
        )
        structure = normalize_reducto_payload(
            document_id=document_id,
            source_file=source_path.name,
            payload=payload,
            parser_profile=self._parser_profile_id,
            parser_version=self._parser_version,
        )
        return self._materialize_remote_assets(structure=structure)

    def _materialize_remote_assets(self, *, structure: DocumentStructure) -> DocumentStructure:
        payloads: list[DoclingAssetPayload] = []
        provider_url_by_asset_id: dict[str, str] = {}
        asset_ids_by_block_id: dict[str, list[str]] = {}
        warnings = list(structure.warnings)
        next_index = len(structure.assets) + 1

        for block in structure.blocks:
            provider_image_url = str(block.metadata.get("provider_image_url") or "").strip()
            if not provider_image_url or block.type not in {"figure", "table"}:
                continue

            asset_id = f"{structure.document_id}-asset-{next_index}"
            try:
                bytes_data = self._asset_downloader(provider_image_url)
            except Exception:
                warnings.append(f"Failed to download Reducto asset for block {block.block_id}: {provider_image_url}")
                continue

            next_index += 1
            asset_ids_by_block_id.setdefault(block.block_id, []).append(asset_id)
            provider_url_by_asset_id[asset_id] = provider_image_url
            payloads.append(
                DoclingAssetPayload(
                    asset_id=asset_id,
                    filename=self._asset_filename(asset_id=asset_id, provider_url=provider_image_url),
                    bytes_data=bytes_data,
                    asset_type="table_image" if block.type == "table" else "figure",
                    mime_type="image/png",
                    page_number=block.page_start,
                    section_id=block.section_id,
                    block_id=block.block_id,
                    caption=block.text or None,
                    bbox=block.bbox,
                )
            )

        if not payloads:
            if warnings == structure.warnings:
                return structure
            return structure.model_copy(update={"warnings": warnings})

        extracted_assets = self._asset_extractor.extract(document_id=structure.document_id, assets=payloads)
        updated_assets = [
            asset.model_copy(
                update={
                    "metadata": {
                        **asset.metadata,
                        "provider_asset_url": provider_url_by_asset_id.get(asset.asset_id),
                    }
                }
            )
            for asset in extracted_assets
        ]
        block_index = {block.block_id: block for block in structure.blocks}
        updated_blocks = []
        for block in structure.blocks:
            if block.block_id not in asset_ids_by_block_id:
                updated_blocks.append(block)
                continue
            updated_blocks.append(
                block.model_copy(
                    update={
                        "asset_ids": [*block.asset_ids, *asset_ids_by_block_id[block.block_id]],
                    }
                )
            )
        updated_chunks = [
            self._updated_chunk_assets(chunk=chunk, block_index=block_index, asset_ids_by_block_id=asset_ids_by_block_id)
            for chunk in structure.source_chunks
        ]

        return structure.model_copy(
            update={
                "assets": [*structure.assets, *updated_assets],
                "blocks": updated_blocks,
                "source_chunks": updated_chunks,
                "warnings": warnings,
            }
        )

    def _updated_chunk_assets(
        self,
        *,
        chunk: SourceChunk,
        block_index: dict[str, Any],
        asset_ids_by_block_id: dict[str, list[str]],
    ) -> SourceChunk:
        new_asset_ids: list[str] = []
        for block_id in chunk.block_ids:
            if block_id in asset_ids_by_block_id:
                new_asset_ids.extend(asset_ids_by_block_id[block_id])
            elif block_id in block_index:
                new_asset_ids.extend(getattr(block_index[block_id], "asset_ids", []))
        if not new_asset_ids:
            return chunk
        merged = list(dict.fromkeys([*chunk.asset_ids, *new_asset_ids]))
        return chunk.model_copy(update={"asset_ids": merged})

    def _download_asset_bytes(self, provider_url: str) -> bytes:
        response = httpx.get(provider_url, timeout=20.0)
        response.raise_for_status()
        return response.content

    def _asset_filename(self, *, asset_id: str, provider_url: str) -> str:
        suffix = Path(urlparse(provider_url).path).suffix.lower()
        if suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
            suffix = ".png"
        return f"{asset_id}{suffix}"
