"""Search Console fresh days: the state of a page day.

`fp.gsc_page_daily.data_state` is `final` for a day Google has finalised and `all` for a fresh day
that may still change (`fp.gsc_search_analytics` has had the column since 0015). Every row stored
so far is final, which is the default, so the code that writes a page day without naming a state
(the history of a tracked page) is unchanged. Grants are table level and already cover the new
column.

Revision ID: 0050
Revises: 0049
"""

from __future__ import annotations

from alembic import op

revision: str = "0050"
down_revision: str | None = "0049"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE fp.gsc_page_daily "
        "ADD COLUMN data_state text NOT NULL DEFAULT 'final' CHECK (data_state IN ('final', 'all'))"
    )


def downgrade() -> None:
    # Local development only: fresh rows go with the column, final rows stay.
    op.execute("DELETE FROM fp.gsc_page_daily WHERE data_state <> 'final'")
    op.execute("ALTER TABLE fp.gsc_page_daily DROP COLUMN data_state")
