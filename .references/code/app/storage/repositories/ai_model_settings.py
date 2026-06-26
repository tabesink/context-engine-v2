from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.storage.tables import AIModelProfileRow, AIModelSettingsRow, AISynthesisProfileRow


class AIModelSettingsRepository:
    def __init__(self, session: Session):
        self.session = session

    def list_profiles(self) -> list[AIModelProfileRow]:
        query = select(AIModelProfileRow).order_by(
            AIModelProfileRow.kind.asc(),
            AIModelProfileRow.display_name.asc(),
            AIModelProfileRow.id.asc(),
        )
        return list(self.session.scalars(query).all())

    def get_profile(self, profile_id: str) -> AIModelProfileRow | None:
        return self.session.get(AIModelProfileRow, profile_id)

    def create_profile(self, profile: AIModelProfileRow) -> AIModelProfileRow:
        self.session.add(profile)
        self.session.commit()
        self.session.refresh(profile)
        return profile

    def update_profile(self, profile: AIModelProfileRow) -> AIModelProfileRow:
        profile.updated_at = datetime.now(UTC)
        self.session.add(profile)
        self.session.commit()
        self.session.refresh(profile)
        return profile

    def get_settings(self) -> AIModelSettingsRow | None:
        return self.session.get(AIModelSettingsRow, 1)

    def set_defaults(
        self,
        *,
        llm_profile_id: str,
        embedding_profile_id: str,
        updated_by_user_id: str | None = None,
    ) -> AIModelSettingsRow:
        settings = self.get_settings()
        if settings is None:
            settings = AIModelSettingsRow(
                id=1,
                default_llm_profile_id=llm_profile_id,
                default_embedding_profile_id=embedding_profile_id,
                updated_by_user_id=updated_by_user_id,
            )
        else:
            settings.default_llm_profile_id = llm_profile_id
            settings.default_embedding_profile_id = embedding_profile_id
            settings.updated_by_user_id = updated_by_user_id
            settings.updated_at = datetime.now(UTC)
        self.session.add(settings)
        self.session.commit()
        self.session.refresh(settings)
        return settings

    def get_active_synthesis_profile(self) -> AISynthesisProfileRow | None:
        settings = self.get_settings()
        if settings is None or not settings.active_synthesis_profile_id:
            return None
        return self.session.get(AISynthesisProfileRow, settings.active_synthesis_profile_id)

    def get_synthesis_profile(self, profile_id: str) -> AISynthesisProfileRow | None:
        return self.session.get(AISynthesisProfileRow, profile_id)

    def list_synthesis_profiles(self) -> list[AISynthesisProfileRow]:
        query = select(AISynthesisProfileRow).order_by(
            AISynthesisProfileRow.created_at.desc(),
            AISynthesisProfileRow.id.desc(),
        )
        return list(self.session.scalars(query).all())

    def create_synthesis_profile_revision(
        self,
        *,
        source_profile_id: str,
        created_by_user_id: str | None = None,
        credential_version_id: str | None = None,
        supersedes_profile_id: str | None = None,
        validation_status: str | None = None,
        validation_message: str | None = None,
        validated_at: datetime | None = None,
    ) -> AISynthesisProfileRow:
        source_profile = self.get_profile(source_profile_id)
        if source_profile is None:
            raise ValueError(f"Profile '{source_profile_id}' does not exist")

        revision_number = 1
        if supersedes_profile_id:
            superseded = self.get_synthesis_profile(supersedes_profile_id)
            if superseded is None:
                raise ValueError(f"Synthesis profile '{supersedes_profile_id}' does not exist")
            revision_number = superseded.revision_number + 1

        revision = AISynthesisProfileRow(
            id=self._new_synthesis_profile_id(),
            source_profile_id=source_profile.id,
            provider=source_profile.provider,
            model=source_profile.model,
            base_url=source_profile.base_url,
            binding=source_profile.binding,
            api_key_env_var=source_profile.api_key_env_var,
            credential_version_id=credential_version_id,
            revision_number=revision_number,
            supersedes_profile_id=supersedes_profile_id,
            validation_status=validation_status,
            validation_message=validation_message,
            validated_at=validated_at,
            created_by_user_id=created_by_user_id,
            created_at=datetime.now(UTC),
        )
        self.session.add(revision)
        self.session.commit()
        self.session.refresh(revision)
        return revision

    def activate_synthesis_profile(
        self, synthesis_profile_id: str, *, updated_by_user_id: str | None = None
    ) -> AIModelSettingsRow:
        settings = self.get_settings()
        if settings is None:
            raise ValueError("AI settings are not configured")
        synthesis_profile = self.get_synthesis_profile(synthesis_profile_id)
        if synthesis_profile is None:
            raise ValueError(f"Synthesis profile '{synthesis_profile_id}' does not exist")
        settings.active_synthesis_profile_id = synthesis_profile.id
        settings.updated_by_user_id = updated_by_user_id
        settings.updated_at = datetime.now(UTC)
        self.session.add(settings)
        self.session.commit()
        self.session.refresh(settings)
        return settings

    def update_synthesis_profile_validation(
        self,
        synthesis_profile_id: str,
        *,
        validation_status: str,
        validation_message: str | None,
        validated_at: datetime | None,
    ) -> AISynthesisProfileRow:
        synthesis_profile = self.get_synthesis_profile(synthesis_profile_id)
        if synthesis_profile is None:
            raise ValueError(f"Synthesis profile '{synthesis_profile_id}' does not exist")
        synthesis_profile.validation_status = validation_status
        synthesis_profile.validation_message = validation_message
        synthesis_profile.validated_at = validated_at
        self.session.add(synthesis_profile)
        self.session.commit()
        self.session.refresh(synthesis_profile)
        return synthesis_profile

    def _new_synthesis_profile_id(self) -> str:
        return f"synth:{uuid4().hex}"

