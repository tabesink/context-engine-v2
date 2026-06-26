import os
from datetime import UTC, datetime

import httpx

from app.domain.ai_models import ModelProfileKind, ProviderKind
from app.schemas.ai_settings import (
    AISynthesisProfileResponse,
    AISynthesisSettings,
    AIModelProfileResponse,
    AISettingsDefaults,
    AISettingsResponse,
    ActivateSynthesisProfileRequest,
    CreateAIModelProfileRequest,
    CreateSynthesisCandidateRequest,
    ModelProfileTestResult,
    ProviderSecretTestResult,
    SynthesisProfileValidationResult,
    UpdateAIModelProfileRequest,
)
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.tables import AIModelProfileRow, AISynthesisProfileRow


class AIModelSettingsService:
    def __init__(
        self,
        repository: AIModelSettingsRepository,
        secret_repository: AIProviderSecretRepository | None = None,
    ):
        self.repository = repository
        self.secret_repository = secret_repository

    def get_settings(self) -> AISettingsResponse:
        self.ensure_seeded()
        settings = self.repository.get_settings()
        if settings is None:
            raise ValueError("AI settings are not configured")

        profiles = self.repository.list_profiles()
        defaults = AISettingsDefaults(
            llm_profile_id=settings.default_llm_profile_id,
            embedding_profile_id=settings.default_embedding_profile_id,
        )
        return AISettingsResponse(
            defaults=defaults,
            profiles=[
                self._to_response(
                    profile,
                    is_default=(
                        profile.id in {settings.default_llm_profile_id, settings.default_embedding_profile_id}
                    ),
                )
                for profile in profiles
            ],
            secret_status=self._secret_status(profiles),
            synthesis=self._build_synthesis_settings(),
        )

    def set_defaults(
        self,
        *,
        default_llm_profile_id: str,
        default_embedding_profile_id: str,
        updated_by_user_id: str | None = None,
    ) -> AISettingsResponse:
        self.ensure_seeded()
        llm = self._require_enabled(default_llm_profile_id, expected_kind=ModelProfileKind.LLM)
        embedding = self._require_enabled(
            default_embedding_profile_id, expected_kind=ModelProfileKind.EMBEDDING
        )
        self._validate_secret(llm)
        self._validate_secret(embedding)
        self.repository.set_defaults(
            llm_profile_id=llm.id,
            embedding_profile_id=embedding.id,
            updated_by_user_id=updated_by_user_id,
        )
        return self.get_settings()

    def create_profile(self, request: CreateAIModelProfileRequest) -> AIModelProfileResponse:
        existing = self.repository.get_profile(request.id)
        if existing:
            raise ValueError(f"Profile '{request.id}' already exists")
        if request.kind == ModelProfileKind.EMBEDDING and request.dimensions is None:
            raise ValueError("Embedding profiles must define dimensions")
        row = AIModelProfileRow(
            id=request.id,
            kind=request.kind.value,
            provider=request.provider.value,
            display_name=request.display_name,
            model=request.model,
            base_url=request.base_url,
            api_key_env_var=request.api_key_env_var,
            binding=request.binding,
            dimensions=request.dimensions,
            token_limit=request.token_limit,
            send_dimensions=request.send_dimensions,
            use_base64=request.use_base64,
            is_enabled=request.is_enabled,
            extra=request.extra,
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        created = self.repository.create_profile(row)
        return self._to_response(created, is_default=False)

    def update_profile(
        self,
        profile_id: str,
        request: UpdateAIModelProfileRequest,
        *,
        updated_by_user_id: str | None = None,
    ) -> AIModelProfileResponse:
        profile = self.repository.get_profile(profile_id)
        if profile is None:
            raise ValueError(f"Profile '{profile_id}' does not exist")
        patch = request.model_dump(exclude_unset=True)
        active_synthesis = self.repository.get_active_synthesis_profile()
        if (
            active_synthesis is not None
            and active_synthesis.source_profile_id == profile_id
            and patch.get("is_enabled") is False
        ):
            raise ValueError("Cannot disable the active chat synthesis source profile")
        for key, value in patch.items():
            setattr(profile, key, value)
        updated = self.repository.update_profile(profile)
        if (
            active_synthesis is not None
            and active_synthesis.source_profile_id == updated.id
            and patch
        ):
            self._create_candidate_from_source_profile(
                source_profile=updated,
                supersedes_profile_id=active_synthesis.id,
                created_by_user_id=updated_by_user_id,
                validation_message="Profile updated. Validate and activate this candidate to apply changes.",
            )
        settings = self.repository.get_settings()
        is_default = bool(
            settings
            and updated.id in {settings.default_llm_profile_id, settings.default_embedding_profile_id}
        )
        return self._to_response(updated, is_default=is_default)

    def test_profile(self, profile_id: str) -> ModelProfileTestResult:
        profile = self.repository.get_profile(profile_id)
        if profile is None:
            raise ValueError(f"Profile '{profile_id}' does not exist")
        try:
            self._validate_secret(profile)
        except ValueError as exc:
            return ModelProfileTestResult(
                profile_id=profile.id,
                kind=ModelProfileKind(profile.kind),
                success=False,
                message=str(exc),
            )
        vector_length = profile.dimensions if profile.kind == ModelProfileKind.EMBEDDING.value else None
        return ModelProfileTestResult(
            profile_id=profile.id,
            kind=ModelProfileKind(profile.kind),
            success=True,
            message="Configuration validation passed",
            vector_length=vector_length,
        )

    def set_provider_secret(
        self,
        *,
        secret_name: str,
        value: str,
        updated_by_user_id: str | None,
    ) -> AISettingsResponse:
        if self.secret_repository is None:
            raise ValueError("Provider secret storage is not configured")
        normalized = self._normalize_secret_name(secret_name)
        self.secret_repository.set_secret(
            secret_name=normalized,
            value=value,
            updated_by_user_id=updated_by_user_id,
            provider=self._infer_provider_for_secret(normalized),
        )
        return self.get_settings()

    def test_provider_secret(self, *, secret_name: str, value: str | None = None) -> ProviderSecretTestResult:
        self.ensure_seeded()
        normalized = self._normalize_secret_name(secret_name)
        candidate = value.strip() if value else ""
        secret_value = candidate or self.get_provider_secret_value(normalized)
        if not secret_value:
            return ProviderSecretTestResult(
                secret_name=normalized,
                success=False,
                message=f"Missing required secret: {normalized}",
            )
        profile = self._llm_profile_for_secret(normalized)
        if profile is None:
            return ProviderSecretTestResult(
                secret_name=normalized,
                success=False,
                message=f"No language model profile is configured to use {normalized}.",
            )
        if profile.provider not in {ProviderKind.OPENAI.value, ProviderKind.BEDROCK_OPENAI.value}:
            return ProviderSecretTestResult(
                secret_name=normalized,
                success=False,
                message="Provider does not support API key connectivity testing.",
            )
        if not profile.base_url.strip():
            return ProviderSecretTestResult(
                secret_name=normalized,
                success=False,
                message=f"Profile '{profile.id}' is missing a base URL.",
            )
        try:
            self._probe_openai_compatible_secret(base_url=profile.base_url, api_key=secret_value)
        except ValueError as exc:
            return ProviderSecretTestResult(secret_name=normalized, success=False, message=str(exc))
        return ProviderSecretTestResult(
            secret_name=normalized,
            success=True,
            message=f"{profile.display_name} credentials are valid.",
        )

    def create_synthesis_candidate(
        self,
        request: CreateSynthesisCandidateRequest,
        *,
        created_by_user_id: str | None = None,
    ) -> AISynthesisProfileResponse:
        source_profile = self._require_enabled(request.source_profile_id, expected_kind=ModelProfileKind.LLM)
        active_synthesis = self.repository.get_active_synthesis_profile()
        supersedes_profile_id = (
            active_synthesis.id if active_synthesis and active_synthesis.source_profile_id == source_profile.id else None
        )
        created = self._create_candidate_from_source_profile(
            source_profile=source_profile,
            supersedes_profile_id=supersedes_profile_id,
            created_by_user_id=created_by_user_id,
            credential_version_id=request.credential_version_id,
            validation_message="Pending validation.",
        )
        return self._to_synthesis_response(created)

    def validate_synthesis_candidate(self, synthesis_profile_id: str) -> SynthesisProfileValidationResult:
        synthesis_profile = self.repository.get_synthesis_profile(synthesis_profile_id)
        if synthesis_profile is None:
            raise ValueError(f"Synthesis profile '{synthesis_profile_id}' does not exist")
        source_profile = self.repository.get_profile(synthesis_profile.source_profile_id)
        if source_profile is None:
            raise ValueError(f"Profile '{synthesis_profile.source_profile_id}' does not exist")

        try:
            self._validate_candidate_inputs(source_profile=source_profile, synthesis_profile=synthesis_profile)
        except ValueError as exc:
            self.repository.update_synthesis_profile_validation(
                synthesis_profile_id,
                validation_status="failed",
                validation_message=str(exc),
                validated_at=None,
            )
            return SynthesisProfileValidationResult(
                synthesis_profile_id=synthesis_profile_id,
                success=False,
                message=str(exc),
                validation_status="failed",
            )

        self.repository.update_synthesis_profile_validation(
            synthesis_profile_id,
            validation_status="validated",
            validation_message="Configuration validation passed",
            validated_at=datetime.now(UTC),
        )
        return SynthesisProfileValidationResult(
            synthesis_profile_id=synthesis_profile_id,
            success=True,
            message="Configuration validation passed",
            validation_status="validated",
        )

    def activate_synthesis_profile(
        self,
        request: ActivateSynthesisProfileRequest,
        *,
        updated_by_user_id: str | None = None,
    ) -> AISettingsResponse:
        synthesis_profile = self.repository.get_synthesis_profile(request.synthesis_profile_id)
        if synthesis_profile is None:
            raise ValueError(f"Synthesis profile '{request.synthesis_profile_id}' does not exist")
        source_profile = self.repository.get_profile(synthesis_profile.source_profile_id)
        if source_profile is None:
            raise ValueError(f"Profile '{synthesis_profile.source_profile_id}' does not exist")
        if source_profile.kind != ModelProfileKind.LLM.value:
            raise ValueError("Only text-generation candidates can be activated")
        if not source_profile.is_enabled:
            raise ValueError("Only enabled text-generation candidates can be activated")
        if synthesis_profile.validation_status != "validated":
            raise ValueError("Only validated candidates can be activated")
        self.repository.activate_synthesis_profile(
            synthesis_profile.id,
            updated_by_user_id=updated_by_user_id,
        )
        return self.get_settings()

    def clear_provider_secret(self, *, secret_name: str) -> AISettingsResponse:
        if self.secret_repository is None:
            raise ValueError("Provider secret storage is not configured")
        self.secret_repository.clear_secret(self._normalize_secret_name(secret_name))
        return self.get_settings()

    def get_provider_secret_value(self, secret_name: str | None) -> str | None:
        if not secret_name:
            return None
        normalized = self._normalize_secret_name(secret_name)
        if self.secret_repository is not None:
            stored = self.secret_repository.get_secret(normalized)
            if stored:
                return stored
        return os.getenv(normalized)

    def get_profile(self, profile_id: str) -> AIModelProfileRow | None:
        self.ensure_seeded()
        return self.repository.get_profile(profile_id)

    def resolve_defaults(self) -> tuple[AIModelProfileRow, AIModelProfileRow]:
        self.ensure_seeded()
        settings = self.repository.get_settings()
        if settings is None:
            raise ValueError("AI settings are not configured")
        llm = self._require_enabled(settings.default_llm_profile_id, expected_kind=ModelProfileKind.LLM)
        embedding = self._require_enabled(
            settings.default_embedding_profile_id, expected_kind=ModelProfileKind.EMBEDDING
        )
        return llm, embedding

    def ensure_seeded(self) -> None:
        if self.repository.list_profiles():
            if self.repository.get_settings() is not None:
                return
        defaults = [
            AIModelProfileRow(
                id="openai-gpt-4o-mini",
                kind=ModelProfileKind.LLM.value,
                provider=ProviderKind.OPENAI.value,
                display_name="OpenAI gpt-4o-mini",
                model="gpt-4o-mini",
                base_url="https://api.openai.com/v1",
                api_key_env_var="OPENAI_API_KEY",
                binding="openai",
                is_enabled=True,
                extra={},
            ),
            AIModelProfileRow(
                id="bedrock-gpt-oss-120b",
                kind=ModelProfileKind.LLM.value,
                provider=ProviderKind.BEDROCK_OPENAI.value,
                display_name="Bedrock GPT OSS 120B",
                model="openai.gpt-oss-120b-1:0",
                base_url="https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
                api_key_env_var="AWS_BEARER_TOKEN_BEDROCK",
                binding="openai",
                is_enabled=True,
                extra={},
            ),
            AIModelProfileRow(
                id="openai-text-embedding-3-small",
                kind=ModelProfileKind.EMBEDDING.value,
                provider=ProviderKind.OPENAI.value,
                display_name="OpenAI text-embedding-3-small",
                model="text-embedding-3-small",
                base_url="https://api.openai.com/v1",
                api_key_env_var="OPENAI_API_KEY",
                binding="openai",
                dimensions=1536,
                token_limit=8192,
                is_enabled=True,
                extra={},
            ),
            AIModelProfileRow(
                id="openai-text-embedding-3-large",
                kind=ModelProfileKind.EMBEDDING.value,
                provider=ProviderKind.OPENAI.value,
                display_name="OpenAI text-embedding-3-large",
                model="text-embedding-3-large",
                base_url="https://api.openai.com/v1",
                api_key_env_var="OPENAI_API_KEY",
                binding="openai",
                dimensions=3072,
                token_limit=8192,
                is_enabled=True,
                extra={},
            ),
        ]
        for profile in defaults:
            if self.repository.get_profile(profile.id) is None:
                self.repository.create_profile(profile)
        self.repository.set_defaults(
            llm_profile_id="openai-gpt-4o-mini",
            embedding_profile_id="openai-text-embedding-3-small",
            updated_by_user_id=None,
        )

    def _require_enabled(
        self, profile_id: str, *, expected_kind: ModelProfileKind
    ) -> AIModelProfileRow:
        profile = self.repository.get_profile(profile_id)
        if profile is None:
            raise ValueError(f"Profile '{profile_id}' does not exist")
        if profile.kind != expected_kind.value:
            raise ValueError(f"Profile '{profile_id}' is not a {expected_kind.value} profile")
        if not profile.is_enabled:
            raise ValueError(f"Profile '{profile_id}' is disabled")
        return profile

    def _validate_secret(self, profile: AIModelProfileRow) -> None:
        env_var = (profile.api_key_env_var or "").strip()
        if profile.provider == ProviderKind.OLLAMA.value:
            return
        if not env_var:
            raise ValueError(f"Profile '{profile.id}' requires an API key env var")
        if not self.get_provider_secret_value(env_var):
            raise ValueError(f"Missing required secret: {env_var}")

    def _api_key_status(self, profile: AIModelProfileRow) -> str:
        if profile.provider == ProviderKind.OLLAMA.value:
            return "not_required"
        env_var = (profile.api_key_env_var or "").strip()
        if not env_var:
            return "missing"
        return "present" if self.get_provider_secret_value(env_var) else "missing"

    def _secret_status(self, profiles: list[AIModelProfileRow]) -> dict[str, str]:
        status: dict[str, str] = {}
        for profile in profiles:
            env_var = (profile.api_key_env_var or "").strip()
            if not env_var:
                continue
            status[env_var] = "present" if self.get_provider_secret_value(env_var) else "missing"
        return status

    def _normalize_secret_name(self, secret_name: str) -> str:
        normalized = secret_name.strip().upper()
        if not normalized:
            raise ValueError("Secret name is required")
        return normalized

    def _to_response(self, profile: AIModelProfileRow, *, is_default: bool) -> AIModelProfileResponse:
        return AIModelProfileResponse(
            id=profile.id,
            kind=ModelProfileKind(profile.kind),
            provider=ProviderKind(profile.provider),
            display_name=profile.display_name,
            model=profile.model,
            base_url=profile.base_url,
            api_key_env_var=profile.api_key_env_var,
            api_key_status=self._api_key_status(profile),
            binding=profile.binding,
            dimensions=profile.dimensions,
            token_limit=profile.token_limit,
            send_dimensions=profile.send_dimensions,
            use_base64=profile.use_base64,
            is_enabled=profile.is_enabled,
            is_default=is_default,
            extra=profile.extra or {},
        )

    def _build_synthesis_settings(self) -> AISynthesisSettings:
        settings = self.repository.get_settings()
        active_profile_id = settings.active_synthesis_profile_id if settings else None
        profiles = [self._to_synthesis_response(row, active_profile_id=active_profile_id) for row in self.repository.list_synthesis_profiles()]
        return AISynthesisSettings(
            active_profile_id=active_profile_id,
            profiles=profiles,
        )

    def _to_synthesis_response(
        self,
        row: AISynthesisProfileRow,
        *,
        active_profile_id: str | None = None,
    ) -> AISynthesisProfileResponse:
        source_profile = self.repository.get_profile(row.source_profile_id)
        source_profile_display_name = source_profile.display_name if source_profile else row.source_profile_id
        source_is_enabled = source_profile.is_enabled if source_profile else False
        active_id = active_profile_id
        if active_id is None:
            settings = self.repository.get_settings()
            active_id = settings.active_synthesis_profile_id if settings else None
        return AISynthesisProfileResponse(
            id=row.id,
            source_profile_id=row.source_profile_id,
            source_profile_display_name=source_profile_display_name,
            provider=ProviderKind(row.provider),
            model=row.model,
            is_source_profile_enabled=source_is_enabled,
            credential_version_id=row.credential_version_id,
            revision_number=row.revision_number,
            supersedes_profile_id=row.supersedes_profile_id,
            validation_status=row.validation_status,
            validation_message=row.validation_message,
            validated_at=row.validated_at,
            created_at=row.created_at,
            is_active=bool(active_id and row.id == active_id),
        )

    def _validate_candidate_inputs(
        self,
        *,
        source_profile: AIModelProfileRow,
        synthesis_profile: AISynthesisProfileRow,
    ) -> None:
        if source_profile.kind != ModelProfileKind.LLM.value:
            raise ValueError("Only text-generation profiles can be validated")
        if not source_profile.is_enabled:
            raise ValueError(f"Profile '{source_profile.id}' is disabled")
        if not source_profile.model.strip():
            raise ValueError("Model identifier is required")
        if source_profile.provider in {
            ProviderKind.OPENAI.value,
            ProviderKind.BEDROCK_OPENAI.value,
        }:
            if not source_profile.base_url.strip():
                raise ValueError("Base URL is required for OpenAI-compatible providers")
            if not synthesis_profile.credential_version_id:
                raise ValueError("A credential version is required for this provider")
            if self.secret_repository is None:
                raise ValueError("Provider secret storage is not configured")
            if not self.secret_repository.get_secret_version_value(synthesis_profile.credential_version_id):
                raise ValueError("Credential version is missing or invalid")

    def _create_candidate_from_source_profile(
        self,
        *,
        source_profile: AIModelProfileRow,
        supersedes_profile_id: str | None,
        created_by_user_id: str | None,
        credential_version_id: str | None = None,
        validation_message: str | None = None,
    ) -> AISynthesisProfileRow:
        resolved_credential_version_id = credential_version_id or self._resolve_candidate_credential_version(source_profile)
        return self.repository.create_synthesis_profile_revision(
            source_profile_id=source_profile.id,
            created_by_user_id=created_by_user_id,
            credential_version_id=resolved_credential_version_id,
            supersedes_profile_id=supersedes_profile_id,
            validation_status="pending",
            validation_message=validation_message,
            validated_at=None,
        )

    def _resolve_candidate_credential_version(self, source_profile: AIModelProfileRow) -> str | None:
        env_var = (source_profile.api_key_env_var or "").strip()
        if source_profile.provider == ProviderKind.OLLAMA.value:
            return None
        if not env_var:
            raise ValueError(f"Profile '{source_profile.id}' requires an API key env var")
        if self.secret_repository is None:
            raise ValueError("Provider secret storage is not configured")
        latest_version = self.secret_repository.latest_secret_version(env_var)
        if latest_version is None:
            raise ValueError(
                f"Missing credential version for '{env_var}'. Save provider credentials before creating a candidate."
            )
        return latest_version.id

    def _infer_provider_for_secret(self, secret_name: str) -> str | None:
        for profile in self.repository.list_profiles():
            env_var = (profile.api_key_env_var or "").strip().upper()
            if env_var == secret_name and profile.kind == ModelProfileKind.LLM.value:
                return profile.provider
        return None

    def _llm_profile_for_secret(self, secret_name: str) -> AIModelProfileRow | None:
        for profile in self.repository.list_profiles():
            env_var = (profile.api_key_env_var or "").strip().upper()
            if env_var == secret_name and profile.kind == ModelProfileKind.LLM.value:
                return profile
        return None

    def _probe_openai_compatible_secret(self, *, base_url: str, api_key: str) -> None:
        url = f"{base_url.rstrip('/')}/models"
        try:
            response = httpx.get(
                url,
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=15.0,
            )
            response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise ValueError("API key test timed out while contacting the provider.") from exc
        except httpx.NetworkError as exc:
            raise ValueError("API key test failed because the provider is unreachable.") from exc
        except httpx.HTTPStatusError as exc:
            status_code = exc.response.status_code
            if status_code in {401, 403}:
                raise ValueError("API key was rejected by the provider.") from exc
            raise ValueError(f"Provider connectivity test failed ({status_code}).") from exc

