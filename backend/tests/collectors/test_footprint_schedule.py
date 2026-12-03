"""The monthly slot and the tick of the site footprint (WP-78 task 8)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.footprint_runs import footprint_tick
from idraft.collectors.footprint_schedule import DAYS_IN_SLOT_MONTH, due, slot_day, slot_start
from tests.api.auth.support import Workspace, execute, fetch
from tests.collectors.footprint_support import ReadApi, open_project
from tests.collectors.rank_support import _entity
from tests.collectors.support import Project
from tests.conftest import PostgresServer

Sessions = async_sessionmaker[AsyncSession]
PROJECT = uuid.UUID("018f0000-0000-7000-8000-00000000abcd")
OTHER = uuid.UUID("018f0000-0000-7000-8000-000000001234")
ZONE = "Asia/Kolkata"


def test_a_slot_is_a_day_of_the_month_and_never_changes_between_months() -> None:
    assert 1 <= slot_day(PROJECT) <= DAYS_IN_SLOT_MONTH
    days = {slot_day(uuid.UUID(int=n << 8)) for n in range(200)}
    assert days == set(range(1, DAYS_IN_SLOT_MONTH + 1))
    clock = {
        (slot_start(PROJECT, 2026, month, ZONE).day, slot_start(PROJECT, 2026, month, ZONE).time())
        for month in range(1, 13)
    }
    assert len(clock) == 1
    assert slot_start(PROJECT, 2026, 2, ZONE).day <= 28


def test_a_project_is_due_from_its_slot_until_the_end_of_that_day_once_a_month() -> None:
    start = slot_start(PROJECT, 2026, 12, ZONE)
    before = start - timedelta(minutes=1)
    after = start + timedelta(hours=10)
    next_day = start + timedelta(days=1)

    def is_due(now: datetime, last: datetime | None = None) -> bool:
        return due(project_id=PROJECT, timezone=ZONE, last_monthly_at=last, now=now)

    assert not is_due(before)
    assert is_due(start)
    assert is_due(after)
    # A project that turned the feature on after its slot day waits for next month.
    assert not is_due(next_day)
    # Queued this month already: not again, even on the slot day.
    assert not is_due(after, last=start)
    # Last month's read does not count.
    assert is_due(after, last=start - timedelta(days=31))
    # The next month's slot comes round again.
    assert is_due(slot_start(PROJECT, 2027, 1, ZONE) + timedelta(minutes=5), last=start)


def test_the_slot_follows_the_project_zone_and_two_projects_differ() -> None:
    assert slot_start(PROJECT, 2026, 12, "UTC") != slot_start(PROJECT, 2026, 12, ZONE)
    assert slot_start(PROJECT, 2026, 12, ZONE).time() != slot_start(
        OTHER, 2026, 12, ZONE
    ).time() or (slot_day(PROJECT) != slot_day(OTHER))


def test_a_naive_time_is_refused() -> None:
    with pytest.raises(ValueError, match="aware"):
        due(project_id=PROJECT, timezone=ZONE, last_monthly_at=None, now=datetime(2026, 12, 3))


@pytest.fixture(autouse=True)
async def _clean(migrated: PostgresServer) -> None:
    await execute(migrated, "TRUNCATE ai.footprint_reads CASCADE")
    # The tick looks at every project: those of other tests must not be due here.
    await execute(migrated, "UPDATE core.projects SET settings = settings - 'site_footprint'")


async def _add_brand(
    pg: PostgresServer, workspace: Workspace, project: uuid.UUID, domain: str
) -> None:
    await execute(
        pg,
        "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain) VALUES ($1, $2, $3)",
        workspace.id,
        project,
        domain,
    )


def _slot_now(project: uuid.UUID) -> datetime:
    """A minute into the project's slot of the current month, in the project's zone (UTC)."""
    today = datetime.now(UTC)
    return slot_start(project, today.year, today.month, "UTC") + timedelta(minutes=1)


async def _reads(pg: PostgresServer) -> list[tuple[str, str, str]]:
    rows = await fetch(
        pg, "SELECT site_domain, trigger, state FROM ai.footprint_reads ORDER BY site_domain"
    )
    return [(r["site_domain"], r["trigger"], r["state"]) for r in rows]


async def test_the_tick_queues_the_own_site_and_every_added_brand_and_never_a_competitor(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    await _add_brand(migrated, workspace, project, "added.org")
    await execute(
        migrated,
        "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain, removed_at) "
        "VALUES ($1, $2, 'removed.org', now())",
        workspace.id,
        project,
    )
    api = ReadApi()
    now = _slot_now(project)

    report = await footprint_tick(worker_db, api, flag=True, now=now)

    assert report.queued == 2
    # rival.com is a tracked competitor of the project: it is a brand a person may read, never
    # one the schedule reads; removed.org is a removed brand.
    assert await _reads(migrated) == [
        ("added.org", "monthly", "done"),
        ("example.com", "monthly", "done"),
    ]
    sent = api.paid
    again = await footprint_tick(worker_db, api, flag=True, now=now + timedelta(minutes=1))
    assert (again.queued, api.paid) == (0, sent)


async def test_a_project_with_the_setting_off_is_not_read(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    _, project = await open_project(migrated)
    await execute(migrated, "UPDATE core.projects SET settings = '{}' WHERE id = $1", project)
    api = ReadApi()
    report = await footprint_tick(worker_db, api, flag=True, now=_slot_now(project))
    assert (report.queued, api.paid, api.free) == (0, 0, 0)
    assert await _reads(migrated) == []


async def test_outside_its_slot_nothing_is_queued(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    _, project = await open_project(migrated)
    api = ReadApi()
    report = await footprint_tick(
        worker_db, api, flag=True, now=_slot_now(project) - timedelta(hours=12)
    )
    assert (report.queued, api.paid) == (0, 0)


async def test_with_the_flag_off_nothing_is_queued_posted_or_asked_of_the_provider(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    _, project = await open_project(migrated)
    api = ReadApi()
    report = await footprint_tick(worker_db, api, flag=False, now=_slot_now(project))
    assert (report.queued, api.paid, api.free) == (0, 0, 0)
    assert await _reads(migrated) == []


async def test_the_competitor_alone_is_never_scheduled(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    await _entity(migrated, Project(workspace.id, project), "Another", "another.com", "competitor")
    api = ReadApi()
    await footprint_tick(worker_db, api, flag=True, now=_slot_now(project))
    assert {domain for domain, *_ in await _reads(migrated)} == {"example.com"}
