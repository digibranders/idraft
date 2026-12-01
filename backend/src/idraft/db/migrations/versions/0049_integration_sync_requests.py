"""Sync now: when a person asked for a sync of a property, and when its last pass ended.

`fp.integrations.sync_requested_at` is set by the API when a person presses Sync now.
`last_attempt_at` is set by the worker when a pass over the property ends, whatever its outcome. A
request is open while `sync_requested_at` is later than `last_attempt_at` (or no pass has ended
yet). Both are null until the first press and the first pass. Nothing is backfilled.

Revision ID: 0049
Revises: 0048
"""

from __future__ import annotations

from alembic import op

from idraft.db.ddl import API_ROLE, WORKER_ROLE, column_grant

revision: str = "0049"
down_revision: str | None = "0048"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_TABLE = "fp.integrations"


def upgrade() -> None:
    op.execute(
        f"ALTER TABLE {_TABLE} "
        "ADD COLUMN sync_requested_at timestamptz, ADD COLUMN last_attempt_at timestamptz"
    )
    op.execute(
        column_grant(_TABLE, role=API_ROLE, privilege="UPDATE", columns=("sync_requested_at",))
    )
    op.execute(
        column_grant(_TABLE, role=WORKER_ROLE, privilege="UPDATE", columns=("last_attempt_at",))
    )


def downgrade() -> None:
    # Local development only: the columns and their grants go together.
    op.execute(f"ALTER TABLE {_TABLE} DROP COLUMN sync_requested_at, DROP COLUMN last_attempt_at")
