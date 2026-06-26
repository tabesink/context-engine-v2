from typing import Protocol

from redis import Redis
from rq import Queue
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.domain.models import DocumentStatus, JobStatus, OperationResourceType, utc_now
from app.storage.repositories.documents import DocumentRepository
from app.storage.repositories.jobs import JobRepository
from app.storage.tables import JobRow
from app.workers.queue import INDEXING_QUEUE_NAME

DOCUMENT_INGEST_JOB_KIND = "document_ingest"


def is_document_ingest_job_kind(kind: str) -> bool:
    return kind == DOCUMENT_INGEST_JOB_KIND


class IndexQueue(Protocol):
    def enqueue(self, function: object, *args, **kwargs):
        ...


class JobService:
    def __init__(
        self,
        session: Session,
        *,
        queue: IndexQueue | None = None,
        run_inline: bool | None = None,
    ):
        self.session = session
        self.jobs = JobRepository(session)
        self.run_inline = get_settings().index_jobs_inline if run_inline is None else run_inline
        self.queue = queue

    def enqueue_document_ingest(
        self,
        *,
        document_id: str,
        requested_by_user_id: str | None = None,
        message: str = "Registered upload for processing",
        commit: bool = True,
    ) -> str:
        job = self.jobs.create(
            kind=DOCUMENT_INGEST_JOB_KIND,
            document_id=document_id,
            resource_type=OperationResourceType.DOCUMENT,
            resource_id=document_id,
            requested_by_user_id=requested_by_user_id,
            stage="register_upload",
            message=message,
            commit=commit,
        )
        if not commit:
            job.status = JobStatus.QUEUED.value
            job.stage = "register_upload"
            job.message = message
            job.updated_at = utc_now()
            self.session.flush()
            return job.id

        if self.run_inline:
            self.run_document_ingest_job(job.id)
            return job.id

        from app.workers.tasks import run_document_ingest_job

        queued_job = self._queue().enqueue(run_document_ingest_job, job.id)
        metadata = job.meta | {"rq_job_id": queued_job.id}
        self.jobs.set_status(job, JobStatus.QUEUED, metadata=metadata)
        return job.id

    def run_document_ingest_job(self, job_id: str) -> None:
        from app.workers.tasks import run_document_ingest_job

        run_document_ingest_job(job_id)

    def queue_document_ingest_job(
        self,
        job: JobRow,
        *,
        message: str = "Queued for upload processing",
    ) -> JobRow:
        if not job.document_id:
            raise ValueError("Document ingest operation is missing a document_id")

        from app.workers.tasks import run_document_ingest_job

        rq_job_id = f"document-ingest-{job.id}"
        metadata = dict(job.meta or {}) | {"rq_job_id": rq_job_id}
        job.finished_at = None
        self.jobs.set_status(
            job,
            JobStatus.QUEUED,
            metadata=metadata,
            stage="register_upload",
            message=message,
        )
        self._queue().enqueue(run_document_ingest_job, job.id, job_id=rq_job_id)
        return job

    def requeue_document_ingest_job(
        self,
        job: JobRow,
        *,
        message: str = "Queued for retry",
        error_message: str | None = None,
        last_error_code: str | None = None,
        last_error_retryable: bool | None = None,
        provider_request_id: str | None = None,
    ) -> JobRow:
        if not job.document_id:
            raise ValueError("Document ingest operation is missing a document_id")

        from app.workers.tasks import run_document_ingest_job

        queued_job = self._queue().enqueue(run_document_ingest_job, job.id)
        metadata = dict(job.meta or {}) | {"rq_job_id": queued_job.id}
        document = DocumentRepository(self.session).get(job.document_id)
        if document is not None:
            DocumentRepository(self.session).update_status(document, DocumentStatus.INDEXING)
        job.finished_at = None
        return self.jobs.set_status(
            job,
            JobStatus.QUEUED,
            metadata=metadata,
            stage="register_upload",
            message=message,
            error_message=error_message,
            last_error_code=last_error_code,
            last_error_retryable=last_error_retryable,
            provider_request_id=provider_request_id,
        )

    def _queue(self) -> IndexQueue:
        if self.queue is not None:
            return self.queue
        settings = get_settings()
        return Queue(INDEXING_QUEUE_NAME, connection=Redis.from_url(settings.redis_url))

