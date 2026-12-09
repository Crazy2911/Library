"""Add DB-backed stored_files table for stateless cloud deployment persistence.

Revision ID: 0002_stored_files
Revises: 0001_initial_schema
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_stored_files"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("stored_files"):
        op.create_table(
            "stored_files",
            sa.Column("key", sa.String(length=255), primary_key=True),
            sa.Column("content_type", sa.String(length=120), nullable=False, server_default="application/octet-stream"),
            sa.Column("data", sa.LargeBinary(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )


def downgrade() -> None:
    op.drop_table("stored_files")
