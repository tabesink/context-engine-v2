from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import get_settings
from app.schemas.document_parser_settings import (
    DocumentParserProfileTestResult,
    DocumentParserSettingsResponse,
    UpdateDocumentParserSettingsRequest,
)
from app.services.document_parser_settings_service import DocumentParserSettingsService
from app.services.secret_crypto import SecretCryptoService
from app.storage.db import get_session
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.repositories.document_parser_settings import DocumentParserSettingsRepository
from app.storage.tables import UserRow

router = APIRouter(prefix="/admin/document-parser-settings", tags=["document-parser-settings"])


def get_document_parser_settings_service(
    session: Session = Depends(get_session),
) -> DocumentParserSettingsService:
    crypto = SecretCryptoService.from_settings(get_settings())
    repository = DocumentParserSettingsRepository(session)
    secrets = AIProviderSecretRepository(session, crypto)
    return DocumentParserSettingsService(repository, secrets)


@router.get("", response_model=DocumentParserSettingsResponse)
def get_document_parser_settings(
    admin: UserRow = Depends(require_admin),
    service: DocumentParserSettingsService = Depends(get_document_parser_settings_service),
) -> DocumentParserSettingsResponse:
    del admin
    return service.get_settings()


@router.put("", response_model=DocumentParserSettingsResponse)
def update_document_parser_settings(
    request: UpdateDocumentParserSettingsRequest,
    admin: UserRow = Depends(require_admin),
    service: DocumentParserSettingsService = Depends(get_document_parser_settings_service),
) -> DocumentParserSettingsResponse:
    try:
        return service.set_active_profile(
            active_profile_id=request.active_profile_id,
            updated_by_user_id=admin.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/profiles/{profile_id}/test", response_model=DocumentParserProfileTestResult)
def test_document_parser_profile(
    profile_id: str,
    admin: UserRow = Depends(require_admin),
    service: DocumentParserSettingsService = Depends(get_document_parser_settings_service),
) -> DocumentParserProfileTestResult:
    del admin
    try:
        return service.test_profile(profile_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
