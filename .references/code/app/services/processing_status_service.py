from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.errors import not_found
from app.core.logging import redact_text
from app.domain.models import DocumentStatus, JobStatus
from app.schemas.documents import (
    DomainDocumentsProcessingStatusResponse,
    ProcessingDiagnostics,
    ProcessingDocumentStatus,
    ProcessingDomainStatus,
    ProcessingStatusResponse,
)
from app.storage.repositories.documents import DocumentRepository
from app.storage.repositories.jobs import JobRepository
from app.storage.tables import DocumentRow, JobRow


ACTIVE_DOCUMENT_STATUSES = {DocumentStatus.UPLOADED.value, DocumentStatus.INDEXING.value}
ACTIVE_OPERATION_STATUSES = {"queued", "running"}
STALE_THRESHOLD = timedelta(minutes=10)
PARSER_STAGES = {
    "validate_parser_provider",
    "upload_to_parser_provider",
    "parse_document_structure",
    "normalize_canonical_structure",
    "persist_canonical_structure",
}
LIGHTRAG_SUBMISSION_STAGES = {"submit_to_lightrag"}
REMOTE_INDEXING_STAGES = {"poll_remote_indexing"}
PUBLIC_ERROR_CODE_FALLBACK = "knowledge_base_unavailable"
PUBLIC_ERROR_MESSAGES = {
    "knowledge_base_unavailable": "The knowledge base could not finish processing this document.",
    "document_parse_failed": "The document could not be prepared for the knowledge base.",
    "indexing_timed_out": "Indexing took too long and was stopped.",
    "configuration_required": "Knowledge base configuration is missing.",
}
PUBLIC_ACTIONS = {
    "knowledge_base_unavailable": "contact_admin",
    "document_parse_failed": "retry",
    "indexing_timed_out": "retry",
    "configuration_required": "contact_admin",
}


class ProcessingStatusService:
    """Own document processing read projection and ingestion-status mutations."""

    def __init__(self, session: Session):
        self.documents = DocumentRepository(session)
        self.jobs = JobRepository(session)

    def mark_queued(
        self,
        *,
        document_id: str,
        operation_id: str,
        message: str = "Queued for processing",
    ) -> None:
        document, operation = self._load(document_id, operation_id)
        self.documents.update_status(document, DocumentStatus.INDEXING)
        self.jobs.set_status(
            operation,
            JobStatus.QUEUED,
            stage="register_upload",
            message=message,
            error_message=None,
        )

    def mark_running(self, *, document_id: str, operation_id: str, stage: str, message: str) -> None:
        document, operation = self._load(document_id, operation_id)
        self.documents.update_status(document, DocumentStatus.INDEXING)
        self.jobs.mark_operation_running(operation, stage=stage, message=message)

    def mark_waiting_remote(self, *, document_id: str, operation_id: str, message: str) -> None:
        self.mark_running(
            document_id=document_id,
            operation_id=operation_id,
            stage="poll_remote_indexing",
            message=message,
        )

    def mark_succeeded(self, *, document_id: str, operation_id: str) -> None:
        document, operation = self._load(document_id, operation_id)
        self.documents.update_status(document, DocumentStatus.READY)
        self.jobs.mark_operation_succeeded(operation, stage="complete", message="Ready")

    def mark_failed(self, *, document_id: str, operation_id: str, error_message: str) -> None:
        document, operation = self._load(document_id, operation_id)
        self.documents.update_status(document, DocumentStatus.FAILED, error_message=error_message)
        self.jobs.mark_operation_failed(
            operation,
            error_message=error_message,
            stage="failed",
            message=error_message,
        )

    def reconcile_remote_status(
        self,
        *,
        document_id: str,
        remote_status: str,
        error_message: str | None = None,
        operation_metadata: dict | None = None,
    ) -> None:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        operation = self._latest_operation(document_id)
        if remote_status == "ready":
            self.documents.update_status(document, DocumentStatus.READY)
            if operation is not None:
                self.jobs.mark_operation_succeeded(operation, stage="complete", message="Ready")
            return
        if remote_status == "failed":
            message = error_message or "Document ingestion failed"
            self.documents.update_status(document, DocumentStatus.FAILED, error_message=message)
            if operation is not None:
                self.jobs.mark_operation_failed(
                    operation,
                    error_message=message,
                    stage="failed",
                    message=message,
                )
            return
        if remote_status == "indexing":
            self.documents.update_status(document, DocumentStatus.INDEXING)
            if operation is not None:
                self.jobs.mark_operation_running(
                    operation,
                    metadata=operation_metadata,
                    stage="poll_remote_indexing",
                    message="Waiting for LightRAG to finish indexing",
                )

    def for_document(self, document: DocumentRow) -> ProcessingStatusResponse:
        operation = self._latest_operation(document.id)
        diagnostics = self._diagnostics(document)
        document_status = self._document_status(document, operation, diagnostics)
        return ProcessingStatusResponse(
            document=document_status,
            domain=self._domain_status(document, [document_status]),
            diagnostics=diagnostics,
        )

    def for_domain_documents(
        self, *, domain_id: str, documents: list[DocumentRow]
    ) -> DomainDocumentsProcessingStatusResponse:
        operations = self._latest_operations_by_document_id([document.id for document in documents])
        rows = [
            self._document_status(document, operations.get(document.id), self._diagnostics(document))
            for document in documents
        ]
        return DomainDocumentsProcessingStatusResponse(
            domain=ProcessingDomainStatus(domain_id=domain_id, is_busy=any(row_is_busy(row) for row in rows)),
            documents=rows,
        )

    def domain_summary(self, *, domain_id: str, documents: list[DocumentRow]) -> ProcessingDomainStatus:
        rows = self.for_domain_documents(domain_id=domain_id, documents=documents).documents
        return ProcessingDomainStatus(domain_id=domain_id, is_busy=any(row_is_busy(row) for row in rows))

    def _latest_operation(self, document_id: str) -> JobRow | None:
        return self.jobs.latest_by_document_ids([document_id]).get(document_id)

    def _latest_operations_by_document_id(self, document_ids: list[str]) -> dict[str, JobRow]:
        return self.jobs.latest_by_document_ids(document_ids)

    def _load(self, document_id: str, operation_id: str) -> tuple[DocumentRow, JobRow]:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        operation = self.jobs.get(operation_id)
        if not operation:
            raise not_found("Operation not found")
        return document, operation

    def _document_status(
        self,
        document: DocumentRow,
        operation: JobRow | None,
        diagnostics: ProcessingDiagnostics,
    ) -> ProcessingDocumentStatus:
        operation_updated_at = operation.updated_at if operation is not None else None
        updated_at = max_datetime(document.updated_at, operation_updated_at)
        stage = self._stage(document, operation)
        operation_status = operation.status if operation is not None else None
        lifecycle_state = self._lifecycle_state(document=document, stage=stage, operation_status=operation_status)
        lightrag = self._lightrag_metadata(document)
        stale_reference = (
            operation.updated_at
            if operation is not None and operation_status in ACTIVE_OPERATION_STATUSES
            else updated_at
        )
        is_stale = self._is_stale(
            lifecycle_state=lifecycle_state,
            updated_at=stale_reference,
            diagnostics=diagnostics,
        )
        progress = self._progress(operation)
        public_error_code = self._public_error_code(
            document=document,
            operation=operation,
            lifecycle_state=lifecycle_state,
        )
        public_error_message = PUBLIC_ERROR_MESSAGES.get(public_error_code) if public_error_code else None
        message = public_error_message or self._message(document, operation)
        lightrag_started = lifecycle_state in {"lightrag_submission", "remote_indexing", "ready"} or (
            self._has_lightrag_track(lightrag)
            and lifecycle_state in {"queued", "parser", "unknown"}
        )
        can_cancel = operation_status in ACTIVE_OPERATION_STATUSES and not lightrag_started
        return ProcessingDocumentStatus(
            document_id=document.id,
            filename=document.filename,
            status=document.status,
            stage=stage,
            progress=progress,
            message=message,
            public_error_code=public_error_code,
            action=PUBLIC_ACTIONS.get(public_error_code) if public_error_code else None,
            reference_id=operation.id if public_error_code and operation is not None else None,
            lifecycle_state=lifecycle_state,
            lightrag_started=lightrag_started,
            can_retry=document.status == DocumentStatus.FAILED.value,
            can_cancel=can_cancel,
            is_stale=is_stale,
            operation_id=operation.id if operation is not None else None,
            operation_status=operation_status,
            updated_at=updated_at,
        )

    def _domain_status(
        self, document: DocumentRow, rows: list[ProcessingDocumentStatus]
    ) -> ProcessingDomainStatus:
        lightrag = self._lightrag_metadata(document)
        return ProcessingDomainStatus(
            domain_id=self._domain_id(document),
            state=str(lightrag.get("status")) if lightrag.get("status") else None,
            is_busy=any(row_is_busy(row) for row in rows),
            is_stale=any(row.is_stale for row in rows),
        )

    def _diagnostics(self, document: DocumentRow) -> ProcessingDiagnostics:
        lightrag = self._lightrag_metadata(document)
        return ProcessingDiagnostics(
            last_remote_status=lightrag.get("last_remote_status") or lightrag.get("status"),
            last_remote_check_at=lightrag.get("last_remote_check_at")
            or lightrag.get("last_status_check_at"),
            is_stale=self._is_remote_diagnostic_stale(lightrag),
        )

    def _stage(self, document: DocumentRow, operation: JobRow | None) -> str | None:
        if operation is not None:
            stage = getattr(operation, "stage", None) or operation.meta.get("stage")
            if stage:
                return str(stage)
            if operation.status == "succeeded":
                return "complete"
            if operation.status == "failed":
                return "failed"
            if operation.status == "queued":
                return "register_upload"
        if document.status == DocumentStatus.READY.value:
            return "complete"
        if document.status == DocumentStatus.FAILED.value:
            return "failed"
        if document.status == DocumentStatus.INDEXING.value:
            return "poll_remote_indexing"
        return None

    def _lifecycle_state(
        self, *, document: DocumentRow, stage: str | None, operation_status: str | None
    ) -> str:
        if operation_status == "canceled":
            return "canceled"
        if document.status == DocumentStatus.FAILED.value or operation_status == "failed":
            return "failed"
        if document.status == DocumentStatus.READY.value:
            return "ready"
        if stage in REMOTE_INDEXING_STAGES:
            return "remote_indexing"
        if stage in LIGHTRAG_SUBMISSION_STAGES:
            return "lightrag_submission"
        if stage in PARSER_STAGES:
            return "parser"
        if stage == "register_upload" or operation_status == "queued":
            return "queued"
        if document.status == DocumentStatus.INDEXING.value:
            return "remote_indexing"
        return "unknown"

    def _is_stale(
        self,
        *,
        lifecycle_state: str,
        updated_at: datetime,
        diagnostics: ProcessingDiagnostics,
    ) -> bool:
        if lifecycle_state in {"queued", "parser", "lightrag_submission", "remote_indexing"}:
            return _is_stale_timestamp(updated_at)
        return diagnostics.is_stale

    def _is_remote_diagnostic_stale(self, lightrag: dict) -> bool:
        check_at = lightrag.get("last_remote_check_at") or lightrag.get("last_status_check_at")
        if not check_at:
            return False
        parsed = _parse_datetime(check_at)
        if parsed is None:
            return False
        return _is_stale_timestamp(parsed)

    def _message(self, document: DocumentRow, operation: JobRow | None) -> str | None:
        if operation is not None:
            message = getattr(operation, "message", None) or operation.meta.get("message")
            if message:
                return redact_text(str(message))
            if operation.error_message:
                return redact_text(operation.error_message)
        if document.error_message:
            return redact_text(document.error_message)
        lightrag = self._lightrag_metadata(document)
        message = lightrag.get("message")
        return redact_text(str(message)) if message else None

    def _public_error_code(
        self,
        *,
        document: DocumentRow,
        operation: JobRow | None,
        lifecycle_state: str,
    ) -> str | None:
        if lifecycle_state != "failed":
            return None
        candidates: list[str] = []
        if operation is not None and operation.last_error_code:
            candidates.append(str(operation.last_error_code).strip().lower())
        remote_indexing = (
            operation.meta.get("remote_indexing")
            if operation is not None and isinstance(operation.meta, dict)
            else None
        )
        failure_reason = (
            str(remote_indexing.get("failure_reason")).strip().lower()
            if isinstance(remote_indexing, dict) and remote_indexing.get("failure_reason")
            else ""
        )
        if failure_reason:
            candidates.append(failure_reason)
        if operation is not None and operation.error_message:
            candidates.append(str(operation.error_message).strip().lower())
        if document.error_message:
            candidates.append(str(document.error_message).strip().lower())
        joined = " ".join(candidates)
        if (
            "timeout" in joined
            or "timed out" in joined
            or "indexing exceeded" in joined
            or "remote_indexing_timeout" in joined
        ):
            return "indexing_timed_out"
        if "missing required provider secret" in joined or "configuration missing" in joined:
            return "configuration_required"
        if "parse" in joined or "parser" in joined or "reducto" in joined:
            return "document_parse_failed"
        if "lightrag" in joined or "unavailable" in joined or "connection" in joined:
            return "knowledge_base_unavailable"
        return PUBLIC_ERROR_CODE_FALLBACK

    def _progress(self, operation: JobRow | None) -> int | None:
        if operation is None:
            return None
        if operation.progress_current is None:
            return None
        if operation.progress_total and operation.progress_total > 0:
            return min(100, max(0, round((operation.progress_current / operation.progress_total) * 100)))
        return operation.progress_current

    def _domain_id(self, document: DocumentRow) -> str | None:
        if document.lightrag_domain_id:
            return document.lightrag_domain_id
        lightrag = self._lightrag_metadata(document)
        domain_id = lightrag.get("domain_id") or lightrag.get("domain")
        return str(domain_id) if domain_id else None

    def _lightrag_metadata(self, document: DocumentRow) -> dict:
        metadata = document.meta if isinstance(document.meta, dict) else {}
        lightrag = metadata.get("lightrag", {}) if isinstance(metadata, dict) else {}
        return dict(lightrag) if isinstance(lightrag, dict) else {}

    def _has_lightrag_track(self, lightrag: dict) -> bool:
        track_id = lightrag.get("track_id")
        return isinstance(track_id, str) and bool(track_id.strip())


def row_is_busy(row: ProcessingDocumentStatus) -> bool:
    return row.status in ACTIVE_DOCUMENT_STATUSES or row.operation_status in ACTIVE_OPERATION_STATUSES


def max_datetime(first: datetime, second: datetime | None) -> datetime:
    if second is None:
        return first
    return second if second > first else first


def _parse_datetime(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = f"{text[:-1]}+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=UTC)


def _is_stale_timestamp(value: datetime) -> bool:
    normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return datetime.now(UTC) - normalized >= STALE_THRESHOLD
