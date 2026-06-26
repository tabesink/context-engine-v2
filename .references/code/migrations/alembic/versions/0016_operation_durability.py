"""add operation durability columns

Revision ID: 0016_operation_durability
Revises: 0015_document_parser_settings
Create Date: 2026-06-20 08:20:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0016_operation_durability"
down_revision: str | None = "0015_document_parser_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(table_name: str) -> bool:
    bind = op.get_bind()
    return table_name in set(sa.inspect(bind).get_table_names())


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return any(column["name"] == column_name for column in inspector.get_columns(table_name))


def _index_exists(table_name: str, index_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return any(index["name"] == index_name for index in inspector.get_indexes(table_name))


def _add_operation_durability_columns() -> None:
    if not _table_exists("jobs"):
        return
    with op.batch_alter_table("jobs") as batch_op:
        if not _column_exists("jobs", "attempts"):
            batch_op.add_column(
                sa.Column("attempts", sa.Integer(), nullable=False, server_default="0")
            )
        if not _column_exists("jobs", "max_attempts"):
            batch_op.add_column(
                sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="3")
            )
        if not _column_exists("jobs", "idempotency_key"):
            batch_op.add_column(sa.Column("idempotency_key", sa.String(length=128), nullable=True))
        if not _column_exists("jobs", "last_error_code"):
            batch_op.add_column(sa.Column("last_error_code", sa.String(length=64), nullable=True))
        if not _column_exists("jobs", "last_error_retryable"):
            batch_op.add_column(sa.Column("last_error_retryable", sa.Boolean(), nullable=True))
        if not _column_exists("jobs", "provider_request_id"):
            batch_op.add_column(sa.Column("provider_request_id", sa.String(length=128), nullable=True))

    if not _index_exists("jobs", "ix_jobs_idempotency_key"):
        op.create_index("ix_jobs_idempotency_key", "jobs", ["idempotency_key"])


def _backfill_operation_durability() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text(
            """
            UPDATE jobs
            SET attempts = COALESCE(attempts, 0),
                max_attempts = COALESCE(max_attempts, 3)
            """
        )
    )
    bind.execute(
        sa.text(
            """
            UPDATE jobs
            SET idempotency_key = kind || ':' || document_id
            WHERE idempotency_key IS NULL
              AND kind = 'document_ingest'
              AND document_id IS NOT NULL
            """
        )
    )


def upgrade() -> None:
    _add_operation_durability_columns()
    if _table_exists("jobs"):
        _backfill_operation_durability()


def downgrade() -> None:
    if not _table_exists("jobs"):
        return
    if _index_exists("jobs", "ix_jobs_idempotency_key"):
        op.drop_index("ix_jobs_idempotency_key", table_name="jobs")
    with op.batch_alter_table("jobs") as batch_op:
        if _column_exists("jobs", "provider_request_id"):
            batch_op.drop_column("provider_request_id")
        if _column_exists("jobs", "last_error_retryable"):
            batch_op.drop_column("last_error_retryable")
        if _column_exists("jobs", "last_error_code"):
            batch_op.drop_column("last_error_code")
        if _column_exists("jobs", "idempotency_key"):
            batch_op.drop_column("idempotency_key")
        if _column_exists("jobs", "max_attempts"):
            batch_op.drop_column("max_attempts")
        if _column_exists("jobs", "attempts"):
            batch_op.drop_column("attempts")
