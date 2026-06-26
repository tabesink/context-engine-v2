from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.document_processing.models import (
    DocumentAsset,
    DocumentBlock,
    DocumentPage,
    DocumentSection,
    DocumentStructure,
    SourceChunk,
)
from app.storage.tables import (
    DocumentRow,
    DocumentAssetRow,
    DocumentBlockRow,
    DocumentPageRow,
    DocumentSectionRow,
    DocumentSourceChunkRow,
)


class DocumentProcessingRepository:
    def __init__(self, session: Session):
        self.session = session

    def save_structure(self, structure: DocumentStructure) -> None:
        document_id = structure.document_id
        for table in (
            DocumentAssetRow,
            DocumentSourceChunkRow,
            DocumentBlockRow,
            DocumentSectionRow,
            DocumentPageRow,
        ):
            self.session.execute(delete(table).where(table.document_id == document_id))

        for page in structure.pages:
            self.session.add(self._page_row(document_id, page))
        for section in structure.sections:
            self.session.add(self._section_row(section))
        for block in structure.blocks:
            self.session.add(self._block_row(block))
        for chunk in structure.source_chunks:
            self.session.add(self._chunk_row(chunk))
        for asset in structure.assets:
            self.session.add(self._asset_row(asset))
        self._save_parser_details(structure)
        self.session.commit()

    def get_structure(self, document_id: str, *, source_file: str = "") -> DocumentStructure | None:
        pages = [
            self._page_model(row)
            for row in self.session.scalars(
                select(DocumentPageRow)
                .where(DocumentPageRow.document_id == document_id)
                .order_by(DocumentPageRow.page_number)
            )
        ]
        sections = [
            self._section_model(row)
            for row in self.session.scalars(
                select(DocumentSectionRow).where(DocumentSectionRow.document_id == document_id)
            )
        ]
        blocks = [
            self._block_model(row)
            for row in self.session.scalars(
                select(DocumentBlockRow).where(DocumentBlockRow.document_id == document_id)
            )
        ]
        chunks = [
            self._chunk_model(row)
            for row in self.session.scalars(
                select(DocumentSourceChunkRow).where(DocumentSourceChunkRow.document_id == document_id)
            )
        ]
        assets = [
            self._asset_model(row)
            for row in self.session.scalars(
                select(DocumentAssetRow).where(DocumentAssetRow.document_id == document_id)
            )
        ]
        if not any((pages, sections, blocks, chunks, assets)):
            return None
        parser_details = self._load_parser_details(document_id)
        return DocumentStructure(
            document_id=document_id,
            source_file=source_file,
            parser=parser_details["parser"],
            parser_profile=parser_details["parser_profile"],
            parser_job_id=parser_details["parser_job_id"],
            parser_version=parser_details["parser_version"],
            parser_metadata=parser_details["parser_metadata"],
            pages=pages,
            sections=sections,
            blocks=blocks,
            source_chunks=chunks,
            assets=assets,
        )

    def get_page(self, document_id: str, page_number: int) -> DocumentPage | None:
        row = self.session.scalars(
            select(DocumentPageRow).where(
                DocumentPageRow.document_id == document_id,
                DocumentPageRow.page_number == page_number,
            )
        ).first()
        return self._page_model(row) if row else None

    def get_source_chunk(self, document_id: str, chunk_id: str) -> SourceChunk | None:
        row = self.session.get(DocumentSourceChunkRow, chunk_id)
        if not row or row.document_id != document_id:
            return None
        return self._chunk_model(row)

    def list_assets_for_chunks(self, chunk_ids: list[str]) -> list[DocumentAsset]:
        if not chunk_ids:
            return []
        rows = self.session.scalars(
            select(DocumentAssetRow).where(DocumentAssetRow.chunk_id.in_(chunk_ids))
        )
        return [self._asset_model(row) for row in rows]

    def get_asset(self, document_id: str, asset_id: str) -> DocumentAsset | None:
        row = self.session.get(DocumentAssetRow, asset_id)
        if not row or row.document_id != document_id:
            return None
        return self._asset_model(row)

    def count_by_document_ids(self, document_ids: list[str]) -> dict[str, int]:
        if not document_ids:
            return {"pages": 0, "sections": 0, "blocks": 0, "chunks": 0, "assets": 0}
        return {
            "pages": self._count_rows(DocumentPageRow, document_ids),
            "sections": self._count_rows(DocumentSectionRow, document_ids),
            "blocks": self._count_rows(DocumentBlockRow, document_ids),
            "chunks": self._count_rows(DocumentSourceChunkRow, document_ids),
            "assets": self._count_rows(DocumentAssetRow, document_ids),
        }

    def delete_by_document_ids(self, document_ids: list[str]) -> dict[str, int]:
        if not document_ids:
            return {"assets": 0, "chunks": 0, "blocks": 0, "sections": 0, "pages": 0}
        deleted = {
            "assets": self._delete_rows(DocumentAssetRow, document_ids),
            "chunks": self._delete_rows(DocumentSourceChunkRow, document_ids),
            "blocks": self._delete_rows(DocumentBlockRow, document_ids),
            "sections": self._delete_rows(DocumentSectionRow, document_ids),
            "pages": self._delete_rows(DocumentPageRow, document_ids),
        }
        self.session.commit()
        return deleted

    def _count_rows(self, table, document_ids: list[str]) -> int:
        return int(
            self.session.scalar(
                select(func.count()).select_from(table).where(table.document_id.in_(document_ids))
            )
            or 0
        )

    def _delete_rows(self, table, document_ids: list[str]) -> int:
        result = self.session.execute(delete(table).where(table.document_id.in_(document_ids)))
        return int(result.rowcount or 0)

    def _section_row(self, section: DocumentSection) -> DocumentSectionRow:
        return DocumentSectionRow(
            id=section.section_id,
            document_id=section.document_id,
            parent_section_id=section.parent_section_id,
            title=section.title,
            level=section.level,
            page_start=section.page_start,
            page_end=section.page_end,
            block_ids=section.block_ids,
            child_section_ids=section.child_section_ids,
            source=section.source,
            confidence=section.confidence,
        )

    def _page_row(self, document_id: str, page: DocumentPage) -> DocumentPageRow:
        return DocumentPageRow(
            id=f"{document_id}:page:{page.page_number}",
            document_id=document_id,
            page_number=page.page_number,
            width=page.width,
            height=page.height,
            text=page.text,
            meta=page.metadata,
        )

    def _page_model(self, row: DocumentPageRow) -> DocumentPage:
        return DocumentPage(
            page_number=row.page_number,
            width=row.width,
            height=row.height,
            text=row.text,
            metadata=row.meta or {},
        )

    def _section_model(self, row: DocumentSectionRow) -> DocumentSection:
        return DocumentSection(
            section_id=row.id,
            document_id=row.document_id,
            parent_section_id=row.parent_section_id,
            title=row.title,
            level=row.level,
            page_start=row.page_start,
            page_end=row.page_end,
            block_ids=row.block_ids,
            child_section_ids=row.child_section_ids,
            source=row.source,
            confidence=row.confidence,
        )

    def _block_row(self, block: DocumentBlock) -> DocumentBlockRow:
        return DocumentBlockRow(
            id=block.block_id,
            document_id=block.document_id,
            section_id=block.section_id,
            type=block.type,
            text=block.text,
            page_start=block.page_start,
            page_end=block.page_end,
            bbox=block.bbox,
            reading_order=block.reading_order,
            asset_ids=block.asset_ids,
            meta=block.metadata,
        )

    def _block_model(self, row: DocumentBlockRow) -> DocumentBlock:
        return DocumentBlock(
            block_id=row.id,
            document_id=row.document_id,
            section_id=row.section_id,
            type=row.type,
            text=row.text,
            page_start=row.page_start,
            page_end=row.page_end,
            bbox=row.bbox,
            reading_order=row.reading_order,
            asset_ids=row.asset_ids,
            metadata=row.meta or {},
        )

    def _chunk_row(self, chunk: SourceChunk) -> DocumentSourceChunkRow:
        return DocumentSourceChunkRow(
            id=chunk.chunk_id,
            document_id=chunk.document_id,
            section_id=chunk.section_id,
            block_ids=chunk.block_ids,
            text=chunk.text,
            page_start=chunk.page_start,
            page_end=chunk.page_end,
            asset_ids=chunk.asset_ids,
            meta=chunk.metadata,
        )

    def _asset_row(self, asset: DocumentAsset) -> DocumentAssetRow:
        return DocumentAssetRow(
            id=asset.asset_id,
            document_id=asset.document_id,
            section_id=asset.section_id,
            block_id=asset.block_id,
            chunk_id=asset.chunk_id,
            asset_type=asset.asset_type,
            storage_path=asset.storage_path,
            thumbnail_path=asset.thumbnail_path,
            mime_type=asset.mime_type,
            content_hash=asset.content_hash,
            page_number=asset.page_number,
            caption=asset.caption,
            nearby_text=asset.nearby_text,
            bbox=asset.bbox,
            generated_description=asset.generated_description,
            ocr_text=asset.ocr_text,
            meta=asset.metadata,
        )

    def _chunk_model(self, row: DocumentSourceChunkRow) -> SourceChunk:
        return SourceChunk(
            chunk_id=row.id,
            document_id=row.document_id,
            section_id=row.section_id,
            block_ids=row.block_ids,
            text=row.text,
            page_start=row.page_start,
            page_end=row.page_end,
            asset_ids=row.asset_ids,
            metadata=row.meta,
        )

    def _asset_model(self, row: DocumentAssetRow) -> DocumentAsset:
        return DocumentAsset(
            asset_id=row.id,
            document_id=row.document_id,
            section_id=row.section_id,
            block_id=row.block_id,
            chunk_id=row.chunk_id,
            asset_type=row.asset_type,
            storage_path=row.storage_path,
            thumbnail_path=row.thumbnail_path,
            mime_type=row.mime_type,
            content_hash=row.content_hash,
            page_number=row.page_number,
            caption=row.caption,
            nearby_text=row.nearby_text,
            bbox=row.bbox,
            generated_description=row.generated_description,
            ocr_text=row.ocr_text,
            metadata=row.meta or {},
        )

    def _save_parser_details(self, structure: DocumentStructure) -> None:
        document = self.session.get(DocumentRow, structure.document_id)
        if document is None:
            return
        metadata = dict(document.meta or {})
        metadata["document_parser"] = {
            "provider": structure.parser,
            "profile": structure.parser_profile,
            "job_id": structure.parser_job_id,
            "version": structure.parser_version,
            "metadata": structure.parser_metadata,
        }
        document.meta = metadata

    def _load_parser_details(self, document_id: str) -> dict:
        document = self.session.get(DocumentRow, document_id)
        metadata = document.meta if document and isinstance(document.meta, dict) else {}
        parser = metadata.get("document_parser", {}) if isinstance(metadata, dict) else {}
        if not isinstance(parser, dict):
            parser = {}
        return {
            "parser": str(parser.get("provider") or "docling"),
            "parser_profile": parser.get("profile"),
            "parser_job_id": parser.get("job_id"),
            "parser_version": parser.get("version"),
            "parser_metadata": parser.get("metadata")
            if isinstance(parser.get("metadata"), dict)
            else {},
        }
