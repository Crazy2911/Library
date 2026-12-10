"""Add fine_payments, department_messages, announcements, announcement_dismissals,
library_holidays tables plus users.avatar_key and books.language columns.

Revision ID: 0003_community_fines_holidays
Revises: 0002_stored_files
Create Date: 2026-12-10
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_community_fines_holidays"
down_revision = "0002_stored_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "avatar_key" not in user_cols:
        op.add_column("users", sa.Column("avatar_key", sa.String(length=255), nullable=True))

    book_cols = {c["name"] for c in inspector.get_columns("books")}
    if "language" not in book_cols:
        op.add_column(
            "books",
            sa.Column("language", sa.String(length=30), nullable=False, server_default="English"),
        )

    if not inspector.has_table("fine_payments"):
        op.create_table(
            "fine_payments",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("loan_id", sa.Integer(), sa.ForeignKey("loans.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("amount", sa.Integer(), nullable=False),
            sa.Column("utr_ref", sa.String(length=120), unique=True, nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
            sa.Column("note", sa.String(length=300), nullable=True),
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("verified_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        )

    if not inspector.has_table("department_messages"):
        op.create_table(
            "department_messages",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("department", sa.String(length=80), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("faculty_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("sender_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )

    if not inspector.has_table("announcements"):
        op.create_table(
            "announcements",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("title", sa.String(length=200), nullable=False),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column("category", sa.String(length=30), nullable=False, server_default="general"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )

    if not inspector.has_table("announcement_dismissals"):
        op.create_table(
            "announcement_dismissals",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("announcement_id", sa.Integer(), sa.ForeignKey("announcements.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("dismissed_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("announcement_id", "user_id", name="uq_announcement_dismissal_user"),
        )

    if not inspector.has_table("library_holidays"):
        op.create_table(
            "library_holidays",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("holiday_date", sa.Date(), unique=True, nullable=False),
            sa.Column("title", sa.String(length=160), nullable=False),
            sa.Column("holiday_type", sa.String(length=30), nullable=False, server_default="holiday"),
            sa.Column("custom_hours", sa.String(length=80), nullable=True),
            sa.Column("note", sa.String(length=300), nullable=True),
            sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )


def downgrade() -> None:
    op.drop_table("library_holidays")
    op.drop_table("announcement_dismissals")
    op.drop_table("announcements")
    op.drop_table("department_messages")
    op.drop_table("fine_payments")
    op.drop_column("books", "language")
    op.drop_column("users", "avatar_key")
