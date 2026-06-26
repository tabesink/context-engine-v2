from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.domain.models import DocumentStatus


class DocumentResponse(BaseModel):
    id: str
    filename: str
    content_type: str
    status: DocumentStatus
    created_at: datetime
    updated_at: datetime
    metadata: dict = Field(default_factory=dict)
    error_message: str | None = None


class DocumentsPaginatedRequest(BaseModel):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=50, ge=1, le=500)
    sort_field: Literal["created_at", "updated_at", "id", "file_path"] = "updated_at"
    sort_direction: Literal["asc", "desc"] = "desc"
    status_filter: str | None = None
    status_filters: list[str] | None = None
    q: str | None = None


class DocumentTableRow(BaseModel):
    id: str
    file_path: str
    filename: str
    content_type: str | None = None
    content_summary: str
    content_length: int | None = None
    status: str
    created_at: datetime
    updated_at: datetime
    chunks_count: int | None = None
    error_msg: str | None = None
    metadata: dict = Field(default_factory=dict)
    operation_id: str | None = None


class PaginationInfo(BaseModel):
    page: int
    page_size: int
    total_count: int
    total_pages: int
    has_next: bool
    has_prev: bool


class DocumentsPaginatedResponse(BaseModel):
    documents: list[DocumentTableRow]
    pagination: PaginationInfo
    status_counts: dict[str, int] = Field(default_factory=dict)


class DeleteDomainDocumentsRequest(BaseModel):
    doc_ids: list[str] = Field(default_factory=list)


class DeleteDomainDocumentFailure(BaseModel):
    id: str
    error: str


class DeleteDomainDocumentsResponse(BaseModel):
    deleted: list[str] = Field(default_factory=list)
    failed: list[DeleteDomainDocumentFailure] = Field(default_factory=list)


class UploadOperationResponse(BaseModel):
    id: str
    type: str
    status: str
    stage: str | None = None
    message: str | None = None


class UploadResponse(BaseModel):
    document: DocumentResponse
    operation_id: str | None = None
    operation: UploadOperationResponse | None = None
    status_url: str | None = None


class ProcessingDocumentStatus(BaseModel):
    document_id: str
    filename: str
    status: DocumentStatus
    stage: str | None = None
    progress: int | None = None
    message: str | None = None
    public_error_code: str | None = None
    action: str | None = None
    reference_id: str | None = None
    lifecycle_state: str
    lightrag_started: bool = False
    can_retry: bool
    can_cancel: bool = False
    is_stale: bool = False
    operation_id: str | None = None
    operation_status: str | None = None
    updated_at: datetime


class ProcessingDomainStatus(BaseModel):
    domain_id: str | None = None
    state: str | None = None
    is_busy: bool
    is_stale: bool = False


class ProcessingDiagnostics(BaseModel):
    last_remote_status: str | None = None
    last_remote_check_at: str | None = None
    is_stale: bool = False


class ProcessingStatusResponse(BaseModel):
    document: ProcessingDocumentStatus
    domain: ProcessingDomainStatus
    diagnostics: ProcessingDiagnostics = Field(default_factory=ProcessingDiagnostics)


class DomainDocumentsProcessingStatusResponse(BaseModel):
    domain: ProcessingDomainStatus
    documents: list[ProcessingDocumentStatus]


class PageResponse(BaseModel):
    document_id: str
    page_number: int
    text: str
    metadata: dict = Field(default_factory=dict)


class StructureResponse(BaseModel):
    document_id: str
    tree: list[dict]
    source: str = "navigation"
    pages: list[dict] = Field(default_factory=list)
    sections: list[dict] = Field(default_factory=list)
    blocks: list[dict] = Field(default_factory=list)
    source_chunks: list[dict] = Field(default_factory=list)
    assets: list[dict] = Field(default_factory=list)


class StructureQualityResponse(BaseModel):
    document_id: str
    heading_count: int
    section_count: int
    block_count: int
    asset_count: int
    has_toc: bool
    has_page_ranges: bool
    has_deep_hierarchy: bool
    unsectioned_block_ratio: float
    invalid_page_range_count: int
    score: float
    reasons: list[str] = Field(default_factory=list)


class SectionDetailResponse(BaseModel):
    document_id: str
    section: dict
    blocks: list[dict] = Field(default_factory=list)
    source_chunks: list[dict] = Field(default_factory=list)
    assets: list[dict] = Field(default_factory=list)


class SourceChunkResponse(BaseModel):
    chunk_id: str
    document_id: str
    section_id: str | None = None
    block_ids: list[str]
    text: str
    page_start: int | None = None
    page_end: int | None = None
    asset_ids: list[str] = Field(default_factory=list)
    metadata: dict = Field(default_factory=dict)

