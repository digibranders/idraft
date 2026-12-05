"""The project's AI answer schedule (spec 2026-11-11 section 4.3; plan decision A4; owner decision
2026-12-04: every second day from the day a project starts)."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.ai.schedule import (
    AI_OVERVIEW_SCHEDULE,
    AI_SCHEDULE,
    AI_SCHEDULES_MAX,
    ensure_ai_overview_schedule,
    ensure_ai_schedule,
)
from idraft.db.engine import workspace_transaction
from idraft.domain.ai_engines import BASE_PLAN
from tests.api.auth.support import execute, fetch, make_workspace
from tests.api.workspaces.support import make_project
from tests.conftest import PostgresServer

# A Wednesday at noon UTC.
NOW = datetime(2026, 11, 11, 12, 0, tzinfo=UTC)

type Sessions = async_sessionmaker[AsyncSession]


def test_the_schedule_runs_as_often_as_the_base_plan_says() -> None:
    assert BASE_PLAN.run_every_days == 2
    assert AI_SCHEDULES_MAX == 1


async def test_a_project_gets_one_every_second_day_answer_schedule_from_its_start_day(
    sessions: Sessions, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await make_project(migrated, workspace.id)
    await execute(
        migrated, "UPDATE core.projects SET timezone = 'Europe/Berlin' WHERE id = $1", project
    )

    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=NOW)

    rows = await fetch(
        migrated,
        "SELECT name, workload, cadence, weekday, anchor_date, timezone, window_start_local, "
        "window_hours, provider_mode, selector, is_active, next_run_at FROM ops.schedules "
        "WHERE project_id = $1",
        project,
    )
    assert [tuple(row)[:11] for row in rows] == [
        (
            AI_SCHEDULE.name,
            "ai_prompt",
            "every_two_days",
            None,
            date(2026, 11, 11),
            "Europe/Berlin",
            AI_SCHEDULE.window_start_local,
            8,
            "standard_queue",
            '{"all": true}',
            True,
        )
    ]
    # 01:00 in Berlin in November is 00:00 UTC. NOW is Wednesday 11 November at 13:00 there, so
    # that day's window has passed and the next is Friday 13 November.
    assert [row["next_run_at"] for row in rows] == [datetime(2026, 11, 13, 0, 0, tzinfo=UTC)]


async def test_a_project_started_before_the_window_gets_that_days_window(
    sessions: Sessions, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await make_project(migrated, workspace.id)
    early = datetime(2026, 11, 11, 3, 0, tzinfo=UTC)  # 04:00 in Berlin... after 01:00 too
    await execute(
        migrated, "UPDATE core.projects SET timezone = 'Asia/Kolkata' WHERE id = $1", project
    )

    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=early)

    [row] = await fetch(
        migrated,
        "SELECT anchor_date, next_run_at FROM ops.schedules WHERE project_id = $1",
        project,
    )
    # 03:00 UTC is 08:30 in Kolkata: the 11th's 01:00 has passed, so the next window is the 13th.
    assert (row["anchor_date"], row["next_run_at"]) == (
        date(2026, 11, 11),
        datetime(2026, 11, 12, 19, 30, tzinfo=UTC),
    )


async def test_a_project_with_an_answer_schedule_gets_no_more(
    sessions: Sessions, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await make_project(migrated, workspace.id)

    for _ in range(2):
        async with workspace_transaction(sessions, workspace.id) as db:
            await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=NOW)
    # A person paused it: it is not made again.
    await execute(
        migrated, "UPDATE ops.schedules SET is_active = false WHERE project_id = $1", project
    )
    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=NOW)
    rows = await fetch(migrated, "SELECT id FROM ops.schedules WHERE project_id = $1", project)
    assert len(rows) == 1


async def test_a_project_whose_answer_schedule_was_deleted_gets_a_new_one_from_that_day(
    sessions: Sessions, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await make_project(migrated, workspace.id)
    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=NOW)
    await execute(
        migrated, "UPDATE ops.schedules SET deleted_at = now() WHERE project_id = $1", project
    )
    later = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)

    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=later)

    # The deleted row stays (runs name it); one live one is added, anchored on the new day.
    live = await fetch(
        migrated,
        "SELECT anchor_date FROM ops.schedules WHERE project_id = $1 AND deleted_at IS NULL",
        project,
    )
    every = await fetch(migrated, "SELECT id FROM ops.schedules WHERE project_id = $1", project)
    assert ([row["anchor_date"] for row in live], len(every)) == ([date(2026, 11, 20)], 2)


async def test_the_ai_overview_check_takes_the_day_grid_of_the_ai_answers(
    sessions: Sessions, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await make_project(migrated, workspace.id)
    await execute(
        migrated, "UPDATE core.projects SET timezone = 'Europe/Berlin' WHERE id = $1", project
    )
    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_schedule(db, workspace_id=workspace.id, project_id=project, now=NOW)
    later = NOW + timedelta(days=1)

    async with workspace_transaction(sessions, workspace.id) as db:
        await ensure_ai_overview_schedule(
            db, workspace_id=workspace.id, project_id=project, now=later
        )
        # A second call finds the live schedule and leaves it.
        await ensure_ai_overview_schedule(
            db, workspace_id=workspace.id, project_id=project, now=later
        )

    (row,) = await fetch(
        migrated,
        "SELECT name, cadence, anchor_date, window_start_local, window_hours, provider_mode, "
        "selector, next_run_at FROM ops.schedules WHERE project_id = $1 AND workload = "
        "'ai_overview'",
        project,
    )
    assert tuple(row)[:7] == (
        AI_OVERVIEW_SCHEDULE.name,
        "every_two_days",
        date(2026, 11, 11),  # the AI answers' anchor, not the day this was made
        time(1, 0),
        8,
        "standard_queue",
        '{"all": true}',
    )
    # 12 November is off the grid (the 11th, 13th, ...): the next 01:00 on it is the 13th.
    assert row["next_run_at"] == datetime(2026, 11, 13, 0, 0, tzinfo=UTC)
