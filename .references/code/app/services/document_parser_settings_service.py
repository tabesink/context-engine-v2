import os

from app.document_processing.parser_errors import DocumentParserError
from app.document_processing.reducto_client import ReductoClient
from app.domain.document_parsers import DocumentParserProviderKind
from app.schemas.document_parser_settings import (
    DocumentParserProfileResponse,
    DocumentParserProfileTestResult,
    DocumentParserSettingsResponse,
)
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.repositories.document_parser_settings import DocumentParserSettingsRepository
from app.storage.tables import DocumentParserProfileRow


class DocumentParserSettingsService:
    def __init__(
        self,
        repository: DocumentParserSettingsRepository,
        secret_repository: AIProviderSecretRepository | None = None,
    ):
        self.repository = repository
        self.secret_repository = secret_repository

    def get_settings(self) -> DocumentParserSettingsResponse:
        self.ensure_seeded()
        settings = self.repository.get_settings()
        if settings is None:
            raise ValueError("Document parser settings are not configured")

        profiles = self.repository.list_profiles()
        return DocumentParserSettingsResponse(
            active_profile_id=settings.active_profile_id,
            profiles=[
                self._to_response(profile, is_active=profile.id == settings.active_profile_id)
                for profile in profiles
            ],
            secret_status=self._secret_status(profiles),
        )

    def set_active_profile(
        self, *, active_profile_id: str, updated_by_user_id: str | None = None
    ) -> DocumentParserSettingsResponse:
        self.ensure_seeded()
        profile = self.repository.get_profile(active_profile_id)
        if profile is None:
            raise ValueError(f"Profile '{active_profile_id}' does not exist")
        if not profile.is_enabled:
            raise ValueError(f"Profile '{active_profile_id}' is disabled")
        if not self._is_supported_provider(profile.provider):
            raise ValueError(f"Profile '{active_profile_id}' uses unsupported parser provider")
        self.repository.set_active_profile(
            active_profile_id=active_profile_id,
            updated_by_user_id=updated_by_user_id,
        )
        return self.get_settings()

    def ensure_seeded(self) -> None:
        profiles = {profile.id: profile for profile in self.repository.list_profiles()}
        for profile in self._seed_profiles():
            if profile.id not in profiles:
                self.repository.create_profile(profile)

        settings = self.repository.get_settings()
        if settings is None:
            self.repository.set_active_profile(active_profile_id="docling-local", updated_by_user_id=None)
            return
        if self.repository.get_profile(settings.active_profile_id) is None:
            self.repository.set_active_profile(active_profile_id="docling-local", updated_by_user_id=None)

    def validate_active_profile_ready_for_ingestion(self) -> DocumentParserProfileRow:
        self.ensure_seeded()
        settings = self.repository.get_settings()
        if settings is None:
            raise ValueError("Document parser settings are not configured")

        profile = self.repository.get_profile(settings.active_profile_id)
        if profile is None:
            raise ValueError(f"Active parser profile '{settings.active_profile_id}' does not exist")
        if not profile.is_enabled:
            raise ValueError(f"Active parser profile '{profile.id}' is disabled")
        if not self._is_supported_provider(profile.provider):
            raise ValueError(f"Active parser profile '{profile.id}' uses unsupported parser provider")

        secret_name = (profile.api_key_env_var or "").strip()
        if secret_name and not self.get_provider_secret_value(secret_name):
            raise ValueError(
                f"Active parser profile '{profile.id}' is missing required secret '{secret_name}'"
            )
        return profile

    def get_provider_secret_value(self, secret_name: str | None) -> str | None:
        if not secret_name:
            return None
        normalized = secret_name.strip().upper()
        if not normalized:
            return None
        if self.secret_repository is not None:
            stored = self.secret_repository.get_secret(normalized)
            if stored:
                return stored
        return os.getenv(normalized)

    def test_profile(self, profile_id: str) -> DocumentParserProfileTestResult:
        self.ensure_seeded()
        profile = self.repository.get_profile(profile_id)
        if profile is None:
            raise ValueError(f"Profile '{profile_id}' does not exist")
        if not self._is_supported_provider(profile.provider):
            return DocumentParserProfileTestResult(
                profile_id=profile.id,
                provider=profile.provider,
                success=False,
                message="Profile uses unsupported parser provider",
            )
        if profile.provider == DocumentParserProviderKind.DOCLING.value:
            return DocumentParserProfileTestResult(
                profile_id=profile.id,
                provider=profile.provider,
                success=True,
                message="Configuration validation passed",
            )

        env_var = (profile.api_key_env_var or "").strip()
        if not env_var:
            return DocumentParserProfileTestResult(
                profile_id=profile.id,
                provider=profile.provider,
                success=False,
                message=f"Profile '{profile.id}' requires an API key env var",
            )
        secret_value = self.get_provider_secret_value(env_var)
        if not secret_value:
            return DocumentParserProfileTestResult(
                profile_id=profile.id,
                provider=profile.provider,
                success=False,
                message=f"Missing required secret: {env_var}",
            )
        try:
            self._build_reducto_client(profile.base_url, secret_value).validate_connectivity()
        except DocumentParserError as exc:
            return DocumentParserProfileTestResult(
                profile_id=profile.id,
                provider=profile.provider,
                success=False,
                message=str(exc),
            )
        return DocumentParserProfileTestResult(
            profile_id=profile.id,
            provider=profile.provider,
            success=True,
            message="Configuration validation passed",
        )

    def _api_key_status(self, profile: DocumentParserProfileRow) -> str:
        env_var = (profile.api_key_env_var or "").strip()
        if not env_var:
            return "not_required"
        return "present" if self.get_provider_secret_value(env_var) else "missing"

    def _secret_status(self, profiles: list[DocumentParserProfileRow]) -> dict[str, str]:
        status: dict[str, str] = {}
        for profile in profiles:
            env_var = (profile.api_key_env_var or "").strip()
            if not env_var:
                continue
            status[env_var] = "present" if self.get_provider_secret_value(env_var) else "missing"
        return status

    def _to_response(
        self, profile: DocumentParserProfileRow, *, is_active: bool
    ) -> DocumentParserProfileResponse:
        return DocumentParserProfileResponse(
            id=profile.id,
            provider=profile.provider,
            display_name=profile.display_name,
            base_url=profile.base_url,
            api_key_env_var=profile.api_key_env_var,
            api_key_status=self._api_key_status(profile),
            is_enabled=profile.is_enabled,
            is_active=is_active,
            config=profile.config or {},
        )

    def _seed_profiles(self) -> list[DocumentParserProfileRow]:
        return [
            DocumentParserProfileRow(
                id="docling-local",
                provider=DocumentParserProviderKind.DOCLING.value,
                display_name="Docling Local",
                base_url=None,
                api_key_env_var=None,
                is_enabled=True,
                config={
                    "generate_picture_images": True,
                    "generate_page_images": True,
                    "images_scale": 2.0,
                },
            ),
            DocumentParserProfileRow(
                id="reducto-cloud",
                provider=DocumentParserProviderKind.REDUCTO.value,
                display_name="Reducto Cloud",
                base_url="https://platform.reducto.ai",
                api_key_env_var="REDUCTO_API_KEY",
                is_enabled=True,
                config={
                    "retrieval": {
                        "chunking": {"chunk_mode": "variable"},
                        "filter_blocks": ["Header", "Footer", "Page Number"],
                    },
                    "formatting": {"table_output_format": "md"},
                    "enhance": {"summarize_figures": True},
                    "settings": {"return_images": ["figure", "table"]},
                },
            ),
        ]

    def _is_supported_provider(self, provider: str) -> bool:
        return provider in {
            DocumentParserProviderKind.DOCLING.value,
            DocumentParserProviderKind.REDUCTO.value,
        }

    def _build_reducto_client(self, base_url: str | None, api_key: str) -> ReductoClient:
        normalized_base_url = (base_url or "").strip()
        if not normalized_base_url:
            raise ValueError("Reducto profile base URL is required")
        return ReductoClient(base_url=normalized_base_url, api_key=api_key)
