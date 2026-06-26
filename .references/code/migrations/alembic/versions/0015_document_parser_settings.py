"""add document parser profiles and defaults

Revision ID: 0015_document_parser_settings
Revises: 0014_block_asset_metadata
Create Date: 2026-06-03 10:05:00
"""

from collections.abc import Sequence
import json

from alembic import op
import sqlalchemy as sa

revision: str = "0015_document_parser_settings"
down_revision: str | None = "0014_block_asset_metadata"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    return table_name in set(sa.inspect(bind).get_table_names())


def _seed_profile(
    *,
    profile_id: str,
    provider: str,
    display_name: str,
    base_url: str | None,
    api_key_env_var: str | None,
    is_enabled: bool,
    config: dict,
) -> None:
    bind = op.get_bind()
    exists = bind.execute(
        sa.text("SELECT 1 FROM document_parser_profiles WHERE id = :id"),
        {"id": profile_id},
    ).first()
    if exists:
        return
    bind.execute(
        sa.text(
            """
            INSERT INTO document_parser_profiles (
                id, provider, display_name, base_url, api_key_env_var, is_enabled, config, created_at, updated_at
            ) VALUES (
                :id, :provider, :display_name, :base_url, :api_key_env_var, :is_enabled, :config, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            )
            """
        ),
        {
            "id": profile_id,
            "provider": provider,
            "display_name": display_name,
            "base_url": base_url,
            "api_key_env_var": api_key_env_var,
            "is_enabled": is_enabled,
            "config": json.dumps(config),
        },
    )


def upgrade() -> None:
    if not _table_exists("document_parser_profiles"):
        op.create_table(
            "document_parser_profiles",
            sa.Column("id", sa.String(length=128), primary_key=True, nullable=False),
            sa.Column("provider", sa.String(length=32), nullable=False),
            sa.Column("display_name", sa.String(length=255), nullable=False),
            sa.Column("base_url", sa.String(length=1024), nullable=True),
            sa.Column("api_key_env_var", sa.String(length=128), nullable=True),
            sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("config", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            ),
        )
        op.create_index(
            "ix_document_parser_profiles_provider",
            "document_parser_profiles",
            ["provider"],
        )

    if not _table_exists("document_parser_settings"):
        op.create_table(
            "document_parser_settings",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "active_profile_id",
                sa.String(length=128),
                sa.ForeignKey("document_parser_profiles.id"),
                nullable=False,
            ),
            sa.Column("updated_by_user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=True),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            ),
        )

    _seed_profile(
        profile_id="docling-local",
        provider="docling",
        display_name="Docling Local",
        base_url=None,
        api_key_env_var=None,
        is_enabled=True,
        config={
            "generate_picture_images": True,
            "generate_page_images": True,
            "images_scale": 2.0,
        },
    )
    _seed_profile(
        profile_id="reducto-cloud",
        provider="reducto",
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
    )

    bind = op.get_bind()
    settings_exists = bind.execute(sa.text("SELECT 1 FROM document_parser_settings WHERE id = 1")).first()
    if not settings_exists:
        bind.execute(
            sa.text(
                """
                INSERT INTO document_parser_settings (id, active_profile_id, updated_by_user_id, updated_at)
                VALUES (1, :active_profile_id, NULL, CURRENT_TIMESTAMP)
                """
            ),
            {"active_profile_id": "docling-local"},
        )


def downgrade() -> None:
    if _table_exists("document_parser_settings"):
        op.drop_table("document_parser_settings")
    if _table_exists("document_parser_profiles"):
        op.drop_index("ix_document_parser_profiles_provider", table_name="document_parser_profiles")
        op.drop_table("document_parser_profiles")
