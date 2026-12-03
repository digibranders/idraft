"""Migration 0054: the two default AI answer schedules of a project become four, and the project
gets Google AI Overview on, so the answers come every other day on all four platforms."""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime, time
from typing import Any
from zoneinfo import ZoneInfo

import asyncpg
from alembic import command

from idraft.db.migrate import alembic_config
from tests.conftest import PostgresServer

_DEFAULTS = (("AI answers, Monday", 1), ("AI answers, Thursday", 4))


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
    *,
    active: bool = True,
    hours: int = 8,
) -> None:
    await db.execute(
        "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, cadence, weekday, "
        "timezone, window_start_local, window_hours, provider_mode, selector, is_active, "
        "next_run_at) VALUES ($1, $2, 'ai_prompt', $3, 'weekly', $4, 'Asia/Kolkata', '01:00', $5, "
        "'standard_queue', '{\"all\": true}', $6, '2026-12-07T01:00+05:30')",
        workspace,
        project,
        name,
        weekday,
        hours,
        active,
    )


async def _engine(
    db: asyncpg.Connection[Any], workspace: uuid.UUID, project: uuid.UUID, code: str
) -> None:
    await db.execute(
        "INSERT INTO ai.project_engines (project_id, engine_code, workspace_id, location_ids, "
        "provider_code, is_enabled) VALUES ($1, $2, $3, ARRAY[2356], 'dataforseo', true)",
        project,
        code,
        workspace,
    )


def test_default_pairs_become_four_runs_and_the_project_gets_all_four_platforms(
    pg: PostgresServer,
) -> None:
    name = f"alt_{uuid.uuid4().hex[:8]}"
    asyncio.run(pg.create_database(name))
    url = pg.url("migrator", name)
    config = alembic_config(url)
    command.upgrade(config, "0053")

    async def seed() -> dict[str, tuple[uuid.UUID, uuid.UUID]]:
        db = await asyncpg.connect(url)
        try:
            projects = {
                label: await _project(db, label)
                for label in ("default", "paused", "edited", "none", "off")
            }
            for label in ("default", "paused", "edited"):
                workspace, project = projects[label]
                for schedule_name, weekday in _DEFAULTS:
                    await _schedule(
                        db,
                        workspace,
                        project,
                        schedule_name,
                        weekday,
                        active=label != "paused",
                        hours=6 if label == "edited" and weekday == 4 else 8,
                    )
                for code in ("chatgpt_web", "gemini_web", "google_ai_mode"):
                    await _engine(db, workspace, projects[label][1], code)
            # A project with no engine on gets nothing; one whose AI Overview a person turned off
            # keeps it off.
            workspace, project = projects["off"]
            await _engine(db, workspace, project, "chatgpt_web")
            await db.execute(
                "INSERT INTO ai.project_engines (project_id, engine_code, workspace_id, "
                "location_ids, provider_code, is_enabled) "
                "VALUES ($1, 'google_ai_overview', $2, ARRAY[2356], 'dataforseo', false)",
                project,
                workspace,
            )
            return projects
        finally:
            await db.close()

    projects = asyncio.run(seed())
    command.upgrade(config, "0054")

    async def read() -> tuple[dict[str, list[tuple[Any, ...]]], dict[str, list[tuple[str, bool]]]]:
        db = await asyncpg.connect(url)
        try:
            schedules: dict[str, list[tuple[Any, ...]]] = {}
            engines: dict[str, list[tuple[str, bool]]] = {}
            for label, (_, project) in projects.items():
                rows = await db.fetch(
                    "SELECT weekday, name, is_active, window_start_local, window_hours, "
                    "next_run_at FROM ops.schedules WHERE project_id = $1 AND deleted_at IS NULL "
                    "ORDER BY weekday",
                    project,
                )
                schedules[label] = [tuple(row) for row in rows]
                found = await db.fetch(
                    "SELECT engine_code, is_enabled FROM ai.project_engines "
                    "WHERE project_id = $1 ORDER BY engine_code",
                    project,
                )
                engines[label] = [(row["engine_code"], row["is_enabled"]) for row in found]
            return schedules, engines
        finally:
            await db.close()

    schedules, engines = asyncio.run(read())

    def four(active: bool) -> list[tuple[Any, ...]]:
        return [
            (0, "AI answers, Sunday", active, time(1, 0), 8),
            (1, "AI answers, Monday", active, time(1, 0), 8),
            (3, "AI answers, Wednesday", active, time(1, 0), 8),
            (5, "AI answers, Friday", active, time(1, 0), 8),
        ]

    for label, active in (("default", True), ("paused", False)):
        assert [row[:5] for row in schedules[label]] == four(active), label
        # Every window opens at 01:00 Kolkata time on the schedule's own weekday
        for weekday, _, _, _, _, next_run in schedules[label]:
            local = next_run.astimezone(ZoneInfo("Asia/Kolkata"))
            assert (local.time(), local.isoweekday() % 7) == (time(1, 0), weekday), label
        # The Monday row keeps the window it had
        monday = next(row for row in schedules[label] if row[0] == 1)
        assert monday[5] == datetime(2026, 12, 6, 19, 30, tzinfo=UTC)
    # A project whose pair a person changed (here a shorter window) is left alone.
    assert [(row[0], row[1], row[4]) for row in schedules["edited"]] == [
        (1, "AI answers, Monday", 8),
        (4, "AI answers, Thursday", 6),
    ]
    assert schedules["none"] == []
    platforms = [
        ("chatgpt_web", True),
        ("gemini_web", True),
        ("google_ai_mode", True),
        ("google_ai_overview", True),
    ]
    assert engines["default"] == engines["paused"] == engines["edited"] == platforms
    assert engines["none"] == []
    assert engines["off"] == [("chatgpt_web", True), ("google_ai_overview", False)]

    # A second run changes nothing.
    command.downgrade(config, "0053")
    command.upgrade(config, "0054")
    again, engines_again = asyncio.run(read())
    assert (again, engines_again) == (schedules, engines)
