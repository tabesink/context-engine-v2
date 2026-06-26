"""collapse lightrag domain lifecycle into domains table

Revision ID: 0013_lightrag_domain_collapse
Revises: 0012_operation_stage_message
Create Date: 2026-06-02 10:57:00
"""

from collections.abc import Sequence
import json

from alembic import op
import sqlalchemy as sa

revision: str = "0013_lightrag_domain_collapse"
down_revision: str | None = "0012_operation_stage_message"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DESTRUCTIVE_MIGRATION_GUARDRAIL = {
    "tables": ["lightrag_domain_lifecycle"],
    "classification": "duplicate lifecycle state table",
    "rationale": "lightrag_domains is the canonical admin-visible domain registry; jobs hold lifecycle history.",
    "preceding_compatibility_phase": "0011_phase2_lightrag_domains introduced and backfilled lightrag_domains before this removal.",
    "rollback": "Use downgrade() to recreate lightrag_domain_lifecycle and backfill state from lightrag_domains.",
}


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    return table_name in set(sa.inspect(bind).get_table_names())


def _index_exists(table_name: str, index_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if table_name not in set(inspector.get_table_names()):
        return False
    return any(index["name"] == index_name for index in inspector.get_indexes(table_name))


def _metadata_dict(metadata: object) -> dict:
    payload = metadata
    if isinstance(metadata, str):
        try:
            payload = json.loads(metadata)
        except json.JSONDecodeError:
            return {}
    return payload if isinstance(payload, dict) else {}


def _display_name(metadata: object, fallback: str) -> str:
    value = _metadata_dict(metadata).get("display_name")
    if value is None:
        return fallback
    text = str(value).strip()
    return text or fallback


def _backfill_lifecycle_only_rows() -> None:
    if not _table_exists("lightrag_domain_lifecycle") or not _table_exists("lightrag_domains"):
        return
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            """
            SELECT domain_id, state, error_message, metadata, created_at, updated_at
            FROM lightrag_domain_lifecycle
            """
        )
    ).fetchall()
    for domain_id, state, error_message, metadata, created_at, updated_at in rows:
        exists = bind.execute(
            sa.text("SELECT 1 FROM lightrag_domains WHERE id = :id"),
            {"id": domain_id},
        ).first()
        if exists:
            continue
        bind.execute(
            sa.text(
                """
                INSERT INTO lightrag_domains (
                    id, display_name, state, health_status, error_message, metadata, created_at, updated_at
                ) VALUES (
                    :id, :display_name, :state, NULL, :error_message, :metadata, :created_at, :updated_at
                )
                """
            ),
            {
                "id": domain_id,
                "display_name": _display_name(metadata, str(domain_id)),
                "state": state or "active",
                "error_message": error_message,
                "metadata": json.dumps(_metadata_dict(metadata)),
                "created_at": created_at,
                "updated_at": updated_at,
            },
        )


def upgrade() -> None:
    _backfill_lifecycle_only_rows()
    if not _table_exists("lightrag_domain_lifecycle"):
        return
    if _index_exists("lightrag_domain_lifecycle", "ix_lightrag_domain_lifecycle_created_at"):
        op.drop_index("ix_lightrag_domain_lifecycle_created_at", table_name="lightrag_domain_lifecycle")
    if _index_exists("lightrag_domain_lifecycle", "ix_lightrag_domain_lifecycle_state"):
        op.drop_index("ix_lightrag_domain_lifecycle_state", table_name="lightrag_domain_lifecycle")
    op.drop_table("lightrag_domain_lifecycle")


def downgrade() -> None:
    if _table_exists("lightrag_domain_lifecycle"):
        return
    op.create_table(
        "lightrag_domain_lifecycle",
        sa.Column("domain_id", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("state", sa.String(length=32), nullable=False, server_default="active"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
    )
    op.create_index("ix_lightrag_domain_lifecycle_state", "lightrag_domain_lifecycle", ["state"])
    op.create_index("ix_lightrag_domain_lifecycle_created_at", "lightrag_domain_lifecycle", ["created_at"])

    if not _table_exists("lightrag_domains"):
        return
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            """
            SELECT id, state, error_message, metadata, created_at, updated_at
            FROM lightrag_domains
            """
        )
    ).fetchall()
    for domain_id, state, error_message, metadata, created_at, updated_at in rows:
        bind.execute(
            sa.text(
                """
                INSERT INTO lightrag_domain_lifecycle (
                    domain_id, state, error_message, metadata, created_at, updated_at
                ) VALUES (
                    :domain_id, :state, :error_message, :metadata, :created_at, :updated_at
                )
                """
            ),
            {
                "domain_id": domain_id,
                "state": state,
                "error_message": error_message,
                "metadata": json.dumps(_metadata_dict(metadata)),
                "created_at": created_at,
                "updated_at": updated_at,
            },
        )
