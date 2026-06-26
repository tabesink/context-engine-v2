"""add active synthesis persistence and immutable credential versions

Revision ID: 0018_active_synthesis_persist
Revises: 0017_query_log_metadata
Create Date: 2026-06-23 15:55:00
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

from alembic import op
import sqlalchemy as sa

revision: str = "0018_active_synthesis_persist"
down_revision: str | None = "0017_query_log_metadata"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    return table_name in set(sa.inspect(bind).get_table_names())


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return any(column["name"] == column_name for column in inspector.get_columns(table_name))


def upgrade() -> None:
    if not _table_exists("ai_provider_secret_versions"):
        op.create_table(
            "ai_provider_secret_versions",
            sa.Column("id", sa.String(length=128), primary_key=True, nullable=False),
            sa.Column("secret_name", sa.String(length=128), nullable=False),
            sa.Column("provider", sa.String(length=32), nullable=True),
            sa.Column("encrypted_value", sa.Text(), nullable=False),
            sa.Column("created_by_user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            ),
        )
        op.create_index(
            "ix_ai_provider_secret_versions_secret_name",
            "ai_provider_secret_versions",
            ["secret_name"],
        )
        op.create_index(
            "ix_ai_provider_secret_versions_provider",
            "ai_provider_secret_versions",
            ["provider"],
        )
        op.create_index(
            "ix_ai_provider_secret_versions_created_at",
            "ai_provider_secret_versions",
            ["created_at"],
        )

    if not _table_exists("ai_synthesis_profiles"):
        op.create_table(
            "ai_synthesis_profiles",
            sa.Column("id", sa.String(length=128), primary_key=True, nullable=False),
            sa.Column(
                "source_profile_id",
                sa.String(length=128),
                sa.ForeignKey("ai_model_profiles.id"),
                nullable=False,
            ),
            sa.Column("provider", sa.String(length=32), nullable=False),
            sa.Column("model", sa.String(length=255), nullable=False),
            sa.Column("base_url", sa.String(length=1024), nullable=False),
            sa.Column("binding", sa.String(length=64), nullable=False),
            sa.Column("api_key_env_var", sa.String(length=128), nullable=True),
            sa.Column(
                "credential_version_id",
                sa.String(length=128),
                sa.ForeignKey("ai_provider_secret_versions.id"),
                nullable=True,
            ),
            sa.Column("revision_number", sa.Integer(), nullable=False, server_default="1"),
            sa.Column(
                "supersedes_profile_id",
                sa.String(length=128),
                sa.ForeignKey("ai_synthesis_profiles.id"),
                nullable=True,
            ),
            sa.Column("validation_status", sa.String(length=32), nullable=True),
            sa.Column("validation_message", sa.Text(), nullable=True),
            sa.Column("validated_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_by_user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            ),
        )
        op.create_index("ix_ai_synthesis_profiles_source_profile_id", "ai_synthesis_profiles", ["source_profile_id"])
        op.create_index("ix_ai_synthesis_profiles_created_at", "ai_synthesis_profiles", ["created_at"])

    if _table_exists("ai_model_settings") and not _column_exists(
        "ai_model_settings", "active_synthesis_profile_id"
    ):
        with op.batch_alter_table("ai_model_settings") as batch_op:
            batch_op.add_column(sa.Column("active_synthesis_profile_id", sa.String(length=128), nullable=True))
            batch_op.create_foreign_key(
                "fk_ai_model_settings_active_synthesis_profile_id",
                "ai_synthesis_profiles",
                ["active_synthesis_profile_id"],
                ["id"],
            )

    _backfill_active_synthesis_profile()


def _backfill_active_synthesis_profile() -> None:
    bind = op.get_bind()
    if not (
        _table_exists("ai_model_settings")
        and _table_exists("ai_model_profiles")
        and _table_exists("ai_provider_secrets")
        and _table_exists("ai_provider_secret_versions")
        and _table_exists("ai_synthesis_profiles")
    ):
        return

    settings_rows = bind.execute(
        sa.text(
            """
            SELECT id, default_llm_profile_id, updated_by_user_id, active_synthesis_profile_id
            FROM ai_model_settings
            """
        )
    ).mappings()
    now = datetime.now(UTC)
    for settings in settings_rows:
        if settings["active_synthesis_profile_id"]:
            continue
        profile = bind.execute(
            sa.text(
                """
                SELECT id, kind, provider, model, base_url, binding, api_key_env_var, is_enabled
                FROM ai_model_profiles
                WHERE id = :profile_id
                """
            ),
            {"profile_id": settings["default_llm_profile_id"]},
        ).mappings().first()
        if profile is None or profile["kind"] != "llm" or not bool(profile["is_enabled"]):
            continue

        provider = (profile["provider"] or "").strip().lower()
        env_var = (profile["api_key_env_var"] or "").strip()
        credential_version_id: str | None = None
        if provider != "ollama":
            if not env_var:
                continue
            secret = bind.execute(
                sa.text(
                    """
                    SELECT secret_name, encrypted_value, updated_by_user_id, updated_at
                    FROM ai_provider_secrets
                    WHERE secret_name = :secret_name
                    """
                ),
                {"secret_name": env_var},
            ).mappings().first()
            if secret is None or not secret["encrypted_value"]:
                continue
            credential_version_id = f"{env_var.lower().replace('_', '-')[:64]}:{uuid4().hex}"
            bind.execute(
                sa.text(
                    """
                    INSERT INTO ai_provider_secret_versions (
                        id,
                        secret_name,
                        provider,
                        encrypted_value,
                        created_by_user_id,
                        created_at
                    ) VALUES (
                        :id,
                        :secret_name,
                        :provider,
                        :encrypted_value,
                        :created_by_user_id,
                        :created_at
                    )
                    """
                ),
                {
                    "id": credential_version_id,
                    "secret_name": secret["secret_name"],
                    "provider": profile["provider"],
                    "encrypted_value": secret["encrypted_value"],
                    "created_by_user_id": secret["updated_by_user_id"],
                    "created_at": secret["updated_at"] or now,
                },
            )

        synthesis_profile_id = f"synth:{uuid4().hex}"
        bind.execute(
            sa.text(
                """
                INSERT INTO ai_synthesis_profiles (
                    id,
                    source_profile_id,
                    provider,
                    model,
                    base_url,
                    binding,
                    api_key_env_var,
                    credential_version_id,
                    revision_number,
                    supersedes_profile_id,
                    validation_status,
                    validation_message,
                    validated_at,
                    created_by_user_id,
                    created_at
                ) VALUES (
                    :id,
                    :source_profile_id,
                    :provider,
                    :model,
                    :base_url,
                    :binding,
                    :api_key_env_var,
                    :credential_version_id,
                    :revision_number,
                    :supersedes_profile_id,
                    :validation_status,
                    :validation_message,
                    :validated_at,
                    :created_by_user_id,
                    :created_at
                )
                """
            ),
            {
                "id": synthesis_profile_id,
                "source_profile_id": profile["id"],
                "provider": profile["provider"],
                "model": profile["model"],
                "base_url": profile["base_url"],
                "binding": profile["binding"],
                "api_key_env_var": profile["api_key_env_var"],
                "credential_version_id": credential_version_id,
                "revision_number": 1,
                "supersedes_profile_id": None,
                "validation_status": "backfilled",
                "validation_message": None,
                "validated_at": None,
                "created_by_user_id": settings["updated_by_user_id"],
                "created_at": now,
            },
        )
        bind.execute(
            sa.text(
                """
                UPDATE ai_model_settings
                SET active_synthesis_profile_id = :active_id
                WHERE id = :settings_id
                """
            ),
            {"active_id": synthesis_profile_id, "settings_id": settings["id"]},
        )


def downgrade() -> None:
    if _table_exists("ai_model_settings") and _column_exists("ai_model_settings", "active_synthesis_profile_id"):
        with op.batch_alter_table("ai_model_settings") as batch_op:
            batch_op.drop_column("active_synthesis_profile_id")
    if _table_exists("ai_synthesis_profiles"):
        op.drop_table("ai_synthesis_profiles")
    if _table_exists("ai_provider_secret_versions"):
        op.drop_table("ai_provider_secret_versions")
