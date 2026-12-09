"""Initial Smart Library Hub schema with Postgres extensions and DB constraints.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

from app.core.database import Base
import app.models  # noqa: F401

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm;")
        op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist;")
        op.execute("CREATE EXTENSION IF NOT EXISTS citext;")

    Base.metadata.create_all(bind=bind)

    if dialect == "postgresql":
        # Exclusion constraint preventing double-booking of overlapping active seat slots
        op.execute(
            """
            ALTER TABLE seat_bookings
            ADD CONSTRAINT ex_seat_bookings_no_overlap
            EXCLUDE USING gist (
                seat_id WITH =,
                tstzrange(slot_start, slot_end, '[)') WITH &&
            )
            WHERE (status IN ('confirmed', 'checked_in'));
            """
        )
        # Trigram and full-text search indexes for typo-tolerant / voice search
        op.execute(
            """
            CREATE INDEX IF NOT EXISTS ix_books_title_trgm
            ON books USING gin (title gin_trgm_ops);
            """
        )
        op.execute(
            """
            CREATE INDEX IF NOT EXISTS ix_books_author_trgm
            ON books USING gin (author gin_trgm_ops);
            """
        )
        op.execute(
            """
            CREATE INDEX IF NOT EXISTS ix_books_fts
            ON books USING gin (
                to_tsvector('english', coalesce(title,'') || ' ' || coalesce(author,'') || ' ' || coalesce(subject,''))
            );
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
