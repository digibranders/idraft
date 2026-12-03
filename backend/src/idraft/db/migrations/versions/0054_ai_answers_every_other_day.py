"""AI answers every other day, on all four platforms (owner decision, 2026-12-03).

The AI answer schedules a project gets are now four weekly ones (Sunday, Monday, Wednesday and
Friday, 01:00 project time) in place of Monday and Thursday (`idraft.ai.schedule`). This moves the
projects that already have the two defaults:

- A project whose live `ai_prompt` schedules are exactly the two defaults, as made (names,
  weekdays, window, queue, selector), keeps its Monday row, has its Thursday row moved to Wednesday
  and gets a Friday and a Sunday row. The new rows are active only when both old ones were, so a
  pause a person set stays a pause. A project whose pair a person changed is left alone.
- A project with a prompt engine on and no Google AI Overview row gets it on. It is read from the
  rank checks, so it costs nothing of its own, and the Overview then shows all four platforms.
  A row that exists, on or off, is never touched.

Runs and schedules are never deleted: a moved row keeps its id, so the runs that name it still do.

Revision ID: 0054
Revises: 0053
"""

from __future__ import annotations

from datetime import UTC, datetime, time
from typing import Any

from alembic import op
from sqlalchemy import text

from idraft.domain.schedules import Cadence, ScheduleRule, next_occurrence

revision: str = "0054"
down_revision: str | None = "0053"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_OLD = (("AI answers, Monday", 1), ("AI answers, Thursday", 4))
_WINDOW_START = time(1, 0)
_WINDOW_HOURS = 8


def _is_default_pair(rows: list[Any]) -> bool:
    """Exactly the two schedules `ensure_ai_schedule` made, as it made them."""
    if len(rows) != len(_OLD):
        return False
    by_weekday = {row.weekday: row for row in rows}
    return all(
        (weekday in by_weekday)
        and by_weekday[weekday].name == name
        and by_weekday[weekday].cadence == "weekly"
        and by_weekday[weekday].window_start_local == _WINDOW_START
        and by_weekday[weekday].window_hours == _WINDOW_HOURS
        and by_weekday[weekday].provider_mode == "standard_queue"
        and by_weekday[weekday].selector == {"all": True}
        for name, weekday in _OLD
    )


def _next_run(timezone: str, weekday: int, now: datetime) -> datetime:
    rule = ScheduleRule(
        cadence=Cadence.WEEKLY,
        timezone=timezone,
        window_start_local=_WINDOW_START,
        weekday=weekday,
    )
    return next_occurrence(rule, now)


def _move_schedules(now: datetime) -> None:
    bind = op.get_bind()
    live = bind.execute(
        text(
            "SELECT id, workspace_id, project_id, name, cadence, weekday, timezone, "
            "window_start_local, window_hours, provider_mode, selector, priority, is_active "
            "FROM ops.schedules WHERE workload = 'ai_prompt' AND deleted_at IS NULL "
            "ORDER BY project_id, weekday"
        )
    ).all()
    by_project: dict[Any, list[Any]] = {}
    for row in live:
        by_project.setdefault(row.project_id, []).append(row)
    for rows in by_project.values():
        if not _is_default_pair(rows):
            continue
        monday = next(row for row in rows if row.weekday == 1)
        thursday = next(row for row in rows if row.weekday == 4)
        active = all(row.is_active for row in rows)
        bind.execute(
            text(
                "UPDATE ops.schedules SET weekday = 3, name = 'AI answers, Wednesday', "
                "next_run_at = :next_run WHERE id = :id AND workspace_id = :workspace"
            ),
            {
                "id": thursday.id,
                "workspace": thursday.workspace_id,
                "next_run": _next_run(thursday.timezone, 3, now),
            },
        )
        for weekday, name in ((5, "AI answers, Friday"), (0, "AI answers, Sunday")):
            bind.execute(
                text(
                    "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, "
                    "cadence, weekday, timezone, window_start_local, window_hours, priority, "
                    "provider_mode, selector, is_active, next_run_at) VALUES (:workspace, "
                    ":project, 'ai_prompt', :name, 'weekly', :weekday, :timezone, "
                    ":window_start, :window_hours, :priority, :provider_mode, "
                    "CAST(:selector AS jsonb), :active, :next_run)"
                ),
                {
                    "workspace": monday.workspace_id,
                    "project": monday.project_id,
                    "name": name,
                    "weekday": weekday,
                    "timezone": monday.timezone,
                    "window_start": monday.window_start_local,
                    "window_hours": monday.window_hours,
                    "priority": monday.priority,
                    "provider_mode": monday.provider_mode,
                    "selector": '{"all": true}',
                    "active": active,
                    "next_run": _next_run(monday.timezone, weekday, now),
                },
            )


def _turn_on_ai_overview() -> None:
    # The countries are those of the project's other engines; the engine reads rank checks, so
    # they only say where its rows are shown.
    op.execute(
        "INSERT INTO ai.project_engines (project_id, engine_code, workspace_id, location_ids, "
        "provider_code, is_enabled) "
        "SELECT DISTINCT ON (e.project_id) e.project_id, 'google_ai_overview', e.workspace_id, "
        "e.location_ids, 'dataforseo', true "
        "FROM ai.project_engines e WHERE e.is_enabled AND e.engine_code <> 'google_ai_overview' "
        "ORDER BY e.project_id, e.engine_code "
        "ON CONFLICT (project_id, engine_code) DO NOTHING"
    )


def upgrade() -> None:
    _move_schedules(datetime.now(UTC))
    _turn_on_ai_overview()


def downgrade() -> None:
    # Data only, and a person may have changed these rows since: nothing is put back.
    pass
