from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.domain.models import DocumentStatus
from app.query.models import AuthorizedQueryScope
from app.services.lightrag_domain_registry import (
    LightRAGDomainRegistry,
    LightRAGDomainRegistryError,
    lightrag_domain_http_exception,
)
from app.storage.repositories.documents import DocumentRepository
from app.storage.tables import UserRow


class QueryScopeResolver:
    def __init__(
        self,
        session: Session,
        *,
        domain_registry: LightRAGDomainRegistry | None = None,
        documents: DocumentRepository | None = None,
    ):
        self.domain_registry = domain_registry or LightRAGDomainRegistry()
        self.documents = documents or DocumentRepository(session)

    def resolve(
        self,
        *,
        domain_id: str,
        requested_document_ids: list[str] | None,
        user: UserRow,
    ) -> AuthorizedQueryScope:
        del user  # Current product policy is shared trusted workspace access.
        try:
            runtime = self.domain_registry.validate_available(domain_id)
        except LightRAGDomainRegistryError as exc:
            raise lightrag_domain_http_exception(exc) from exc

        canonical_document_ids = self._canonicalize_document_ids(requested_document_ids)
        if not canonical_document_ids:
            return AuthorizedQueryScope(domain=runtime.id, document_ids=None)

        for document_id in canonical_document_ids:
            document = self.documents.get(document_id)
            if document is None or document.status != DocumentStatus.READY.value:
                raise HTTPException(status_code=404, detail="Document not found")
            if document.status == DocumentStatus.DELETED.value:
                raise HTTPException(status_code=404, detail="Document not found")
            if self._document_domain_id(document) != runtime.id:
                raise HTTPException(
                    status_code=400,
                    detail=f"Selected documents must belong to LightRAG domain '{runtime.id}'",
                )

        return AuthorizedQueryScope(domain=runtime.id, document_ids=canonical_document_ids)

    @staticmethod
    def _canonicalize_document_ids(document_ids: list[str] | None) -> list[str]:
        if not document_ids:
            return []
        seen: set[str] = set()
        canonical: list[str] = []
        for item in document_ids:
            document_id = item.strip()
            if not document_id or document_id in seen:
                continue
            seen.add(document_id)
            canonical.append(document_id)
        return canonical

    @staticmethod
    def _document_domain_id(document) -> str | None:
        if document.lightrag_domain_id:
            return str(document.lightrag_domain_id).strip()
        metadata = document.meta if isinstance(document.meta, dict) else {}
        lightrag = metadata.get("lightrag", {}) if isinstance(metadata, dict) else {}
        return str(lightrag.get("domain_id") or lightrag.get("domain") or "").strip() or None

