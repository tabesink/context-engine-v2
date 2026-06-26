from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol
import re

from redis import Redis
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.document_processing.artifacts import DocumentProcessingArtifactStore
from app.document_processing.chunk_builder import StructureAwareChunkBuilder
from app.document_processing.finalizer import CanonicalStructureFinalizer
from app.document_processing.parser_errors import DocumentParserError
from app.document_processing.parser_provider import (
    DocumentParser,
    DocumentParserProviderFactory,
)
from app.document_processing.quality import StructureQualityScorer
from app.document_processing.reducto_client import ReductoClient
from app.document_processing.reducto_parser import ReductoDocumentParser
from app.domain.document_parsers import DocumentParserProviderKind
from app.domain.models import DocumentStatus
from app.integrations.lightrag_remote_adapter import LightRAGRemoteAdapter
from app.lightrag_deploy.manifest import DomainManifestStore
from app.lightrag_deploy.settings import LightRAGDeploySettings
from app.services.document_parser_settings_service import DocumentParserSettingsService
from app.storage.repositories.document_processing import DocumentProcessingRepository
from app.storage.repositories.document_parser_settings import DocumentParserSettingsRepository
from app.storage.repositories.documents import DocumentRepository
from app.storage.tables import DocumentParserProfileRow, DocumentRow


class DomainIngestBusy(Exception):
    pass


_MISSING_SECRET_KEY_PATTERN = re.compile(r"\b[A-Z][A-Z0-9_]{2,}\b")


class IngestLock(Protocol):
    def acquire(self) -> bool:
        ...

    def release(self) -> None:
        ...


class RedisIngestLock:
    def __init__(self, *, domain_id: str, timeout_seconds: int = 1800):
        settings = get_settings()
        self._lock = Redis.from_url(settings.redis_url).lock(
            f"lightrag:domain:{domain_id}:ingest_lock",
            timeout=timeout_seconds,
            blocking=False,
        )

    def acquire(self) -> bool:
        return bool(self._lock.acquire())

    def release(self) -> None:
        try:
            self._lock.release()
        except Exception:
            pass


class LightRAGIngestionService:
    def __init__(
        self,
        session: Session,
        *,
        adapter_factory: Callable[[str], LightRAGRemoteAdapter] | None = None,
        lock_factory: Callable[[str], IngestLock] | None = None,
        structure_parser: DocumentParser | None = None,
        parser_factory: DocumentParserProviderFactory | None = None,
        parser_settings_service: DocumentParserSettingsService | None = None,
        reducto_client_factory: Callable[[DocumentParserProfileRow, str], ReductoClient] | None = None,
        chunk_builder: StructureAwareChunkBuilder | None = None,
        quality_scorer: StructureQualityScorer | None = None,
        structure_finalizer: CanonicalStructureFinalizer | None = None,
        artifact_store: DocumentProcessingArtifactStore | None = None,
        domain_manifest: DomainManifestStore | None = None,
        now: Callable[[], datetime] | None = None,
    ):
        self.documents = DocumentRepository(session)
        self.document_processing = DocumentProcessingRepository(session)
        self.structure_parser = structure_parser
        self.parser_factory = parser_factory or DocumentParserProviderFactory()
        self.parser_settings_service = parser_settings_service or DocumentParserSettingsService(
            DocumentParserSettingsRepository(session)
        )
        self.reducto_client_factory = reducto_client_factory or self._build_reducto_client
        self.structure_finalizer = structure_finalizer or CanonicalStructureFinalizer(
            chunk_builder=chunk_builder,
            quality_scorer=quality_scorer,
        )
        self.artifact_store = artifact_store or DocumentProcessingArtifactStore()
        self.adapter_factory = adapter_factory or LightRAGRemoteAdapter.for_domain
        self.lock_factory = lock_factory or (lambda domain_id: RedisIngestLock(domain_id=domain_id))
        self.now = now or (lambda: datetime.now(UTC))
        self.deploy_settings = LightRAGDeploySettings.from_app_settings(get_settings())
        self.domain_manifest = domain_manifest or DomainManifestStore(self.deploy_settings.manifest_path)

    def ingest_document(
        self,
        document_id: str,
        *,
        progress_callback: Callable[[str, str], None] | None = None,
    ) -> str:
        document = self.documents.get(document_id)
        if not document:
            raise ValueError(f"Document {document_id} not found")
        lightrag = dict(document.meta.get("lightrag") or {})
        domain_id = lightrag.get("domain_id")
        if not domain_id:
            raise ValueError(f"Document {document_id} has no LightRAG domain")

        lock = self.lock_factory(str(domain_id))
        if not lock.acquire():
            raise DomainIngestBusy(f"LightRAG domain '{domain_id}' is already ingesting")

        try:
            adapter = self.adapter_factory(str(domain_id))
            remote = self._ingest_source_chunks(
                document=document,
                adapter=adapter,
                domain_id=str(domain_id),
                progress_callback=progress_callback,
            )
            return self._apply_remote_status(
                document=document,
                lightrag=lightrag,
                remote=remote,
                adapter=adapter,
            )
        except Exception as exc:
            self._mark_failed(document=document, lightrag=lightrag, message=str(exc))
            raise
        finally:
            lock.release()

    def _ingest_source_chunks(
        self,
        *,
        document: DocumentRow,
        adapter: LightRAGRemoteAdapter,
        domain_id: str,
        progress_callback: Callable[[str, str], None] | None = None,
    ) -> dict:
        if not self._can_build_document_structure(document):
            raise ValueError(
                f"Document {document.id} cannot be structure-processed for LightRAG ingestion."
            )

        self._report_stage(
            progress_callback,
            stage="validate_parser_provider",
            message="Validating parser provider configuration",
        )
        try:
            if self.structure_parser is not None:
                parser = self.structure_parser
                active_provider = DocumentParserProviderKind.DOCLING.value
            else:
                parser, active_provider = self._parser_for_document(document)
            if active_provider == DocumentParserProviderKind.REDUCTO.value:
                self._report_stage(
                    progress_callback,
                    stage="upload_to_parser_provider",
                    message="Uploading document to parser provider",
                )
            self._report_stage(
                progress_callback,
                stage="parse_document_structure",
                message="Parsing document structure",
            )
            structure = parser.parse(
                document_id=document.id,
                source_path=Path(document.storage_path),
            )
        except DocumentParserError as exc:
            raise ValueError(f"Structure-aware ingestion failed for document {document.id}: {exc}") from exc
        except Exception as exc:
            raise ValueError(
                f"Structure-aware ingestion failed for document {document.id}: {exc}"
            ) from exc

        self._report_stage(
            progress_callback,
            stage="normalize_canonical_structure",
            message="Normalizing canonical structure",
        )
        structure = self.structure_finalizer.finalize(structure)
        if not structure.source_chunks:
            raise ValueError(
                f"Structure-aware ingestion produced no source chunks for document {document.id}."
            )
        operation_idempotency_key = f"document_ingest:{document.id}"
        structure = structure.model_copy(
            update={
                "source_chunks": [
                    chunk.model_copy(
                        update={
                            "metadata": chunk.metadata
                            | {"operation_idempotency_key": operation_idempotency_key}
                        }
                    )
                    for chunk in structure.source_chunks
                ]
            }
        )

        self._report_stage(
            progress_callback,
            stage="persist_canonical_structure",
            message="Persisting canonical structure",
        )
        self.document_processing.save_structure(structure)
        self.artifact_store.save_structure(structure)
        self._report_stage(
            progress_callback,
            stage="submit_to_lightrag",
            message="Submitting source chunks to LightRAG",
        )
        return adapter.ingest_source_chunks(domain=domain_id, chunks=structure.source_chunks)

    def _mark_failed(self, *, document: DocumentRow, lightrag: dict, message: str) -> None:
        normalized_message, missing_provider_secrets = self._normalize_lightrag_failure_message(message)
        updated_lightrag = lightrag | {
            "status": "failed",
            "last_remote_status": "failed",
            "message": normalized_message,
            "last_remote_check_at": self.now().isoformat().replace("+00:00", "Z"),
        }
        if missing_provider_secrets:
            updated_lightrag["failure_reason"] = "missing_provider_secrets"
            updated_lightrag["missing_provider_secrets"] = missing_provider_secrets
        document = self.documents.update_metadata(document, document.meta | {"lightrag": updated_lightrag})
        self.documents.update_status(document, DocumentStatus.FAILED, error_message=normalized_message)

    def _can_build_document_structure(self, document: DocumentRow) -> bool:
        if self.structure_parser is not None:
            return True
        return self.parser_factory.supports_document(
            filename=document.filename,
            content_type=document.content_type,
        )

    def _parser_for_document(self, document: DocumentRow) -> tuple[DocumentParser, str]:
        active_profile = self.parser_settings_service.validate_active_profile_ready_for_ingestion()
        if active_profile.provider == DocumentParserProviderKind.REDUCTO.value:
            secret_name = (active_profile.api_key_env_var or "").strip()
            secret_value = self.parser_settings_service.get_provider_secret_value(secret_name)
            if not secret_value:
                raise ValueError(
                    f"Active parser profile '{active_profile.id}' is missing required secret '{secret_name}'"
                )
            return (
                self.parser_factory.resolve(
                    filename=document.filename,
                    content_type=document.content_type,
                    active_provider=active_profile.provider,
                    provider_parser=ReductoDocumentParser(
                        reducto_client=self.reducto_client_factory(active_profile, secret_value),
                        parser_profile_id=active_profile.id,
                        parser_config=active_profile.config or {},
                    ),
                ),
                active_profile.provider,
            )
        return (
            self.parser_factory.resolve(
                filename=document.filename,
                content_type=document.content_type,
                active_provider=active_profile.provider,
            ),
            active_profile.provider,
        )

    def _report_stage(
        self,
        progress_callback: Callable[[str, str], None] | None,
        *,
        stage: str,
        message: str,
    ) -> None:
        if progress_callback is None:
            return
        progress_callback(stage, message)

    def _build_reducto_client(
        self, profile: DocumentParserProfileRow, api_key: str
    ) -> ReductoClient:
        base_url = (profile.base_url or "").strip()
        if not base_url:
            raise ValueError(f"Active parser profile '{profile.id}' does not define a base URL")
        return ReductoClient(base_url=base_url, api_key=api_key)

    def _apply_remote_status(
        self,
        *,
        document: DocumentRow,
        lightrag: dict,
        remote: dict,
        adapter: LightRAGRemoteAdapter,
    ) -> str:
        raw_status = remote.get("status")
        if raw_status is None:
            raise ValueError("LightRAG ingestion response missing status.")
        status = str(raw_status)
        track_id = remote.get("track_id")
        if status == "indexing" and track_id:
            status_payload = adapter.document_status(str(track_id))
            status = str(status_payload.get("status") or status)
            remote = remote | status_payload

        normalized_message, missing_provider_secrets = self._normalize_lightrag_failure_message(
            remote.get("message") or remote.get("error")
        )
        updated_lightrag = lightrag | {
            "document_id": remote.get("document_id"),
            "track_id": remote.get("track_id", track_id),
            "status": status,
            "last_remote_status": status,
            "message": normalized_message,
            "last_remote_check_at": self.now().isoformat().replace("+00:00", "Z"),
        }
        if missing_provider_secrets:
            updated_lightrag["failure_reason"] = "missing_provider_secrets"
            updated_lightrag["missing_provider_secrets"] = missing_provider_secrets
        document = self.documents.update_metadata(
            document,
            document.meta | {"lightrag": updated_lightrag},
        )
        if status == "ready":
            self.documents.update_status(document, DocumentStatus.READY)
            self._lock_domain_embedding(
                domain_id=str(lightrag.get("domain_id") or ""),
                document_id=document.id,
            )
            return status
        elif status == "failed":
            self.documents.update_status(
                document,
                DocumentStatus.FAILED,
                error_message=updated_lightrag.get("message"),
            )
            return status
        elif status != "indexing":
            raise ValueError(f"Unknown LightRAG status: {status!r}")
        return status

    def _lock_domain_embedding(self, *, domain_id: str, document_id: str) -> None:
        if not domain_id:
            return
        domain = self.domain_manifest.get_domain(domain_id)
        if domain is None or domain.embedding is None or domain.embedding_locked_at is not None:
            return
        now = self.now()
        updated = domain.model_copy(
            update={
                "embedding_locked_at": now,
                "embedding_lock_reason": "first_successful_ingestion",
                "first_ingested_document_id": document_id,
                "updated_at": now,
            }
        )
        self.domain_manifest.update_domain(updated)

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
