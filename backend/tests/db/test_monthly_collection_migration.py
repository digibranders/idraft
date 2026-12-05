"""Migration 0060: every live rank and metrics schedule goes monthly on the project's anchor day,
the crawl setting goes monthly, and a project with the AI Overview engine on gets its own check.
The downgrade puts the schedules back."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import asyncpg
from alembic import command

from idraft.db.migrate import alembic_config
from tests.conftest import PostgresServer

KOLKATA = ZoneInfo("Asia/Kolkata")


async def _project(
    db: asyncpg.Connection[Any], label: str, zone: str, settings: dict[str, Any] | None = None
) -> tuple[uuid.UUID, uuid.UUID]:
    workspace: uuid.UUID = await db.fetchval(
        "INSERT INTO auth.workspaces (name, slug) VALUES ($1::text, $1::text) RETURNING id", label
    )
    project: uuid.UUID = await db.fetchval(
        "INSERT INTO core.projects (workspace_id, name, slug, timezone, settings) "
        "VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id",
        workspace,
        label,
        label,
        zone,
        json.dumps(settings or {}),
    )
    return workspace, project


async def _keyword(
    db: asyncpg.Connection[Any], workspace: uuid.UUID, project: uuid.UUID, created: datetime
) -> uuid.UUID:
    keyword = await db.fetchval(
        "INSERT INTO seo.keywords (workspace_id, text, normalized_text, language_code) "
        "VALUES ($1, $2, $2, 'en') RETURNING id",
        workspace,
        f"kw-{uuid.uuid4().hex[:6]}",
    )
    tracked: uuid.UUID = await db.fetchval(
        "INSERT INTO seo.tracked_keywords (workspace_id, project_id, keyword_id, location_id, "
        "language_code, device, created_at) VALUES ($1, $2, $3, 2840, 'en', 'desktop', $4) "
        "RETURNING id",
        workspace,
        project,
        keyword,
        created,
    )
    return tracked


async def _schedule(
    db: asyncpg.Connection[Any],
    workspace: uuid.UUID,
    project: uuid.UUID,
    workload: str,
    name: str,
    cadence: str,
    zone: str,
    *,
    start: str,
    hours: int,
    month_day: int | None = None,
    anchor: date | None = None,
) -> None:
    await db.execute(
        "INSERT INTO ops.schedules (workspace_id, project_id, workload, name, cadence, timezone, "
        "window_start_local, window_hours, month_day, anchor_date, selector, next_run_at) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7::time, $8, $9, $10, '{\"all\": true}', now())",
        workspace,
        project,
        workload,
        name,
        cadence,
        zone,
        time.fromisoformat(start),
        hours,
        month_day,
        anchor,
    )


async def _ingested_rank_task(
    db: asyncpg.Connection[Any],
    workspace: uuid.UUID,
    project: uuid.UUID,
    tracked: uuid.UUID,
    at: datetime,
) -> None:
    run = await db.fetchval(
        "INSERT INTO ops.collection_runs (workspace_id, project_id, workload, window_start, "
        "window_end, trigger, status, config_snapshot) "
        "VALUES ($1, $2, 'seo_rank', $3::timestamptz, $3::timestamptz + interval '1 hour', "
        "'manual', 'completed', '{}') "
        "RETURNING id",
        workspace,
        project,
        at,
    )
    await db.execute(
        "INSERT INTO ops.collection_tasks (run_id, workspace_id, project_id, workload, "
        "subject_type, subject_id, idempotency_key, request_fingerprint, provider_code, "
        "provider_endpoint, scheduled_for, status, created_at) "
        "VALUES ($1, $2, $3, 'seo_rank', 'tracked_keyword', $4, '\\x01', '\\x02', 'dataforseo', "
        "'serp/google/organic', $5, 'ingested', date_trunc('month', $5::timestamptz))",
        run,
        workspace,
        project,
        f"{tracked}:100",
        at,
    )


def _next_anchor_midnight(day: int, zone: ZoneInfo) -> datetime:
    local = datetime.now(UTC).astimezone(zone)
    for months in (0, 1):
        month = local.month + months
        year = local.year + (month - 1) // 12
        month = (month - 1) % 12 + 1
        candidate = datetime(year, month, day, tzinfo=zone)
        if candidate.astimezone(UTC) > datetime.now(UTC):
            return candidate.astimezone(UTC)
    raise AssertionError("unreachable")


def test_the_migration_moves_schedules_to_the_anchor_day_and_back(pg: PostgresServer) -> None:
    name = f"monthly_{uuid.uuid4().hex[:8]}"
    asyncio.run(pg.create_database(name))
    url = pg.url("migrator", name)
    config = alembic_config(url)
    command.upgrade(config, "0059")
    seen = datetime(2026, 11, 24, 14, 53, tzinfo=UTC)  # 20:23 in Kolkata on the 24th

    async def seed() -> dict[str, tuple[uuid.UUID, uuid.UUID]]:
        db = await asyncpg.connect(url)
        try:
            await db.execute(
                "INSERT INTO core.locations (id, name, country_iso, location_type) "
                "VALUES (2840, 'United States', 'US', 'Country') ON CONFLICT (id) DO NOTHING"
            )
            found = {
                "eventus": await _project(
                    db, "eventus", "Asia/Kolkata", {"internal_links": {"schedule": "weekly"}}
                ),
                "late": await _project(db, "late", "UTC"),
                "site": await _project(db, "site", "UTC", {"internal_links": {"schedule": "off"}}),
            }
            workspace, project = found["eventus"]
            # An earlier keyword than the first rank check: the check decides, not the keyword.
            first = await _keyword(db, workspace, project, datetime(2026, 11, 20, tzinfo=UTC))
            await _ingested_rank_task(db, workspace, project, first, seen)
            await db.execute(
                "INSERT INTO seo.tracked_keyword_state (tracked_keyword_id, workspace_id, "
                "project_id, last_observed_at, aio_state) VALUES ($1, $2, $3, $4, 'absent')",
                first,
                workspace,
                project,
                seen,
            )
            await _schedule(
                db, workspace, project, "seo_rank", "Daily rank checks", "daily", "Asia/Kolkata",
                start="02:00", hours=6,
            )  # fmt: skip
            await _schedule(
                db, workspace, project, "keyword_metrics", "Keyword metrics", "monthly",
                "Asia/Kolkata", start="03:00", hours=2, month_day=20,
            )  # fmt: skip
            await _schedule(
                db, workspace, project, "ai_prompt", "AI answers, every other day",
                "every_two_days", "Asia/Kolkata", start="01:00", hours=8, anchor=date(2026, 12, 4),
            )  # fmt: skip
            await db.execute(
                "INSERT INTO ai.project_engines (project_id, engine_code, workspace_id, "
                "location_ids, provider_code, is_enabled, provider_params) "
                "VALUES ($1, 'google_ai_overview', $2, '{2840}', 'dataforseo', true, '{}')",
                project,
                workspace,
            )
            workspace, project = found["late"]
            await _keyword(db, workspace, project, datetime(2026, 10, 30, 9, tzinfo=UTC))
            await _schedule(
                db, workspace, project, "seo_rank", "Daily rank checks", "daily", "UTC",
                start="02:00", hours=6,
            )  # fmt: skip
            return found
        finally:
            await db.close()

    projects = asyncio.run(seed())
    command.upgrade(config, "0060")

    async def read() -> dict[str, Any]:
        db = await asyncpg.connect(url)
        try:
            out: dict[str, Any] = {}
            for label, (_, project) in projects.items():
                out[label] = {
                    "anchor": await db.fetchval(
                        "SELECT collection_anchor_day FROM core.projects WHERE id = $1", project
                    ),
                    "crawl": await db.fetchval(
                        "SELECT settings -> 'internal_links' ->> 'schedule' FROM core.projects "
                        "WHERE id = $1",
                        project,
                    ),
                    "schedules": {
                        r["workload"]: dict(r)
                        for r in await db.fetch(
                            "SELECT workload, name, cadence, month_day, anchor_date, "
                            "window_start_local, window_hours, next_run_at, timezone, deleted_at "
                            "FROM ops.schedules WHERE project_id = $1 AND deleted_at IS NULL",
                            project,
                        )
                    },
                }
            out["aio_time"] = await db.fetchval(
                "SELECT aio_observed_at FROM seo.tracked_keyword_state"
            )
            return out
        finally:
            await db.close()

    up = asyncio.run(read())

    eventus = up["eventus"]
    assert eventus["anchor"] == 24  # the first ingested rank check, in Kolkata time
    assert eventus["crawl"] == "monthly"
    rank = eventus["schedules"]["seo_rank"]
    assert (rank["name"], rank["cadence"], rank["month_day"]) == (
        "Monthly rank checks",
        "monthly",
        24,
    )
    assert (rank["window_start_local"].isoformat(), rank["window_hours"]) == ("00:00:00", 9)
    assert rank["next_run_at"] == _next_anchor_midnight(24, KOLKATA)
    metrics = eventus["schedules"]["keyword_metrics"]
    assert (metrics["name"], metrics["month_day"], metrics["window_hours"]) == (
        "Keyword metrics",
        24,
        9,
    )
    assert metrics["next_run_at"] == _next_anchor_midnight(24, KOLKATA)
    overview = eventus["schedules"]["ai_overview"]
    assert (overview["name"], overview["cadence"], overview["anchor_date"]) == (
        "Google AI Overview checks",
        "every_two_days",
        date(2026, 12, 4),
    )
    assert (overview["window_start_local"].isoformat(), overview["window_hours"]) == ("01:00:00", 8)
    first = overview["next_run_at"].astimezone(KOLKATA)
    assert overview["next_run_at"] > datetime.now(UTC)
    assert (first.hour, first.minute) == (1, 0)
    assert (first.date() - date(2026, 12, 4)).days % 2 == 0
    assert overview["next_run_at"] - datetime.now(UTC) <= timedelta(days=2, hours=2)
    assert up["aio_time"] == seen

    late = up["late"]
    assert late["anchor"] == 28  # the 30th, clamped
    assert late["crawl"] == "monthly"
    assert late["schedules"]["seo_rank"]["month_day"] == 28
    assert "ai_overview" not in late["schedules"]
    assert up["site"]["crawl"] == "off"

    command.downgrade(config, "0059")

    async def read_down() -> dict[str, Any]:
        db = await asyncpg.connect(url)
        try:
            _, project = projects["eventus"]
            rows = {
                r["workload"]: dict(r)
                for r in await db.fetch(
                    "SELECT workload, name, cadence, month_day, window_start_local, window_hours, "
                    "next_run_at, deleted_at FROM ops.schedules WHERE project_id = $1",
                    project,
                )
            }
            return {
                "rows": rows,
                "crawl": await db.fetchval(
                    "SELECT settings -> 'internal_links' ->> 'schedule' FROM core.projects "
                    "WHERE id = $1",
                    project,
                ),
                "column": await db.fetchval(
                    "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'core' "
                    "AND table_name = 'projects' AND column_name = 'collection_anchor_day'"
                ),
            }
        finally:
            await db.close()

    down = asyncio.run(read_down())
    rank = down["rows"]["seo_rank"]
    assert (rank["name"], rank["cadence"], rank["month_day"]) == (
        "Daily rank checks",
        "daily",
        None,
    )
    assert (rank["window_start_local"].isoformat(), rank["window_hours"]) == ("02:00:00", 6)
    assert rank["next_run_at"].astimezone(KOLKATA).time().isoformat() == "02:00:00"
    metrics = down["rows"]["keyword_metrics"]
    assert (
        metrics["month_day"],
        metrics["window_start_local"].isoformat(),
        metrics["window_hours"],
    ) == (
        20,
        "03:00:00",
        2,
    )
    assert down["rows"]["ai_overview"]["deleted_at"] is not None
    assert down["crawl"] is None
    assert down["column"] == 0
