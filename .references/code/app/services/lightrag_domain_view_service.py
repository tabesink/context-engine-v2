from dataclasses import dataclass
import os
from pathlib import Path
from typing import Any, Literal

from app.core.config import Settings, get_settings
from app.services.secret_crypto import SecretCryptoService
from app.services.lightrag_domain_registry import (
    LightRAGDomainRegistry,
    LightRAGDomainRegistryError,
)
from app.services.lightrag_reachability_service import (
    LightRAGReachabilityReport,
    LightRAGReachabilityService,
)
from app.services.lightrag_reachability_policy import LightRAGReachabilityPolicy
from app.storage.repositories.lightrag_domains import (
    BLOCKED_DOMAIN_STATES,
    HIDDEN_DOMAIN_STATES,
    LightRAGDomainRepository,
)
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.tables import LightRAGDomainRow


@dataclass(frozen=True)
class LightRAGDomainView:
    id: str
    display_name: str
    host_port: int | None
    status: str | None
    is_healthy: bool | None
    is_default: bool
    available: bool
    unavailable_reason: str | None
    registry_available: bool
    lifecycle_state: str | None
    health_status: str | None
    manifest_status: str | None
    management_state: str
    sources: tuple[str, ...]
    metadata: dict[str, Any] | None = None
    created_at: Any | None = None
    updated_at: Any | None = None
    reachability: dict[str, object] | None = None
    artifact_diagnostics: dict[str, Any] | None = None
    lifecycle: Literal["running", "starting", "stopped", "needs_setup", "degraded", "error", "deleting"] = "error"
    health: Literal["healthy", "degraded", "unknown", "not_applicable"] = "unknown"
    reachability_reason: str | None = None
    provider_artifact_stale: bool = False

    def user_payload(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "display_name": self.display_name,
            "host_port": self.host_port,
            "is_healthy": self.is_healthy,
            "is_default": self.is_default,
            "status": self.status,
            "available": self.available,
            "unavailable_reason": self.unavailable_reason,
            "registry_available": self.registry_available,
            "lifecycle_state": self.lifecycle_state,
            "manifest_status": self.manifest_status,
            "management_state": self.management_state,
            "sources": list(self.sources),
            "reachability": self.reachability,
            "lifecycle": self.lifecycle,
            "health": self.health,
            "reachability_reason": self.reachability_reason,
            "provider_artifact_stale": self.provider_artifact_stale,
        }

    def admin_payload(self) -> dict[str, Any]:
        return {
            **self.user_payload(),
            "state": self.lifecycle_state,
            "health_status": self.health_status,
            "metadata": self.metadata,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "artifact_diagnostics": self.artifact_diagnostics,
        }


class LightRAGDomainReadService:
    def __init__(
        self,
        session: Any,
        *,
        settings: Settings | None = None,
        registry: LightRAGDomainRegistry | None = None,
        reachability: LightRAGReachabilityService | None = None,
    ):
        self.session = session
        self.settings = settings or get_settings()
        self.registry = registry or LightRAGDomainRegistry(settings=self.settings)
        self.repository = LightRAGDomainRepository(session)
        self.ai_settings = AIModelSettingsRepository(session)
        self.ai_secrets = AIProviderSecretRepository(
            session,
            SecretCryptoService.from_settings(self.settings),
        )
        self.reachability = reachability or LightRAGReachabilityService(settings=self.settings)
        self.reachability_policy = LightRAGReachabilityPolicy(
            settings=self.settings,
            service=self.reachability,
        )

    def list_public_domains(self) -> list[LightRAGDomainView]:
        return [
            view
            for view in self._manifest_views(include_reachability=False)
            if view.lifecycle_state not in BLOCKED_DOMAIN_STATES
        ]

    def list_admin_domains(
        self,
        *,
        include_reachability: bool = False,
        limit: int = 200,
        offset: int = 0,
    ) -> list[LightRAGDomainView]:
        manifest_views = self._manifest_views(include_reachability=include_reachability)
        seen = {view.id for view in manifest_views}
        db_only = [
            self._db_only_view(row)
            for row in self.repository.list(limit=limit, offset=offset)
            if row.id not in seen
        ]
        return [*manifest_views, *db_only]

    def _manifest_views(self, *, include_reachability: bool) -> list[LightRAGDomainView]:
        views: list[LightRAGDomainView] = []
        for domain in self.registry.manifest.list_domains():
            entry = domain.to_manifest_dict()
            domain_id = str(entry["id"])
            row = self.repository.get(domain_id)
            if row is not None and row.state in HIDDEN_DOMAIN_STATES:
                continue
            views.append(
                self._manifest_view(
                    entry,
                    row=row,
                    include_reachability=include_reachability,
                )
            )
        return views

    def _manifest_view(
        self,
        entry: dict[str, Any],
        *,
        row: LightRAGDomainRow | None,
        include_reachability: bool,
    ) -> LightRAGDomainView:
        domain_id = str(entry["id"])
        try:
            availability = self.registry.availability_for(domain_id)
            registry_available = availability.available
            unavailable_reason = availability.reason
        except LightRAGDomainRegistryError as exc:
            registry_available = False
            unavailable_reason = str(exc)

        manifest_status = _optional_string(entry.get("status"))
        display_name = _optional_string(entry.get("display_name"))
        if display_name is None and row is not None:
            display_name = row.display_name
        reachability = self._reachability(domain_id) if include_reachability else None
        artifact_diagnostics = self._artifact_diagnostics(entry, row=row)
        reachability_reason = _reachability_reason(reachability)
        health = _canonical_health(
            is_healthy=entry.get("is_healthy"),
            health_status=row.health_status if row else None,
            reachability=reachability,
        )
        lifecycle = _canonical_lifecycle(
            lifecycle_state=row.state if row else None,
            manifest_status=manifest_status,
            unavailable_reason=unavailable_reason,
            health=health,
            reachability=reachability,
        )
        return LightRAGDomainView(
            id=domain_id,
            display_name=display_name or domain_id,
            host_port=_optional_int(entry.get("host_port")),
            status=manifest_status,
            is_healthy=entry.get("is_healthy"),
            is_default=bool(entry.get("is_default", False)),
            available=registry_available,
            unavailable_reason=unavailable_reason,
            registry_available=registry_available,
            lifecycle_state=row.state if row else None,
            health_status=row.health_status if row else None,
            manifest_status=manifest_status,
            management_state="managed" if row else "manifest_only",
            sources=("manifest", "database") if row else ("manifest",),
            metadata=row.meta if row else None,
            created_at=row.created_at if row else entry.get("created_at"),
            updated_at=row.updated_at if row else entry.get("updated_at"),
            reachability=reachability,
            artifact_diagnostics=artifact_diagnostics,
            lifecycle=lifecycle,
            health=health,
            reachability_reason=reachability_reason,
            provider_artifact_stale=_provider_artifact_stale(artifact_diagnostics),
        )

    def _db_only_view(self, row: LightRAGDomainRow) -> LightRAGDomainView:
        metadata = row.meta if isinstance(row.meta, dict) else {}
        return LightRAGDomainView(
            id=row.id,
            display_name=row.display_name,
            host_port=_optional_int(metadata.get("host_port")),
            status=row.state,
            is_healthy=_health_status_bool(row.health_status),
            is_default=False,
            available=False,
            unavailable_reason=f"LightRAG domain '{row.id}' is not registered in the domain manifest",
            registry_available=False,
            lifecycle_state=row.state,
            health_status=row.health_status,
            manifest_status=None,
            management_state="db_only",
            sources=("database",),
            metadata=row.meta,
            created_at=row.created_at,
            updated_at=row.updated_at,
            reachability=None,
            artifact_diagnostics={
                "status": "missing",
                "issues": ["domain_manifest_missing"],
            },
            lifecycle=_canonical_lifecycle(
                lifecycle_state=row.state,
                manifest_status=None,
                unavailable_reason=f"LightRAG domain '{row.id}' is not registered in the domain manifest",
                health=_canonical_health(
                    is_healthy=_health_status_bool(row.health_status),
                    health_status=row.health_status,
                    reachability=None,
                ),
                reachability=None,
            ),
            health=_canonical_health(
                is_healthy=_health_status_bool(row.health_status),
                health_status=row.health_status,
                reachability=None,
            ),
            reachability_reason=None,
            provider_artifact_stale=False,
        )

    def _reachability(self, domain_id: str) -> dict[str, object]:
        try:
            report = self.reachability_policy.probe_for_admin_list(domain_id)
        except Exception as exc:
            report = LightRAGReachabilityReport(
                domain_id=domain_id,
                base_url="",
                healthy=False,
                code="lightrag_domain_unreachable",
                reason_code="probe_failed",
                reason=str(exc),
            )
        return report.as_dict()

    def _artifact_diagnostics(
        self,
        entry: dict[str, Any],
        *,
        row: LightRAGDomainRow | None,
    ) -> dict[str, Any]:
        if row is None:
            return {
                "status": "manifest_only",
                "issues": ["database_desired_state_missing"],
            }
        metadata = row.meta if isinstance(row.meta, dict) else {}
        desired = metadata.get("desired_manifest")
        if not isinstance(desired, dict):
            return {
                "status": "unknown",
                "issues": ["desired_manifest_missing"],
            }

        issues: list[str] = []
        for field in ("display_name", "host_port", "service_name"):
            if desired.get(field) != entry.get(field):
                issues.append(f"manifest_{field}_stale")

        paths = entry.get("paths") if isinstance(entry.get("paths"), dict) else {}
        env_file = _optional_string(paths.get("env_file"))
        if env_file and not Path(env_file).is_file():
            issues.append("domain_env_missing")
        if not self.settings.lightrag_compose_file.is_file():
            issues.append("compose_missing")
        current_provider = self._current_provider_artifact(entry)
        generated_provider = metadata.get("provider_artifact")
        if isinstance(generated_provider, dict) and current_provider is not None:
            if generated_provider != current_provider:
                issues.append("provider_artifacts_stale")
        if current_provider is not None:
            for profile in current_provider.get("profiles", []):
                secret_name = _optional_string(profile.get("api_key_env_var"))
                if secret_name and not profile.get("secret_configured"):
                    issues.append(f"provider_secret_{secret_name}_missing")

        issues = list(dict.fromkeys(issues))
        if any(issue.endswith("_missing") for issue in issues):
            status = "missing"
        elif issues:
            status = "stale"
        else:
            status = "current"
        return {
            "status": status,
            "issues": issues,
        }

    def _current_provider_artifact(self, entry: dict[str, Any]) -> dict[str, Any] | None:
        settings = self.ai_settings.get_settings()
        if settings is None:
            return None
        profiles: list[dict[str, object]] = []
        llm = self.ai_settings.get_profile(settings.default_llm_profile_id)
        if llm is not None:
            profiles.append(
                {
                    "kind": "llm",
                    "profile_id": llm.id,
                    "provider": llm.provider,
                    "binding": llm.binding,
                    "base_url": llm.base_url,
                    "model": llm.model,
                    "api_key_env_var": llm.api_key_env_var,
                    "secret_configured": self._provider_secret_configured(llm.api_key_env_var),
                }
            )
        embedding = entry.get("embedding") if isinstance(entry.get("embedding"), dict) else None
        if embedding is not None:
            secret_name = _optional_string(embedding.get("api_key_env_var"))
            profiles.append(
                {
                    "kind": "embedding",
                    "profile_id": _optional_string(embedding.get("profile_id")),
                    "provider": _optional_string(embedding.get("provider")),
                    "binding": _optional_string(embedding.get("binding")),
                    "base_url": _optional_string(embedding.get("base_url")),
                    "model": _optional_string(embedding.get("model")),
                    "api_key_env_var": secret_name,
                    "dimensions": embedding.get("dimensions"),
                    "secret_configured": self._provider_secret_configured(secret_name),
                }
            )
        return {"profiles": profiles}

    def _provider_secret_configured(self, secret_name: str | None) -> bool:
        if not secret_name:
            return True
        return bool(self.ai_secrets.get_secret(secret_name) or os.getenv(secret_name))


def _optional_string(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _optional_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _health_status_bool(value: str | None) -> bool | None:
    if value == "healthy":
        return True
    if value == "unhealthy":
        return False
    return None


def _reachability_reason(reachability: dict[str, object] | None) -> str | None:
    if not isinstance(reachability, dict):
        return None
    if reachability.get("ok") is True:
        return None
    reason_code = _optional_string(reachability.get("reason_code"))
    if reason_code:
        return reason_code
    code = _optional_string(reachability.get("code"))
    if code:
        return code
    reason = _optional_string(reachability.get("reason"))
    return reason or None


def _canonical_health(
    *,
    is_healthy: bool | None,
    health_status: str | None,
    reachability: dict[str, object] | None,
) -> Literal["healthy", "degraded", "unknown", "not_applicable"]:
    if health_status == "healthy" or is_healthy is True:
        return "healthy"
    if health_status == "unhealthy" or is_healthy is False:
        return "degraded"
    if isinstance(reachability, dict):
        if reachability.get("ok") is True:
            return "healthy"
        if reachability.get("ok") is False:
            return "degraded"
    return "unknown"


def _canonical_lifecycle(
    *,
    lifecycle_state: str | None,
    manifest_status: str | None,
    unavailable_reason: str | None,
    health: Literal["healthy", "degraded", "unknown", "not_applicable"],
    reachability: dict[str, object] | None,
) -> Literal["running", "starting", "stopped", "needs_setup", "degraded", "error", "deleting"]:
    state = (lifecycle_state or manifest_status or "").strip().lower()
    reason = (unavailable_reason or "").strip().lower()
    reachability_ok = isinstance(reachability, dict) and reachability.get("ok") is True
    reachability_failed = isinstance(reachability, dict) and reachability.get("ok") is False

    if state in {"archiving", "deleting", "removing", "delete_pending", "purging"}:
        return "deleting"
    if state in {"configuring", "creating", "pending", "provisioning", "starting", "booting", "active"}:
        return "starting"
    if state in {"needs_setup", "setup_required"}:
        return "needs_setup"
    if state in {"running", "running_unverified"}:
        if health == "degraded" or reachability_failed:
            return "degraded"
        return "running"
    if state in {"stopped", "configured"}:
        return "stopped"
    if state in {"failed", "error", "unhealthy"}:
        return "error"

    if any(marker in reason for marker in ("missing", "not configured", "not_configured", "setup", "provider", "embedding")):
        return "needs_setup"
    if reachability_ok and health == "healthy":
        return "running"
    return "error"


def _provider_artifact_stale(artifact_diagnostics: dict[str, Any] | None) -> bool:
    if not isinstance(artifact_diagnostics, dict):
        return False
    issues = artifact_diagnostics.get("issues")
    if not isinstance(issues, list):
        return False
    return any(isinstance(issue, str) and issue.startswith("provider_") for issue in issues)
