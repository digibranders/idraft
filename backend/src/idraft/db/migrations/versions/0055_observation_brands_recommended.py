"""Whether an answer recommends each brand it names (the top recommended brands card).

`ai.observation_brands.is_recommended` is the stage 9 verdict for a brand no tracked entity claims
(`ai.entity_mentions.is_recommended` already exists for the tracked ones). It is nullable: a row an
earlier extractor wrote has no verdict, and that is not a "no". `rederive-facts` fills it.

Revision ID: 0055
Revises: 0054
"""

from __future__ import annotations

from alembic import op

revision: str = "0055"
down_revision: str | None = "0054"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE ai.observation_brands ADD COLUMN is_recommended boolean")


def downgrade() -> None:
    # Local development only: what the column holds is lost.
    op.execute("ALTER TABLE ai.observation_brands DROP COLUMN is_recommended")
