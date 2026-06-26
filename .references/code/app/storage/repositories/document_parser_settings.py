from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.storage.tables import DocumentParserProfileRow, DocumentParserSettingsRow


class DocumentParserSettingsRepository:
    def __init__(self, session: Session):
        self.session = session

    def list_profiles(self) -> list[DocumentParserProfileRow]:
        query = select(DocumentParserProfileRow).order_by(
            DocumentParserProfileRow.display_name.asc(),
            DocumentParserProfileRow.id.asc(),
        )
        return list(self.session.scalars(query).all())

    def get_profile(self, profile_id: str) -> DocumentParserProfileRow | None:
        return self.session.get(DocumentParserProfileRow, profile_id)

    def create_profile(self, profile: DocumentParserProfileRow) -> DocumentParserProfileRow:
        self.session.add(profile)
        self.session.commit()
        self.session.refresh(profile)
        return profile

    def update_profile(self, profile: DocumentParserProfileRow) -> DocumentParserProfileRow:
        profile.updated_at = datetime.now(UTC)
        self.session.add(profile)
        self.session.commit()
        self.session.refresh(profile)
        return profile

    def get_settings(self) -> DocumentParserSettingsRow | None:
        return self.session.get(DocumentParserSettingsRow, 1)

    def set_active_profile(
        self, *, active_profile_id: str, updated_by_user_id: str | None = None
    ) -> DocumentParserSettingsRow:
        settings = self.get_settings()
        if settings is None:
            settings = DocumentParserSettingsRow(
                id=1,
                active_profile_id=active_profile_id,
                updated_by_user_id=updated_by_user_id,
            )
        else:
            settings.active_profile_id = active_profile_id
            settings.updated_by_user_id = updated_by_user_id
            settings.updated_at = datetime.now(UTC)
        self.session.add(settings)
        self.session.commit()
        self.session.refresh(settings)
        return settings
