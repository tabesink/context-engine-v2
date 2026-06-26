from __future__ import annotations

from app.chat_synthesis.models import ResolvedSynthesisConfig, SynthesisConfigurationError
from app.domain.ai_models import ProviderKind
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository


class ActiveSynthesisProfileResolver:
    def __init__(
        self,
        *,
        settings_repository: AIModelSettingsRepository,
        secret_repository: AIProviderSecretRepository,
    ) -> None:
        self.settings_repository = settings_repository
        self.secret_repository = secret_repository

    def resolve_active_profile(self) -> ResolvedSynthesisConfig:
        profile = self.settings_repository.get_active_synthesis_profile()
        if profile is None:
            raise SynthesisConfigurationError(
                code="synthesis_configuration_unavailable",
                message="Chat is not configured yet.",
            )
        provider = str(profile.provider)
        api_key = self._resolve_api_key(provider=provider, credential_version_id=profile.credential_version_id)
        return ResolvedSynthesisConfig(
            synthesis_profile_id=profile.id,
            source_profile_id=profile.source_profile_id,
            revision_number=profile.revision_number,
            provider=provider,
            model=profile.model,
            base_url=profile.base_url,
            credential_version_id=profile.credential_version_id,
            api_key=api_key,
        )

    def _resolve_api_key(self, *, provider: str, credential_version_id: str | None) -> str | None:
        if provider == ProviderKind.OLLAMA.value:
            return None
        if not credential_version_id:
            raise SynthesisConfigurationError(
                code="synthesis_configuration_invalid",
                message="Active synthesis profile is missing credentials.",
            )
        api_key = self.secret_repository.get_secret_version_value(credential_version_id)
        if not api_key:
            raise SynthesisConfigurationError(
                code="synthesis_configuration_invalid",
                message="Active synthesis credentials are unavailable.",
            )
        return api_key
