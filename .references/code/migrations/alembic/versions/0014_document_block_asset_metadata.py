"""add metadata columns to document blocks and assets

Revision ID: 0014_block_asset_metadata
Revises: 0013_lightrag_domain_collapse
Create Date: 2026-06-03 09:20:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0014_block_asset_metadata"
down_revision: str | None = "0013_lightrag_domain_collapse"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _column_exists(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if table_name not in set(inspector.get_table_names()):
        return False
    return any(column["name"] == column_name for column in inspector.get_columns(table_name))


def upgrade() -> None:
    if not _column_exists("document_blocks", "metadata"):
        op.add_column(
            "document_blocks",
            sa.Column("metadata", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        )
    if not _column_exists("document_assets", "metadata"):
        op.add_column(
            "document_assets",
            sa.Column("metadata", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        )


def downgrade() -> None:
    if _column_exists("document_assets", "metadata"):
        op.drop_column("document_assets", "metadata")
    if _column_exists("document_blocks", "metadata"):
        op.drop_column("document_blocks", "metadata")
