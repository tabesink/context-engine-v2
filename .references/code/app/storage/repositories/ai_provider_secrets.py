from datetime import UTC, datetime
from uuid import uuid4

from cryptography.fernet import InvalidToken
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.services.secret_crypto import SecretCryptoService
from app.storage.tables import AIProviderSecretRow, AIProviderSecretVersionRow


class AIProviderSecretRepository:
    def __init__(self, session: Session, crypto: SecretCryptoService):
        self.session = session
        self.crypto = crypto

    def has_secret(self, secret_name: str) -> bool:
        row = self.session.get(AIProviderSecretRow, secret_name)
        return bool(row and row.encrypted_value)

    def get_secret(self, secret_name: str) -> str | None:
        row = self.session.get(AIProviderSecretRow, secret_name)
        if row is None:
            return None
        try:
            return self.crypto.decrypt(row.encrypted_value)
        except InvalidToken:
            return None

    def set_secret(
        self,
        *,
        secret_name: str,
        value: str,
        updated_by_user_id: str | None,
        provider: str | None = None,
    ) -> AIProviderSecretRow:
        row = self.session.get(AIProviderSecretRow, secret_name)
        now = datetime.now(UTC)
        encrypted_value = self.crypto.encrypt(value)
        if row is None:
            row = AIProviderSecretRow(secret_name=secret_name, encrypted_value="")
            row.created_at = now
        row.encrypted_value = encrypted_value
        row.updated_by_user_id = updated_by_user_id
        row.updated_at = now
        self.session.add(row)
        version_row = AIProviderSecretVersionRow(
            id=self._new_version_id(secret_name),
            secret_name=secret_name,
            provider=provider,
            encrypted_value=encrypted_value,
            created_by_user_id=updated_by_user_id,
            created_at=now,
        )
        self.session.add(version_row)
        self.session.commit()
        self.session.refresh(row)
        return row

    def list_secret_versions(self, secret_name: str) -> list[AIProviderSecretVersionRow]:
        query = (
            select(AIProviderSecretVersionRow)
            .where(AIProviderSecretVersionRow.secret_name == secret_name)
            .order_by(AIProviderSecretVersionRow.created_at.desc(), AIProviderSecretVersionRow.id.desc())
        )
        return list(self.session.scalars(query).all())

    def latest_secret_version(self, secret_name: str) -> AIProviderSecretVersionRow | None:
        versions = self.list_secret_versions(secret_name)
        if not versions:
            return None
        return versions[0]

    def get_secret_version(self, version_id: str) -> AIProviderSecretVersionRow | None:
        return self.session.get(AIProviderSecretVersionRow, version_id)

    def get_secret_version_value(self, version_id: str) -> str | None:
        row = self.get_secret_version(version_id)
        if row is None:
            return None
        try:
            return self.crypto.decrypt(row.encrypted_value)
        except InvalidToken:
            return None

    def clear_secret(self, secret_name: str) -> bool:
        row = self.session.get(AIProviderSecretRow, secret_name)
        if row is None:
            return False
        self.session.delete(row)
        self.session.commit()
        return True

    def _new_version_id(self, secret_name: str) -> str:
        prefix = secret_name.lower().replace("_", "-")[:64]
        return f"{prefix}:{uuid4().hex}"

