"""add query log metadata

Revision ID: 0017_query_log_metadata
Revises: 0016_operation_durability
Create Date: 2026-06-21 08:35:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0017_query_log_metadata"
down_revision: str | None = "0016_operation_durability"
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
    if not _table_exists("query_logs") or _column_exists("query_logs", "metadata"):
        return
    with op.batch_alter_table("query_logs") as batch_op:
        batch_op.add_column(sa.Column("metadata", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    if not _table_exists("query_logs") or not _column_exists("query_logs", "metadata"):
        return
    with op.batch_alter_table("query_logs") as batch_op:
        batch_op.drop_column("metadata")
