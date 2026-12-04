"""Migration 0058: the four default AI answer schedules of a project become one that runs every
second day from the day of its next window, so the answers come on alternate days."""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, date, datetime
from typing import Any

import asyncpg
from alembic import command

from idraft.db.migrate import alembic_config
from tests.conftest import PostgresServer

_FOUR = (
    ("AI answers, Sunday", 0, datetime(2026, 12, 6, 19, 30, tzinfo=UTC)),
    ("AI answers, Monday", 1, datetime(2026, 12, 7, 19, 30, tzinfo=UTC)),
    ("AI answers, Wednesday", 3, datetime(2026, 12, 9, 19, 30, tzinfo=UTC)),
    ("AI answers, Friday", 5, datetime(2026, 12, 4, 19, 30, tzinfo=UTC)),
)


async def _project(db: asyncpg.Connection[Any], label: str) -> tuple[uuid.UUID, uuid.UUID]:
    workspace: uuid.UUID = await db.fetchval(
        "INSERT INTO auth.workspaces (name, slug) VALUES ($1::text, $1::text) RETURNING id", label
    )
    project: uuid.UUID = await db.fetchval(
        "INSERT INTO core.projects (workspace_id, name, slug, timezone) "
        "VALUES ($1, $2, $3, 'Asia/Kolkata') RETURNING id",
        workspace,
        label,
        label,
    )
    return workspace, project


async def _schedule(
    db: asyncpg.Connection[Any],
    workspace: uuid.UUID,
    project: uuid.UUID,
    name: str,
    weekday: int,
    next_run: datetime,
    *,
    active: bool = True,
    hours: int = 8,
) -> uuid.UUID:
    schedule_id: uuid.UUID = await db.fetchval(
        "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, cadence, weekday, "
        "timezone, window_start_local, window_hours, provider_mode, selector, is_active, "
        "next_run_at) VALUES ($1, $2, 'ai_prompt', $3, 'weekly', $4, 'Asia/Kolkata', '01:00', "
        "$5, 'standard_queue', '{\"all\": true}', $6, $7) RETURNING id",
        workspace,
        project,
        name,
        weekday,
        hours,
        active,
        next_run,
    )
    return schedule_id


def test_the_four_defaults_become_one_every_second_day_schedule(pg: PostgresServer) -> None:
    name = f"two_{uuid.uuid4().hex[:8]}"
    asyncio.run(pg.create_database(name))
    url = pg.url("migrator", name)
    config = alembic_config(url)
    command.upgrade(config, "0057")

    async def seed() -> dict[str, tuple[uuid.UUID, uuid.UUID]]:
        db = await asyncpg.connect(url)
        try:
            projects = {
                label: await _project(db, label)
                for label in ("default", "paused", "edited", "none", "other")
            }
            for label in ("default", "paused", "edited"):
                workspace, project = projects[label]
                for schedule_name, weekday, next_run in _FOUR:
                    await _schedule(
                        db,
                        workspace,
                        project,
                        schedule_name,
                        weekday,
                        next_run,
                        active=not (label == "paused" and weekday == 3),
                        hours=6 if label == "edited" and weekday == 5 else 8,
                    )
            # A schedule of another workload is never touched.
            workspace, project = projects["other"]
            await db.execute(
                "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, cadence, "
                "timezone, next_run_at) VALUES ($1, $2, 'seo_rank', 'Ranks', 'daily', 'UTC', "
                "'2026-12-05T00:00Z')",
                workspace,
                project,
            )
            return projects
        finally:
            await db.close()

    projects = asyncio.run(seed())
    command.upgrade(config, "0058")

    async def read() -> dict[str, list[tuple[Any, ...]]]:
        db = await asyncpg.connect(url)
        try:
            found: dict[str, list[tuple[Any, ...]]] = {}
            for label, (_, project) in projects.items():
                rows = await db.fetch(
                    "SELECT name, cadence, weekday, anchor_date, is_active, next_run_at, "
                    "deleted_at IS NOT NULL AS deleted FROM ops.schedules "
                    "WHERE project_id = $1 ORDER BY next_run_at, name",
                    project,
                )
                found[label] = [tuple(row) for row in rows]
            return found
        finally:
            await db.close()

    schedules = asyncio.run(read())

    for label, active in (("default", True), ("paused", False)):
        rows = schedules[label]
        # The Friday window (Saturday 01:00 in Kolkata is not it: Friday 5 December 01:00 is)
        # is the first, so it is the one that stays, anchored on that local day.
        kept = [row for row in rows if not row[6]]
        assert kept == [
            (
                "AI answers, every other day",
                "every_two_days",
                None,
                date(2026, 12, 5),
                active,
                datetime(2026, 12, 4, 19, 30, tzinfo=UTC),
                False,
            )
        ], label
        assert len([row for row in rows if row[6]]) == 3, label

    # A project whose schedules a person changed keeps all four, as they were.
    assert [(row[0], row[1], row[6]) for row in schedules["edited"]] == [
        ("AI answers, Friday", "weekly", False),
        ("AI answers, Sunday", "weekly", False),
        ("AI answers, Monday", "weekly", False),
        ("AI answers, Wednesday", "weekly", False),
    ]
    assert schedules["none"] == []
    assert [row[1] for row in schedules["other"]] == ["daily"]


def test_an_every_second_day_schedule_has_to_name_its_anchor_day(
    pg: PostgresServer,
) -> None:
    name = f"two_{uuid.uuid4().hex[:8]}"
    asyncio.run(pg.create_database(name))
    url = pg.url("migrator", name)
    config = alembic_config(url)
    command.upgrade(config, "0058")

    async def check() -> str:
        db = await asyncpg.connect(url)
        try:
            workspace, project = await _project(db, "constraint")
            try:
                await db.execute(
                    "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, "
                    "cadence, timezone, next_run_at) VALUES ($1, $2, 'ai_prompt', 'x', "
                    "'every_two_days', 'UTC', now())",
                    workspace,
                    project,
                )
            except asyncpg.CheckViolationError as error:
                return str(error.constraint_name)
            return "accepted"
        finally:
            await db.close()

    assert asyncio.run(check()) == "schedules_every_two_days_names_its_anchor"
