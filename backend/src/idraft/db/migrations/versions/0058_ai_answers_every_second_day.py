"""AI answers every second day from the day a project starts (owner decision, 2026-12-04).

A schedule can now have the cadence `every_two_days` with an `anchor_date`: a window on the anchor
day and on every second local day before and after it, whatever the weekday (started on a Monday:
Monday, Wednesday, Friday, Sunday, Tuesday). The four weekly schedules of 0054 (Sunday, Monday,
Wednesday, Friday) were 1, 2, 2 and 2 days apart, not alternate days.

A project whose live `ai_prompt` schedules are exactly the four defaults, as 0054 made them
(names, weekdays, window, queue, selector), gets one schedule in their place: the one whose next
window is first keeps its row, takes the cadence, is anchored on the local day of that window and
is named for it, so no window is lost or doubled; the other three are deleted (the rows stay, runs
name them). It is active only when all four were, so a pause a person set stays a pause. A project
whose schedules a person changed is left alone.

Revision ID: 0058
Revises: 0057
"""

from __future__ import annotations

from alembic import op

revision: str = "0058"
down_revision: str | None = "0057"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_SCHEMA = (
    "ALTER TABLE ops.schedules ADD COLUMN anchor_date date",
    "ALTER TABLE ops.schedules DROP CONSTRAINT schedules_cadence_check",
    "ALTER TABLE ops.schedules ADD CONSTRAINT schedules_cadence_check "
    "CHECK (cadence IN ('daily','every_two_days','weekly','monthly','cron'))",
    "ALTER TABLE ops.schedules ADD CONSTRAINT schedules_every_two_days_names_its_anchor "
    "CHECK ((cadence = 'every_two_days') = (anchor_date IS NOT NULL))",
)

# The projects whose live AI schedules are exactly the four defaults of 0054.
_DEFAULT_FOUR = """
CREATE TEMPORARY TABLE _default_four ON COMMIT DROP AS
SELECT workspace_id, project_id
FROM ops.schedules
WHERE workload = 'ai_prompt' AND deleted_at IS NULL
GROUP BY workspace_id, project_id
HAVING count(*) = 4
   AND count(*) FILTER (
        WHERE cadence = 'weekly'
          AND window_start_local = TIME '01:00'
          AND window_hours = 8
          AND provider_mode = 'standard_queue'
          AND selector = '{"all": true}'::jsonb
          AND (weekday, name) IN ((0, 'AI answers, Sunday'), (1, 'AI answers, Monday'),
                                  (3, 'AI answers, Wednesday'), (5, 'AI answers, Friday'))
      ) = 4
"""

# The keeper is the schedule whose next window is first.
_KEEPERS = """
CREATE TEMPORARY TABLE _keeper ON COMMIT DROP AS
SELECT DISTINCT ON (s.project_id) s.id, s.project_id,
       bool_and(s.is_active) OVER (PARTITION BY s.project_id) AS all_active
FROM ops.schedules s
JOIN _default_four d ON d.workspace_id = s.workspace_id AND d.project_id = s.project_id
WHERE s.workload = 'ai_prompt' AND s.deleted_at IS NULL
ORDER BY s.project_id, s.next_run_at, s.id
"""

_DELETE_OTHERS = """
UPDATE ops.schedules s
SET deleted_at = now(), is_active = false
FROM _default_four d
WHERE s.workspace_id = d.workspace_id AND s.project_id = d.project_id
  AND s.workload = 'ai_prompt' AND s.deleted_at IS NULL
  AND s.id NOT IN (SELECT id FROM _keeper)
"""

_CONVERT_KEEPER = """
UPDATE ops.schedules s
SET cadence = 'every_two_days',
    weekday = NULL,
    anchor_date = (s.next_run_at AT TIME ZONE s.timezone)::date,
    name = 'AI answers, every other day',
    is_active = k.all_active
FROM _keeper k
WHERE s.id = k.id
"""


def upgrade() -> None:
    for statement in _SCHEMA:
        op.execute(statement)
    for statement in (_DEFAULT_FOUR, _KEEPERS, _DELETE_OTHERS, _CONVERT_KEEPER):
        op.execute(statement)


def downgrade() -> None:
    # Local development only: the three deleted schedules are not brought back.
    op.execute(
        "UPDATE ops.schedules SET cadence = 'daily', anchor_date = NULL "
        "WHERE cadence = 'every_two_days'"
    )
    op.execute(
        "ALTER TABLE ops.schedules DROP CONSTRAINT schedules_every_two_days_names_its_anchor"
    )
    op.execute("ALTER TABLE ops.schedules DROP CONSTRAINT schedules_cadence_check")
    op.execute(
        "ALTER TABLE ops.schedules ADD CONSTRAINT schedules_cadence_check "
        "CHECK (cadence IN ('daily','weekly','monthly','cron'))"
    )
    op.execute("ALTER TABLE ops.schedules DROP COLUMN anchor_date")
