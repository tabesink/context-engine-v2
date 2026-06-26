from app.document_processing.chunk_builder import StructureAwareChunkBuilder
from app.document_processing.models import DocumentAsset, DocumentStructure, SourceChunk
from app.document_processing.quality import StructureQualityScorer


class CanonicalStructureFinalizer:
    """Finalizes parser output into the canonical Document Structure contract."""

    def __init__(
        self,
        *,
        chunk_builder: StructureAwareChunkBuilder | None = None,
        quality_scorer: StructureQualityScorer | None = None,
    ) -> None:
        self.chunk_builder = chunk_builder or StructureAwareChunkBuilder()
        self.quality_scorer = quality_scorer or StructureQualityScorer()

    def finalize(self, structure: DocumentStructure) -> DocumentStructure:
        warnings = list(structure.warnings)
        if structure.source_chunks and self._valid_source_chunks(structure):
            finalized = self._assign_assets_to_parser_chunks(structure)
        else:
            if structure.source_chunks:
                warnings.append("parser source chunks were invalid and rebuilt from document blocks")
            finalized = self.chunk_builder.build(structure.model_copy(update={"warnings": warnings}))

        return finalized.model_copy(update={"quality": self.quality_scorer.score(finalized)})

    def _valid_source_chunks(self, structure: DocumentStructure) -> bool:
        page_numbers = {page.page_number for page in structure.pages}
        section_ids = {section.section_id for section in structure.sections}
        block_ids = {block.block_id for block in structure.blocks}
        asset_ids = {asset.asset_id for asset in structure.assets}
        seen_chunk_ids: set[str] = set()

        for chunk in structure.source_chunks:
            if not self._valid_chunk_id(chunk, seen_chunk_ids):
                return False
            seen_chunk_ids.add(chunk.chunk_id)
            if chunk.document_id != structure.document_id:
                return False
            if not chunk.text.strip() and not chunk.asset_ids:
                return False
            if chunk.section_id is not None and chunk.section_id not in section_ids:
                return False
            if not set(chunk.block_ids).issubset(block_ids):
                return False
            if not set(chunk.asset_ids).issubset(asset_ids):
                return False
            if not self._valid_page_range(chunk, page_numbers):
                return False
        return True

    def _valid_chunk_id(self, chunk: SourceChunk, seen_chunk_ids: set[str]) -> bool:
        return bool(chunk.chunk_id.strip()) and chunk.chunk_id not in seen_chunk_ids

    def _valid_page_range(self, chunk: SourceChunk, page_numbers: set[int]) -> bool:
        if chunk.page_start is None and chunk.page_end is None:
            return True
        if chunk.page_start is None or chunk.page_end is None:
            return False
        if chunk.page_start > chunk.page_end:
            return False
        if not page_numbers:
            return True
        return chunk.page_start in page_numbers and chunk.page_end in page_numbers

    def _assign_assets_to_parser_chunks(self, structure: DocumentStructure) -> DocumentStructure:
        chunk_by_asset_id: dict[str, str] = {}
        chunks_by_block_id: dict[str, str] = {}
        for chunk in structure.source_chunks:
            for asset_id in chunk.asset_ids:
                chunk_by_asset_id.setdefault(asset_id, chunk.chunk_id)
            for block_id in chunk.block_ids:
                chunks_by_block_id.setdefault(block_id, chunk.chunk_id)

        assets: list[DocumentAsset] = []
        for asset in structure.assets:
            chunk_id = (
                chunk_by_asset_id.get(asset.asset_id)
                or (chunks_by_block_id.get(asset.block_id) if asset.block_id else None)
                or asset.chunk_id
            )
            assets.append(asset.model_copy(update={"chunk_id": chunk_id}))
        return structure.model_copy(update={"assets": assets})
