import logging
import re
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.document_processing.storage_paths import DocumentStoragePaths
from app.core.errors import not_found
from app.domain.models import DocumentStatus, JobStatus
from app.integrations.lightrag_remote_adapter import (
    LightRAGAdapterError,
    LightRAGRemoteAdapter,
    lightrag_http_exception,
)
from app.services.document_ingestion_coordinator import DocumentIngestionCoordinator
from app.services.document_upload_guard import DomainUploadGuard
from app.services.processing_status_service import ProcessingStatusService
from app.services.lightrag_domain_registry import (
    LightRAGDomainRegistry,
    LightRAGDomainRegistryError,
    lightrag_domain_http_exception,
)
from app.services.file_storage import FileStorage
from app.services.job_service import JobService
from app.storage.repositories.document_processing import DocumentProcessingRepository
from app.storage.repositories.documents import DocumentRepository
from app.storage.repositories.jobs import JobRepository
from app.storage.tables import AuditLogRow, DocumentRow, JobRow

logger = logging.getLogger(__name__)
_MISSING_SECRET_KEY_PATTERN = re.compile(r"\b[A-Z][A-Z0-9_]{2,}\b")
_REMOTE_INDEXING_METADATA_KEY = "remote_indexing"


class DocumentService:
    def __init__(self, session: Session):
        self.session = session
        self.settings = get_settings()
        self.documents = DocumentRepository(session)
        self.jobs = JobRepository(session)
        self.processing = DocumentProcessingRepository(session)
        self.storage = FileStorage()
        self.storage_root = self.settings.storage_root.resolve()
        self.storage_paths = DocumentStoragePaths(storage_root=self.storage_root)
        self.domain_registry = LightRAGDomainRegistry(settings=self.settings)
        self.upload_guard = DomainUploadGuard(session, settings=self.settings)
        self.ingestion = DocumentIngestionCoordinator(session)

    def upload(
        self,
        *,
        actor_id: str,
        file: UploadFile,
        lightrag_domain_id: str | None = None,
    ) -> tuple[DocumentRow, str | None]:
        return self._upload_remote(
            actor_id=actor_id,
            file=file,
            lightrag_domain_id=lightrag_domain_id,
        )

    def _upload_remote(
        self,
        *,
        actor_id: str,
        file: UploadFile,
        lightrag_domain_id: str | None = None,
    ) -> tuple[DocumentRow, str | None]:
        domain, manifest_domain = self.upload_guard.validate(lightrag_domain_id)
        self.ingestion.validate_pre_enqueue_readiness()
        domain_id = domain.id
        path = self.storage.save_upload(file)
        try:
            lightrag_metadata = {
                "enabled": True,
                "domain": domain_id,
                "domain_id": domain_id,
                "status": "queued",
            }
            if manifest_domain is not None and manifest_domain.embedding is not None:
                lightrag_metadata["embedding_profile_id"] = manifest_domain.embedding.profile_id
                lightrag_metadata["embedding_fingerprint"] = manifest_domain.embedding.fingerprint
            metadata = {
                "original_filename": file.filename,
                "semantic_engine": "lightrag",
                "lightrag": lightrag_metadata,
            }
            document = self.documents.create(
                owner_id=actor_id,
                lightrag_domain_id=domain_id,
                filename=file.filename or path.name,
                content_type=file.content_type or "application/octet-stream",
                storage_path=str(path),
                metadata=metadata,
                status=DocumentStatus.INDEXING,
                commit=False,
            )
            job_service = JobService(self.session, run_inline=self.settings.index_jobs_inline)
            job_id = job_service.enqueue_document_ingest(
                document_id=document.id,
                requested_by_user_id=actor_id,
                message="Queued for upload processing",
                commit=False,
            )
            self.session.add(
                AuditLogRow(
                    actor_id=actor_id,
                    event="document.uploaded",
                    target_id=document.id,
                    meta={"filename": document.filename, "engine": "lightrag"},
                )
            )
            self.session.commit()
            self.session.refresh(document)
        except Exception:
            self.session.rollback()
            path.unlink(missing_ok=True)
            raise
        try:
            if self.settings.index_jobs_inline and job_id is not None:
                JobService(self.session, run_inline=True).run_document_ingest_job(job_id)
            elif job_id is not None:
                operation = self.jobs.get(job_id)
                if operation is None:
                    raise RuntimeError("Document ingest operation was not committed")
                JobService(self.session, run_inline=False).queue_document_ingest_job(
                    operation,
                    message="Queued for upload processing",
                )
        except Exception:
            self._cleanup_failed_upload_enqueue(document_id=document.id, operation_id=job_id, path=path)
            raise
        self.session.expire_all()
        refreshed = self.documents.get(document.id)
        if refreshed is not None:
            document = refreshed
        return document, job_id

    def _cleanup_failed_upload_enqueue(
        self,
        *,
        document_id: str,
        operation_id: str | None,
        path: Path,
    ) -> None:
        self.session.rollback()
        if operation_id is not None:
            self.session.execute(delete(JobRow).where(JobRow.id == operation_id))
        self.session.execute(
            delete(AuditLogRow).where(
                AuditLogRow.event == "document.uploaded",
                AuditLogRow.target_id == document_id,
            )
        )
        self.session.execute(delete(DocumentRow).where(DocumentRow.id == document_id))
        self.session.commit()
        path.unlink(missing_ok=True)

    def get_ready_or_404(self, document_id: str) -> DocumentRow:
        document = self.documents.get(document_id)
        if not document or document.status != DocumentStatus.READY.value:
            raise not_found("Document not found")
        return document

    def delete(self, *, actor_id: str, document_id: str) -> DocumentRow:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        self.documents.mark_deleted(document)
        self.documents.audit(
            actor_id=actor_id,
            event="document.deleted",
            target_id=document.id,
            metadata={"filename": document.filename},
        )
        return document

    def cancel_ingestion(self, *, actor_id: str, document_id: str) -> dict[str, str | int]:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")

        status = ProcessingStatusService(self.session).for_document(document).document
        if not status.can_cancel:
            raise HTTPException(
                status_code=409,
                detail="Cancellation is unavailable after LightRAG submission starts.",
            )

        canceled_operation_ids = self._cancel_document_jobs(document_id)
        if not canceled_operation_ids:
            raise HTTPException(status_code=409, detail="No active ingestion operation can be canceled.")

        deleted_uploads, deleted_artifacts = self._delete_document_files([document])
        deleted_processing_rows = self.processing.delete_by_document_ids([document_id])
        cleared_references = self.jobs.clear_document_references([document_id])
        purged_documents = self.documents.hard_delete_by_ids([document_id])
        self.documents.audit(
            actor_id=actor_id,
            event="document.ingestion_canceled",
            target_id=document_id,
            metadata={
                "canceled_operation_ids": canceled_operation_ids,
                "purged_documents": purged_documents,
                "deleted_uploads": deleted_uploads,
                "deleted_artifact_roots": deleted_artifacts,
                "deleted_processing_rows": deleted_processing_rows,
                "cleared_job_document_references": cleared_references,
            },
        )
        return {
            "document_id": document_id,
            "operation_id": canceled_operation_ids[0],
            "status": JobStatus.CANCELED.value,
            "purged_documents": purged_documents,
        }

    def refresh_lightrag_status(self, *, document_id: str) -> DocumentRow:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        lightrag = dict(document.meta.get("lightrag") or {})
        domain_id = lightrag.get("domain_id") or lightrag.get("domain")
        track_id = lightrag.get("track_id")
        if not domain_id or not track_id:
            raise HTTPException(status_code=400, detail="Document has no LightRAG track status")
        try:
            self.domain_registry.validate_available(str(domain_id))
            status_payload = LightRAGRemoteAdapter.for_domain(str(domain_id)).document_status(str(track_id))
        except LightRAGDomainRegistryError as exc:
            raise lightrag_domain_http_exception(exc) from exc
        except LightRAGAdapterError as exc:
            raise lightrag_http_exception(exc) from exc

        status = str(status_payload.get("status") or "")
        if status not in {"indexing", "ready", "failed"}:
            raise HTTPException(status_code=502, detail=f"Unknown LightRAG status: {status!r}")
        normalized_message, missing_provider_secrets = self._normalize_lightrag_failure_message(
            status_payload.get("error")
        )
        checked_at = datetime.now(UTC)
        checked_at_iso = _format_utc(checked_at)
        operation = None
        operation_metadata = None
        updated_lightrag = lightrag | {
            "document_id": status_payload.get("document_id") or lightrag.get("document_id"),
            "track_id": status_payload.get("track_id") or track_id,
            "status": status,
            "last_remote_status": status,
            "message": normalized_message,
            "last_remote_check_at": checked_at_iso,
        }
        if status == "indexing":
            operation = self.jobs.latest_by_document_ids([document.id]).get(document.id)
            if operation is not None:
                operation_metadata = self._remote_indexing_metadata(
                    operation_metadata=operation.meta,
                    observed_at=checked_at,
                )
                if self._remote_indexing_timed_out(operation_metadata, observed_at=checked_at):
                    timeout_message = self._remote_indexing_timeout_message(
                        self.settings.lightrag_remote_indexing_timeout_seconds
                    )
                    operation_metadata = self._mark_remote_indexing_timed_out(
                        operation_metadata,
                        observed_at=checked_at,
                    )
                    updated_lightrag = updated_lightrag | {
                        "status": "failed",
                        "failure_reason": "remote_indexing_timeout",
                        "message": timeout_message,
                    }
                    document = self.documents.update_metadata(
                        document,
                        document.meta | {"lightrag": updated_lightrag},
                    )
                    self.jobs.mark_operation_failed(
                        operation,
                        error_message=timeout_message,
                        metadata=operation_metadata,
                        stage="failed",
                        message=timeout_message,
                    )
                    return self.documents.update_status(
                        document,
                        DocumentStatus.FAILED,
                        error_message=timeout_message,
                    )
        if missing_provider_secrets:
            updated_lightrag["failure_reason"] = "missing_provider_secrets"
            updated_lightrag["missing_provider_secrets"] = missing_provider_secrets
        document = self.documents.update_metadata(
            document,
            document.meta | {"lightrag": updated_lightrag},
        )
        ProcessingStatusService(self.session).reconcile_remote_status(
            document_id=document.id,
            remote_status=status,
            error_message=updated_lightrag.get("message"),
            operation_metadata=operation_metadata,
        )
        self.session.expire_all()
        refreshed = self.documents.get(document.id)
        if not refreshed:
            raise not_found("Document not found")
        return refreshed

    def _remote_indexing_metadata(
        self,
        *,
        operation_metadata: dict | None,
        observed_at: datetime,
    ) -> dict:
        metadata = dict(operation_metadata or {})
        existing = metadata.get(_REMOTE_INDEXING_METADATA_KEY)
        remote_indexing = dict(existing) if isinstance(existing, dict) else {}
        observed_at_iso = _format_utc(observed_at)
        first_seen_at = str(remote_indexing.get("first_seen_at") or observed_at_iso)
        first_seen = _parse_utc_datetime(first_seen_at) or observed_at
        timeout_seconds = float(self.settings.lightrag_remote_indexing_timeout_seconds)
        max_until = str(
            remote_indexing.get("max_until") or _format_utc(first_seen + timedelta(seconds=timeout_seconds))
        )
        poll_attempts = _coerce_int(remote_indexing.get("poll_attempts")) + 1
        metadata[_REMOTE_INDEXING_METADATA_KEY] = remote_indexing | {
            "first_seen_at": first_seen_at,
            "last_seen_at": observed_at_iso,
            "poll_attempts": poll_attempts,
            "max_until": max_until,
            "timeout_seconds": timeout_seconds,
        }
        return metadata

    def _remote_indexing_timed_out(self, operation_metadata: dict, *, observed_at: datetime) -> bool:
        remote_indexing = operation_metadata.get(_REMOTE_INDEXING_METADATA_KEY)
        if not isinstance(remote_indexing, dict):
            return False
        max_until = _parse_utc_datetime(remote_indexing.get("max_until"))
        return max_until is not None and observed_at >= max_until

    def _mark_remote_indexing_timed_out(
        self,
        operation_metadata: dict,
        *,
        observed_at: datetime,
    ) -> dict:
        metadata = dict(operation_metadata)
        remote_indexing = dict(metadata.get(_REMOTE_INDEXING_METADATA_KEY) or {})
        remote_indexing["failure_reason"] = "remote_indexing_timeout"
        remote_indexing["timed_out_at"] = _format_utc(observed_at)
        metadata[_REMOTE_INDEXING_METADATA_KEY] = remote_indexing
        return metadata

    def _remote_indexing_timeout_message(self, timeout_seconds: float) -> str:
        return (
            f"LightRAG indexing exceeded the configured {_format_duration_seconds(timeout_seconds)} limit. "
            "Use manual refresh after checking the LightRAG Domain, or retry ingestion if the remote job is stuck."
        )

    def refresh_pending_lightrag_statuses(self) -> list[DocumentRow]:
        refreshed: list[DocumentRow] = []
        for document in self.documents.list_lightrag_indexing():
            try:
                refreshed.append(self.refresh_lightrag_status(document_id=document.id))
            except HTTPException as exc:
                if exc.status_code in {400, 404}:
                    refreshed.append(
                        self._mark_poll_refresh_failed(
                            document=document,
                            message=str(exc.detail or "LightRAG status refresh failed"),
                        )
                    )
                    logger.warning(
                        "Marked document %s as failed during poll refresh (status=%s): %s",
                        document.id,
                        exc.status_code,
                        exc.detail,
                    )
                    continue
                logger.warning(
                    "Skipping document %s during poll refresh due to HTTP %s: %s",
                    document.id,
                    exc.status_code,
                    exc.detail,
                )
            except Exception as exc:
                logger.warning(
                    "Skipping document %s during poll refresh due to unexpected error: %s",
                    document.id,
                    exc,
                )
        return refreshed

    def _mark_poll_refresh_failed(self, *, document: DocumentRow, message: str) -> DocumentRow:
        lightrag = dict(document.meta.get("lightrag") or {})
        normalized_message, missing_provider_secrets = self._normalize_lightrag_failure_message(message)
        updated_lightrag = lightrag | {
            "status": "failed",
            "last_remote_status": "failed",
            "message": normalized_message,
            "last_remote_check_at": _format_utc(datetime.now(UTC)),
        }
        if missing_provider_secrets:
            updated_lightrag["failure_reason"] = "missing_provider_secrets"
            updated_lightrag["missing_provider_secrets"] = missing_provider_secrets
        document = self.documents.update_metadata(
            document,
            document.meta | {"lightrag": updated_lightrag},
        )
        return self.documents.update_status(
            document,
            DocumentStatus.FAILED,
            error_message=normalized_message,
        )

    def _normalize_lightrag_failure_message(
        self, raw_message: str | None
    ) -> tuple[str | None, list[str] | None]:
        message = str(raw_message).strip() if raw_message is not None else None
        if not message:
            return message, None
        missing_provider_secrets = self._extract_missing_provider_secrets(message)
        if not missing_provider_secrets:
            return message, None
        plural = "s" if len(missing_provider_secrets) > 1 else ""
        friendly = (
            f"Missing provider secret{plural}: {', '.join(missing_provider_secrets)}. "
            "Configure it in AI Settings > Provider secrets and retry ingestion."
        )
        return friendly, missing_provider_secrets

    def _extract_missing_provider_secrets(self, message: str) -> list[str]:
        tokens = _MISSING_SECRET_KEY_PATTERN.findall(message)
        candidates = sorted(
            {
                token
                for token in tokens
                if "_" in token and any(suffix in token for suffix in ("KEY", "TOKEN", "SECRET"))
            }
        )
        if not candidates:
            return []
        normalized = re.sub(r"[\[\]\(\)\{\}'\",:;]", " ", message).strip()
        words = [part for part in normalized.split() if part]
        if words and all(part in candidates for part in words):
            return candidates
        lowered = message.lower()
        if "missing" in lowered and ("key" in lowered or "secret" in lowered or "token" in lowered):
            return candidates
        return []

    def _cancel_document_jobs(self, document_id: str) -> list[str]:
        canceled: list[str] = []
        for job in self.jobs.list_by_document_ids([document_id]):
            if job.status in {JobStatus.QUEUED.value, JobStatus.RUNNING.value}:
                self.jobs.set_status(
                    job,
                    status=JobStatus.CANCELED,
                    stage="canceled",
                    message="Ingestion canceled before LightRAG submission",
                    finished_at=datetime.now(UTC),
                    error_message=None,
                )
                canceled.append(job.id)
        return canceled

    def _resolve_upload_path(self, raw_path: str) -> Path | None:
        candidate = Path(raw_path)
        resolved = candidate if candidate.is_absolute() else candidate.resolve()
        resolved = resolved.resolve()
        if not resolved.is_relative_to(self.storage_root):
            return None
        return resolved

    def _delete_document_files(self, documents: list[DocumentRow]) -> tuple[int, int]:
        deleted_uploads = 0
        deleted_artifacts = 0
        for document in documents:
            upload_file = self._resolve_upload_path(document.storage_path)
            if upload_file and upload_file.exists():
                upload_file.unlink(missing_ok=True)
                deleted_uploads += 1
            artifact_root = self.storage_paths.document_root(document.id)
            if artifact_root.exists():
                shutil.rmtree(artifact_root, ignore_errors=True)
                deleted_artifacts += 1
        return deleted_uploads, deleted_artifacts

    def reingest(self, *, actor_id: str, document_id: str) -> str:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        self.documents.audit(
            actor_id=actor_id,
            event="document.reingest_queued",
            target_id=document_id,
            metadata={},
        )
        return self.ingestion.enqueue(
            document=document,
            requested_by_user_id=actor_id,
            message="Queued for reingestion",
        )


def _format_utc(value: datetime) -> str:
    normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return normalized.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _parse_utc_datetime(value: object) -> datetime | None:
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


def _coerce_int(value: object) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _format_duration_seconds(value: float) -> str:
    if value == int(value):
        seconds = int(value)
        unit = "second" if seconds == 1 else "seconds"
        return f"{seconds} {unit}"
    return f"{value:g} seconds"

