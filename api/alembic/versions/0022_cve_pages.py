"""cve_pages: what a CVE's page showed when its last row left the board (app/cve_pages.py)

Only adds a table: nothing existing is read or changed. Pages are stored from the next prune on.

Revision ID: 0022
Revises: 0021
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cve_pages",
        sa.Column("cve_id", sa.String(32), primary_key=True),
        sa.Column("vendor_slug", sa.String(64), nullable=True),
        sa.Column("detail", JSONB(), nullable=False),
        sa.Column("listed", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_event_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_cve_pages_vendor_slug", "cve_pages", ["vendor_slug"])
    op.create_index("ix_cve_pages_last_event_at", "cve_pages", ["last_event_at"])


def downgrade() -> None:
    op.drop_table("cve_pages")
