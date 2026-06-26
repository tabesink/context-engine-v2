from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import not_found
from app.domain.models import UserRole
from app.document_processing.quality import StructureQualityScorer
from app.schemas.documents import (
    DocumentsPaginatedRequest,
    DocumentsPaginatedResponse,
    DocumentTableRow,
    ProcessingStatusResponse,
    DocumentResponse,
    PaginationInfo,
    PageResponse,
    SectionDetailResponse,
    SourceChunkResponse,
    StructureQualityResponse,
    StructureResponse,
)
from app.services.document_access_policy import DocumentAccessPolicy
from app.services.document_asset_service import DocumentAssetService
from app.services.document_preview_service import DocumentPreviewService
from app.services.processing_status_service import ProcessingStatusService
from app.storage.db import get_session
from app.storage.repositories.documents import DocumentRepository
from app.storage.repositories.document_processing import DocumentProcessingRepository
from app.storage.tables import UserRow

router = APIRouter(prefix="/documents", tags=["documents"])
domain_router = APIRouter(prefix="/lightrag/domains", tags=["documents"])


def document_response(document) -> DocumentResponse:
    return DocumentResponse(
        id=document.id,
        filename=document.filename,
        content_type=document.content_type,
        status=document.status,
        created_at=document.created_at,
        updated_at=document.updated_at,
        metadata=document.meta,
        error_message=document.error_message,
    )


def document_table_row(document) -> DocumentTableRow:
    metadata = document.meta if isinstance(document.meta, dict) else {}
    sanitized_metadata = dict(metadata)
    lightrag = sanitized_metadata.get("lightrag")
    if isinstance(lightrag, dict):
        sanitized_lightrag = dict(lightrag)
        sanitized_lightrag.pop("track_id", None)
        sanitized_metadata["lightrag"] = sanitized_lightrag

    source_path = (
        sanitized_metadata.get("original_path")
        or sanitized_metadata.get("original_filename")
        or document.filename
    )
    content_summary = str(sanitized_metadata.get("summary") or document.filename)
    content_length = _optional_int(sanitized_metadata.get("content_length"))
    chunks_count = _optional_int(
        sanitized_metadata.get("chunks_count")
        or (sanitized_metadata.get("lightrag") or {}).get("chunks_count")
        if isinstance(sanitized_metadata.get("lightrag"), dict)
        else None
    )

    return DocumentTableRow(
        id=document.id,
        file_path=str(source_path),
        filename=document.filename,
        content_type=document.content_type,
        content_summary=content_summary,
        content_length=content_length,
        status=document.status,
        created_at=document.created_at,
        updated_at=document.updated_at,
        chunks_count=chunks_count,
        error_msg=document.error_message,
        metadata=sanitized_metadata,
        operation_id=None,
    )


def _optional_int(value) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return None


@domain_router.post("/{domain_id}/documents/paginated")
def list_domain_documents_paginated(
    domain_id: str,
    request: DocumentsPaginatedRequest,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DocumentsPaginatedResponse:
    repository = DocumentRepository(session)
    documents = repository.list_table_candidates_by_lightrag_domain(domain_id)
    documents = [document for document in documents if document.status != "deleted"]
    if user.role != UserRole.ADMIN.value:
        documents = DocumentAccessPolicy(repository).filter_readable_documents(user, documents)

    if request.q:
        query = request.q.casefold()
        documents = [
            document
            for document in documents
            if query in document.filename.casefold() or query in document.id.casefold()
        ]

    requested_statuses = request.status_filters or (
        [request.status_filter] if request.status_filter else None
    )
    if requested_statuses:
        allowed = set(requested_statuses)
        documents = [document for document in documents if document.status in allowed]

    status_counts: dict[str, int] = {}
    for document in documents:
        status_counts[document.status] = status_counts.get(document.status, 0) + 1

    reverse = request.sort_direction == "desc"
    documents = sorted(
        documents,
        key=lambda document: _document_sort_value(document, request.sort_field),
        reverse=reverse,
    )
    total_count = len(documents)
    start = (request.page - 1) * request.page_size
    page_documents = documents[start : start + request.page_size]
    total_pages = (total_count + request.page_size - 1) // request.page_size if total_count else 0

    return DocumentsPaginatedResponse(
        documents=[document_table_row(document) for document in page_documents],
        pagination=PaginationInfo(
            page=request.page,
            page_size=request.page_size,
            total_count=total_count,
            total_pages=total_pages,
            has_next=request.page < total_pages,
            has_prev=request.page > 1 and total_pages > 0,
        ),
        status_counts=status_counts,
    )


def _document_sort_value(document, sort_field: str):
    if sort_field == "file_path":
        metadata = document.meta if isinstance(document.meta, dict) else {}
        return str(metadata.get("original_path") or metadata.get("original_filename") or document.filename)
    return getattr(document, sort_field)


@router.get("")
def list_documents(
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> list[DocumentResponse]:
    policy = DocumentAccessPolicy(DocumentRepository(session))
    return [document_response(document) for document in policy.list_readable_documents(user)]


@router.get("/{document_id}")
def get_document(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DocumentResponse:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    return document_response(document)


@router.get("/{document_id}/structure")
def get_structure(
    document_id: str,
    include_blocks: bool = Query(default=False),
    include_assets: bool = Query(default=False),
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> StructureResponse:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    processing = DocumentProcessingRepository(session)
    canonical = processing.get_structure(document_id, source_file=document.storage_path)
    if canonical:
        return StructureResponse(
            document_id=document_id,
            tree=_section_tree(canonical.sections),
            source="document_structure",
            pages=[page.model_dump() for page in canonical.pages],
            sections=[section.model_dump() for section in canonical.sections],
            blocks=[block.model_dump() for block in canonical.blocks] if include_blocks else [],
            source_chunks=[chunk.model_dump() for chunk in canonical.source_chunks],
            assets=[asset.model_dump() for asset in canonical.assets] if include_assets else [],
        )
    raise not_found("Document structure not found")


def _section_tree(sections) -> list[dict]:
    by_parent: dict[str | None, list] = {}
    for section in sections:
        by_parent.setdefault(section.parent_section_id, []).append(section)

    def build(parent_id: str | None) -> list[dict]:
        return [
            {
                "section_id": section.section_id,
                "title": section.title,
                "level": section.level,
                "page_start": section.page_start,
                "page_end": section.page_end,
                "children": build(section.section_id),
            }
            for section in by_parent.get(parent_id, [])
        ]

    return build(None)


@router.get("/{document_id}/processing-status")
def get_processing_status(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProcessingStatusResponse:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    return ProcessingStatusService(session).for_document(document)


@router.get("/{document_id}/structure-quality")
def get_structure_quality(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> StructureQualityResponse:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    structure = DocumentProcessingRepository(session).get_structure(
        document_id,
        source_file=document.storage_path,
    )
    if not structure:
        raise not_found("Document structure not found")
    quality = StructureQualityScorer().score(structure)
    return StructureQualityResponse(document_id=document_id, **quality.model_dump())


@router.get("/{document_id}/sections/{section_id}")
def get_section(
    document_id: str,
    section_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SectionDetailResponse:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    structure = DocumentProcessingRepository(session).get_structure(
        document_id,
        source_file=document.storage_path,
    )
    if not structure:
        raise not_found("Document section not found")

    section = next((item for item in structure.sections if item.section_id == section_id), None)
    if not section:
        raise not_found("Document section not found")

    blocks = [block for block in structure.blocks if block.section_id == section_id]
    chunks = [chunk for chunk in structure.source_chunks if chunk.section_id == section_id]
    block_ids = {block.block_id for block in blocks}
    chunk_ids = {chunk.chunk_id for chunk in chunks}
    assets = [
        asset
        for asset in structure.assets
        if asset.section_id == section_id
        or asset.block_id in block_ids
        or asset.chunk_id in chunk_ids
    ]
    return SectionDetailResponse(
        document_id=document_id,
        section=section.model_dump(),
        blocks=[block.model_dump() for block in blocks],
        source_chunks=[chunk.model_dump() for chunk in chunks],
        assets=[asset.model_dump() for asset in assets],
    )


@router.get("/{document_id}/assets")
def list_assets(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> list[dict]:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    structure = DocumentProcessingRepository(session).get_structure(
        document_id,
        source_file=document.storage_path,
    )
    if not structure:
        raise not_found("Document assets not found")
    return [asset.model_dump() for asset in structure.assets]


@router.get("/{document_id}/assets/{asset_id}")
def get_asset(
    document_id: str,
    asset_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> FileResponse:
    asset = DocumentAssetService(
        access_policy=DocumentAccessPolicy(DocumentRepository(session)),
        assets=DocumentProcessingRepository(session),
    ).get_asset_file(user=user, document_id=document_id, asset_id=asset_id)
    return FileResponse(asset.path, media_type=asset.media_type, filename=asset.filename)


@router.get("/{document_id}/assets/{asset_id}/thumbnail")
def get_asset_thumbnail(
    document_id: str,
    asset_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> FileResponse:
    asset = DocumentAssetService(
        access_policy=DocumentAccessPolicy(DocumentRepository(session)),
        assets=DocumentProcessingRepository(session),
    ).get_asset_file(user=user, document_id=document_id, asset_id=asset_id, thumbnail=True)
    return FileResponse(asset.path, media_type=asset.media_type, filename=asset.filename)


@router.get("/{document_id}/preview")
def get_document_preview(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> FileResponse:
    preview = DocumentPreviewService(
        access_policy=DocumentAccessPolicy(DocumentRepository(session)),
    ).get_preview_file(user=user, document_id=document_id)
    response = FileResponse(
        preview.path,
        media_type=preview.media_type,
        filename=preview.filename,
    )
    response.headers["Content-Disposition"] = f'inline; filename="{preview.filename}"'
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, no-store"
    return response


@router.get("/{document_id}/chunks")
def list_source_chunks(
    document_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> list[SourceChunkResponse]:
    document = DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    structure = DocumentProcessingRepository(session).get_structure(
        document_id,
        source_file=document.storage_path,
    )
    if not structure:
        raise not_found("Document source chunks not found")
    return [SourceChunkResponse(**chunk.model_dump()) for chunk in structure.source_chunks]


@router.get("/{document_id}/chunks/{chunk_id}")
def get_source_chunk(
    document_id: str,
    chunk_id: str,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SourceChunkResponse:
    DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    chunk = DocumentProcessingRepository(session).get_source_chunk(document_id, chunk_id)
    if not chunk:
        raise not_found("Document source chunk not found")
    return SourceChunkResponse(**chunk.model_dump())


@router.get("/{document_id}/pages/{page_number}")
def get_page(
    document_id: str,
    page_number: int,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PageResponse:
    DocumentAccessPolicy(DocumentRepository(session)).get_readable_document_or_404(
        user=user,
        document_id=document_id,
    )
    page = DocumentProcessingRepository(session).get_page(document_id, page_number)
    if not page:
        raise not_found("Page not found")
    return PageResponse(
        document_id=document_id,
        page_number=page_number,
        text=page.text or "",
        metadata=page.metadata,
    )

