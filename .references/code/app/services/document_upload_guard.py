from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.lightrag_deploy.manifest import DomainManifestStore
from app.lightrag_deploy.models import LightRAGDomain
from app.lightrag_deploy.settings import LightRAGDeploySettings
from app.services.ai_model_settings_service import AIModelSettingsService
from app.services.lightrag_domain_registry import (
    LightRAGDomainRegistry,
    LightRAGDomainRegistryError,
    LightRAGDomainRuntime,
    lightrag_domain_http_exception,
)
from app.services.lightrag_reachability_service import (
    LightRAGReachabilityReport,
)
from app.services.lightrag_reachability_policy import LightRAGReachabilityPolicy
from app.services.model_profile_resolver import ModelProfileResolver
from app.services.secret_crypto import SecretCryptoService
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository


class DomainUploadGuard:
    def __init__(self, session: Session, *, settings: Settings):
        self.session = session
        self.settings = settings
        self.domain_registry = LightRAGDomainRegistry(settings=settings)
        crypto = SecretCryptoService.from_settings(settings)
        ai_settings_repo = AIModelSettingsRepository(session)
        ai_secret_repo = AIProviderSecretRepository(session, crypto)
        self.ai_settings_service = AIModelSettingsService(ai_settings_repo, ai_secret_repo)
        self.profile_resolver = ModelProfileResolver(self.ai_settings_service)
        deploy_settings = LightRAGDeploySettings.from_app_settings(settings)
        self.domain_manifest = DomainManifestStore(deploy_settings.manifest_path)

    def validate(self, domain_id: str | None) -> tuple[LightRAGDomainRuntime, LightRAGDomain | None]:
        domain = self._validate_lightrag_domain(domain_id)
        manifest_domain = self._validate_domain_provider_readiness(domain.id)
        self._validate_domain_reachability(domain.id)
        return domain, manifest_domain

    def _validate_lightrag_domain(self, domain_id: str | None) -> LightRAGDomainRuntime:
        try:
            return self.domain_registry.validate_available(domain_id)
        except LightRAGDomainRegistryError as exc:
            raise lightrag_domain_http_exception(exc) from exc

    def _validate_domain_provider_readiness(self, domain_id: str) -> LightRAGDomain | None:
        try:
            domain = self.domain_manifest.get_domain(domain_id)
        except Exception:
            # Legacy tests and manifests can store compact domain entries; keep them upload-compatible.
            return None
        if domain is None:
            return None
        # Keep legacy domains ingestible while still enforcing readiness for snapshot-backed domains.
        if domain.embedding is None:
            self._validate_llm_provider_readiness(domain_id)
            return domain
        try:
            self.profile_resolver.resolve_embedding_profile(domain.embedding.profile_id)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=f"LightRAG domain '{domain_id}' embedding profile is invalid: {exc}",
            ) from exc
        secret_name = (domain.embedding.api_key_env_var or "").strip()
        if secret_name and not self.ai_settings_service.get_provider_secret_value(secret_name):
            raise HTTPException(
                status_code=400,
                detail=f"LightRAG domain '{domain_id}' is missing required provider secret: {secret_name}",
            )
        self._validate_llm_provider_readiness(domain_id)
        return domain

    def _validate_llm_provider_readiness(self, domain_id: str) -> None:
        try:
            self.profile_resolver.resolve_llm_profile()
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=f"LightRAG domain '{domain_id}' LLM profile is invalid: {exc}",
            ) from exc

    def _validate_domain_reachability(self, domain_id: str) -> None:
        if self.settings.index_jobs_inline:
            return
        report = LightRAGReachabilityPolicy(settings=self.settings).require_for_upload(domain_id)
        if report.healthy:
            return
        raise HTTPException(
            status_code=503,
            detail=self._domain_reachability_error_detail(report),
        )

    def _domain_reachability_error_detail(self, report: LightRAGReachabilityReport) -> dict:
        code = report.code or "lightrag_domain_unreachable"
        if code == "lightrag_domain_unhealthy":
            message = (
                f"LightRAG domain '{report.domain_id}' is registered but its health endpoint "
                f"is not healthy at {report.base_url}. Start or recreate the domain, then retry ingestion."
            )
        else:
            message = (
                f"LightRAG domain '{report.domain_id}' is registered but is not reachable from "
                "the current runtime network. Start or recreate the domain on the Context Engine "
                "Docker network or select a reachable domain."
            )
        return {
            "code": code,
            "domain_id": report.domain_id,
            "base_url": report.base_url,
            "message": message,
            "reason_code": report.reason_code,
            "reason": report.reason,
            "status_code": report.status_code,
        }
