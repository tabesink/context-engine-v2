from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.core.config import get_settings
from app.domain.models import DocumentStatus
from app.services.document_parser_settings_service import DocumentParserSettingsService
from app.services.job_service import JobService
from app.services.processing_status_service import ProcessingStatusService
from app.services.secret_crypto import SecretCryptoService
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.repositories.document_parser_settings import DocumentParserSettingsRepository
from app.storage.repositories.documents import DocumentRepository
from app.storage.tables import DocumentRow


class DocumentIngestionCoordinator:
    def __init__(self, session: Session):
        self.session = session
        self.documents = DocumentRepository(session)
        self.status = ProcessingStatusService(session)
        self.jobs = JobService(session)
        crypto = SecretCryptoService.from_settings(get_settings())
        self.parser_settings = DocumentParserSettingsService(
            DocumentParserSettingsRepository(session),
            AIProviderSecretRepository(session, crypto),
        )

    def enqueue(
        self,
        *,
        document: DocumentRow,
        requested_by_user_id: str | None,
        message: str = "Queued for processing",
    ) -> str:
        self.validate_pre_enqueue_readiness()
        metadata = dict(document.meta or {})
        metadata["lightrag"] = dict(metadata.get("lightrag") or {}) | {"status": "queued"}
        document = self.documents.update_metadata(document, metadata)
        self.documents.update_status(document, DocumentStatus.INDEXING)
        job_id = self.jobs.enqueue_document_ingest(
            document_id=document.id,
            requested_by_user_id=requested_by_user_id,
        )
        self.status.mark_queued(
            document_id=document.id,
            operation_id=job_id,
            message=message,
        )
        return job_id

    def validate_pre_enqueue_readiness(self) -> None:
        try:
            self.parser_settings.validate_active_profile_ready_for_ingestion()
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
