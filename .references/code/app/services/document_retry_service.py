from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.errors import not_found
from app.domain.models import DocumentStatus
from app.services.document_ingestion_coordinator import DocumentIngestionCoordinator
from app.storage.repositories.documents import DocumentRepository
from app.storage.tables import DocumentRow


class DocumentRetryService:
    def __init__(self, session: Session):
        self.session = session
        self.documents = DocumentRepository(session)

    def retry_ingestion(self, *, actor_id: str, document_id: str) -> tuple[DocumentRow, str]:
        document = self.documents.get(document_id)
        if not document:
            raise not_found("Document not found")
        if document.status != DocumentStatus.FAILED.value:
            raise HTTPException(status_code=400, detail="Document is not retryable")

        job_id = DocumentIngestionCoordinator(self.session).enqueue(
            document=document,
            requested_by_user_id=actor_id,
            message="Queued for retry",
        )
        self.documents.audit(
            actor_id=actor_id,
            event="document.retry_ingestion_queued",
            target_id=document_id,
            metadata={},
        )
        self.session.expire_all()
        refreshed = self.documents.get(document_id)
        if not refreshed:
            raise not_found("Document not found")
        return refreshed, job_id
