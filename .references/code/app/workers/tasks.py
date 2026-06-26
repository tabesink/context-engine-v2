import logging

from app.core.logging import structured_log
from app.domain.models import JobStatus
from app.services.lightrag_ingestion_service import LightRAGIngestionService
from app.services.document_service import DocumentService
from app.services.job_service import JobService
from app.services.processing_status_service import ProcessingStatusService
from app.storage.db import SessionLocal
from app.storage.repositories.jobs import JobRepository
from app.workers.retry_policy import classify_operation_failure


logger = logging.getLogger(__name__)


class IngestionCanceled(Exception):
    """Raised when a worker observes that ingestion was canceled."""


def run_document_ingest_job(job_id: str) -> None:
    with SessionLocal() as session:
        jobs = JobRepository(session)
        try:
            job = _require_active_job(jobs=jobs, job_id=job_id)
        except IngestionCanceled:
            return

        job = jobs.record_attempt_started(job)
        status = ProcessingStatusService(session)
        try:
            def progress_callback(stage: str, message: str) -> None:
                current_job = _require_active_job(jobs=jobs, job_id=job_id)
                status.mark_running(
                    document_id=current_job.document_id,
                    operation_id=current_job.id,
                    stage=stage,
                    message=message,
                )

            remote_status = LightRAGIngestionService(session).ingest_document(
                job.document_id,
                progress_callback=progress_callback,
            )
            job = _require_active_job(jobs=jobs, job_id=job_id)
            if remote_status == "indexing":
                status.mark_waiting_remote(
                    document_id=job.document_id,
                    operation_id=job.id,
                    message="Waiting for LightRAG to finish indexing",
                )
            else:
                status.mark_succeeded(document_id=job.document_id, operation_id=job.id)
        except IngestionCanceled:
            return
        except Exception as exc:
            job = _require_active_job(jobs=jobs, job_id=job_id)
            classification = classify_operation_failure(exc)
            structured_log(
                logger,
                logging.WARNING,
                "worker.operation_failed",
                operation_id=job.id,
                document_id=job.document_id,
                lightrag_domain_id=_job_lightrag_domain_id(job),
                stage=job.stage or "register_upload",
                attempts=job.attempts,
                error_code=classification.code,
                retryable=classification.retryable,
                provider_request_id=classification.provider_request_id,
            )
            if classification.retryable and job.attempts < job.max_attempts:
                try:
                    JobService(session).requeue_document_ingest_job(
                        job,
                        message=f"Retry queued after {classification.code}",
                        error_message=str(exc),
                        last_error_code=classification.code,
                        last_error_retryable=True,
                        provider_request_id=classification.provider_request_id,
                    )
                except Exception as retry_exc:
                    structured_log(
                        logger,
                        logging.ERROR,
                        "worker.retry_enqueue_failed",
                        operation_id=job.id,
                        document_id=job.document_id,
                        error_code=classification.code,
                        retryable=classification.retryable,
                        enqueue_error=str(retry_exc),
                    )
                    status.mark_failed(
                        document_id=job.document_id,
                        operation_id=job.id,
                        error_message=str(exc),
                    )
                    failed = jobs.get(job_id)
                    if failed is not None:
                        jobs.set_status(
                            failed,
                            JobStatus.FAILED,
                            error_message=str(exc),
                            last_error_code=classification.code,
                            last_error_retryable=True,
                            provider_request_id=classification.provider_request_id,
                        )
            else:
                status.mark_failed(
                    document_id=job.document_id,
                    operation_id=job.id,
                    error_message=str(exc),
                )
                failed = jobs.get(job_id)
                if failed is not None:
                    jobs.set_status(
                        failed,
                        JobStatus.FAILED,
                        error_message=str(exc),
                        last_error_code=classification.code,
                        last_error_retryable=classification.retryable,
                        provider_request_id=classification.provider_request_id,
                    )
            raise


def poll_lightrag_statuses() -> None:
    with SessionLocal() as session:
        DocumentService(session).refresh_pending_lightrag_statuses()


def _require_active_job(*, jobs: JobRepository, job_id: str):
    jobs.session.expire_all()
    job = jobs.get(job_id)
    if not job or not job.document_id or job.status == JobStatus.CANCELED.value:
        raise IngestionCanceled()
    return job


def _job_lightrag_domain_id(job) -> str | None:
    metadata = job.meta if isinstance(job.meta, dict) else {}
    domain_id = metadata.get("lightrag_domain_id")
    return str(domain_id) if domain_id else None


