"""The Google AI Overview check (spec 2026-12-05, section 4.5): what it plans, what it asks the
provider, and that what it reads never becomes a rank. As `app_worker`."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest

from idraft.collectors.ai_overview_checks import AiOverviewWorkload, ingest
from idraft.collectors.ledger import LedgerTask, TaskRef
from idraft.collectors.registry import ScheduleWindow
from idraft.collectors.seo_rank import SeoRankWorkload, queue_new_keywords, subject_id
from idraft.collectors.seo_rank_ingest import ingest as rank_ingest
from idraft.domain.workloads import TaskWorkload
from idraft.providers.dataforseo.serp import SERP_ORGANIC, task_body
from tests.api.auth.support import execute, fetch, fetchrow
from tests.api.keywords.support import LOCATION
from tests.collectors.ai_support import enable_engine
from tests.collectors.rank_support import Ledger, World, answer, fetched_task, make_world, track
from tests.collectors.support import NOW, Project
from tests.collectors.test_ai_overview_ingest import TEXT, overview
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

WORKLOAD = AiOverviewWorkload()
WHEN = datetime(2026, 12, 7, 1, 0, tzinfo=UTC)


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> World:
    return await make_world(migrated)


def _window(project: Project, workload: TaskWorkload = TaskWorkload.AI_OVERVIEW) -> ScheduleWindow:
    return ScheduleWindow(
        schedule_id=None,
        workspace_id=project.workspace_id,
        project_id=project.id,
        workload=workload,
        provider_mode="standard_queue",
        selector={"all": True},
        window_start=WHEN,
        window_end=WHEN.replace(hour=9),
        window_hours=8,
    )


async def _plan(sessions: Ledger, project: Project) -> Any:
    async with sessions() as db:
        return await WORKLOAD.plan(db, _window(project))


async def test_it_plans_one_depth_10_task_per_active_keyword_and_device_when_the_engine_is_on(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    desktop = await track(migrated, world.project, "crm")
    mobile = await track(migrated, world.project, "crm", device="mobile")
    await track(migrated, world.project, "gone", deleted=True)
    archived = await track(migrated, world.project, "archived")
    await execute(
        migrated, "UPDATE seo.tracked_keywords SET is_active = false WHERE id = $1", archived
    )
    await enable_engine(migrated, world.project, "google_ai_overview")

    plan = await _plan(worker_db, world.project)

    assert sorted(task.subject_id for task in plan.tasks) == sorted(
        f"{keyword}:10" for keyword in (desktop, mobile)
    )
    assert {task.depth for task in plan.tasks} == {10}
    # A page and the AI Overview, at the standard queue's $0.0006 each: $0.0012 a check.
    assert plan.estimated_cost_usd == Decimal("0.0024")
    assert plan.config_snapshot["queue"] == "standard"


async def test_it_plans_nothing_when_the_engine_is_off(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await track(migrated, world.project, "crm")
    await enable_engine(migrated, world.project, "google_ai_overview", enabled=False)

    assert (await _plan(worker_db, world.project)).tasks == []


async def test_it_plans_nothing_for_a_project_that_never_turned_the_engine_on(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await track(migrated, world.project, "crm")

    assert (await _plan(worker_db, world.project)).tasks == []


async def _requests(
    sessions: Ledger, pg: PostgresServer, world: World, workload: TaskWorkload
) -> dict[str, Any]:
    project = world.project
    keyword = await track(pg, project, "crm")
    depth = 10 if workload is TaskWorkload.AI_OVERVIEW else 100
    task = LedgerTask(
        ref=TaskRef(id=1, created_at=NOW),
        run_id=uuid.uuid4(),
        workspace_id=project.workspace_id,
        project_id=project.id,
        workload=workload,
        subject_type="tracked_keyword",
        subject_id=subject_id(keyword, depth),
        engine_code=None,
        location_id=LOCATION,
        replicate_index=1,
        provider_code="dataforseo",
        provider_endpoint=SERP_ORGANIC,
        provider_task_id=None,
        status="pending",
        attempts=0,
        scheduled_for=NOW,
        priority="standard",
        window_end=NOW + timedelta(hours=1),
    )
    builder = WORKLOAD if workload is TaskWorkload.AI_OVERVIEW else SeoRankWorkload()
    async with sessions() as db:
        requests = await builder.build_requests(db, [task])
    return task_body(requests[task.ref], "tag")


async def test_the_overview_task_loads_it_at_depth_10_and_does_not_resolve_poisoned_results(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    body = await _requests(worker_db, migrated, world, TaskWorkload.AI_OVERVIEW)

    assert body["depth"] == 10
    assert body["load_async_ai_overview"] is True
    assert "resolve_poisoned_results" not in body


async def test_the_rank_task_does_not_load_the_overview(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    body = await _requests(worker_db, migrated, world, TaskWorkload.SEO_RANK)

    assert body["depth"] == 100
    assert "load_async_ai_overview" not in body
    assert body["resolve_poisoned_results"] is True


async def _seed_rank_state(pg: PostgresServer, keyword: uuid.UUID, world: World) -> dict[str, Any]:
    """A keyword last checked at rank 15 in a depth 100 check, as a monthly rank run leaves it."""
    seen = datetime(2026, 12, 1, 0, 30, tzinfo=UTC)
    await execute(
        pg,
        "INSERT INTO seo.tracked_keyword_state (tracked_keyword_id, workspace_id, project_id, "
        "last_observed_at, current_rank, current_absolute_rank, current_depth_requested, "
        "best_rank, worst_rank, first_ranked_at, last_ranked_rank, consecutive_beyond) "
        "VALUES ($1, $2, $3, $4, 15, 15, 100, 15, 15, $4, 15, 0)",
        keyword,
        world.project.workspace_id,
        world.project.id,
        seen,
    )
    row = await fetchrow(
        pg, "SELECT * FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1", keyword
    )
    return dict(row)


async def _count(pg: PostgresServer, table: str) -> int:
    row = await fetchrow(pg, f"SELECT count(*) AS n FROM {table}")
    n: int = row["n"]
    return n


async def test_an_overview_check_whose_top_10_lacks_the_site_writes_the_overview_and_no_rank(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await enable_engine(migrated, world.project, "google_ai_overview")
    keyword = await track(migrated, world.project, "best crm")
    before = await _seed_rank_state(migrated, keyword, world)
    store = MemoryStore()
    # Ten results and not one of them the project's domain; the overview is shown and cites it.
    urls = [f"https://elsewhere-{i}.example/page" for i in range(1, 11)]
    await fetched_task(
        worker_db,
        migrated,
        world,
        f"{keyword}:10",
        answer(urls, depth=10, extra=[overview(asynchronous=True)]),
        store,
        workload=TaskWorkload.AI_OVERVIEW,
    )

    report = await ingest(worker_db, store)

    assert report.ingested == 1
    # The overview facts are written, the same way the rank path wrote them.
    (observation,) = await fetch(migrated, "SELECT * FROM ai.observations")
    assert (observation["engine_code"], observation["answer_text"]) == (
        "google_ai_overview",
        TEXT,
    )
    assert await _count(migrated, "ai.observation_facts") == 1
    after = dict(
        await fetchrow(
            migrated,
            "SELECT * FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1",
            keyword,
        )
    )
    assert after["aio_state"] == "present_not_cited" or after["aio_state"] == "present_cited"
    assert after["has_ai_overview"] is True
    assert after["aio_observed_at"] is not None
    # Nothing a rank is read from: no rank row, no rank event, no current results, and the state's
    # rank columns are exactly what the last rank check left.
    assert await _count(migrated, "seo.domain_rank_observations") == 0
    assert await _count(migrated, "seo.rank_events") == 0
    assert await _count(migrated, "seo.serp_current_results") == 0
    aio_columns = {
        "aio_state",
        "has_ai_overview",
        "cited_in_ai_overview",
        "aio_citation_position",
        "aio_observed_at",
        "updated_at",
    }
    assert {k: v for k, v in after.items() if k not in aio_columns} == {
        k: v for k, v in before.items() if k not in aio_columns
    }
    (snapshot,) = await fetch(migrated, "SELECT extras FROM seo.serp_snapshots")
    assert snapshot["extras"] is not None
    # No drop confirmation follows: the keyword is not asked about again.
    assert await queue_new_keywords(worker_db, now=NOW) == 0


async def test_an_overview_task_does_not_hold_back_the_first_rank_check_of_a_new_keyword(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await enable_engine(migrated, world.project, "google_ai_overview")
    keyword = await track(migrated, world.project, "best crm")
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        f"{keyword}:10",
        answer(["https://elsewhere.example/a"], depth=10, extra=[overview(asynchronous=True)]),
        store,
        workload=TaskWorkload.AI_OVERVIEW,
    )
    await ingest(worker_db, store)

    queued = await queue_new_keywords(worker_db, now=NOW)

    assert queued == 1  # the new keyword still gets its first rank check


def _overview_item(cited: bool | None) -> list[dict[str, Any]]:
    """The AI Overview of an answer: none, one that cites other sites, or one that cites ours."""
    if cited is None:
        return []
    item = overview(asynchronous=True)
    if not cited:
        item["references"] = [{"url": "https://reviews.example.org/crm", "title": "CRM reviews"}]
    return [item]


async def _overview_answer(
    sessions: Ledger,
    pg: PostgresServer,
    world: World,
    keyword: uuid.UUID,
    cited: bool | None,
    store: MemoryStore,
    day: int,
) -> None:
    when = NOW + timedelta(days=day)
    urls = [f"https://elsewhere-{i}.example/page" for i in range(1, 11)]
    await fetched_task(
        sessions,
        pg,
        world,
        f"{keyword}:10",
        answer(urls, depth=10, when=when, extra=_overview_item(cited)),
        store,
        fetched_at=when,
        workload=TaskWorkload.AI_OVERVIEW,
    )
    await ingest(sessions, store)


async def _event_types(pg: PostgresServer, keyword: uuid.UUID) -> list[str]:
    rows = await fetch(
        pg,
        "SELECT event_type FROM seo.rank_events WHERE tracked_keyword_id = $1 "
        "ORDER BY occurred_at, id",
        keyword,
    )
    return [row["event_type"] for row in rows]


async def test_consecutive_overview_checks_write_the_four_overview_events_and_no_rank_event(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await enable_engine(migrated, world.project, "google_ai_overview")
    keyword = await track(migrated, world.project, "best crm")
    before = await _seed_rank_state(migrated, keyword, world)
    store = MemoryStore()

    # Absent, shown without us, shown citing us, back to not citing, gone.
    for day, cited in enumerate((None, False, True, False, None)):
        await _overview_answer(worker_db, migrated, world, keyword, cited, store, day)

    assert await _event_types(migrated, keyword) == [
        "aio_appeared",
        "aio_citation_gained",
        "aio_citation_lost",
        "aio_disappeared",
    ]
    # In the table and shape the panel reads: the keyword's primary own entity, and a snapshot.
    rows = await fetch(
        migrated,
        "SELECT entity_id, from_rank, to_rank, serp_snapshot_id FROM seo.rank_events "
        "WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert {row["entity_id"] for row in rows} == {world.own}
    assert {(row["from_rank"], row["to_rank"]) for row in rows} == {(None, None)}
    assert all(row["serp_snapshot_id"] for row in rows)
    after = dict(
        await fetchrow(
            migrated,
            "SELECT * FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1",
            keyword,
        )
    )
    rank_columns = {
        "has_ai_overview",
        "cited_in_ai_overview",
        "aio_state",
        "aio_citation_position",
        "aio_observed_at",
        "updated_at",
    }
    assert {k: v for k, v in after.items() if k not in rank_columns} == {
        k: v for k, v in before.items() if k not in rank_columns
    }
    # The check never moves what the Brands column and the competitors read, either.
    assert await _count(migrated, "seo.domain_rank_observations") == 0
    assert await _count(migrated, "seo.serp_current_results") == 0
    assert await _count(migrated, "seo.serp_features") == 0


async def test_a_rank_check_makes_no_overview_event_whatever_the_state_it_finds(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await enable_engine(migrated, world.project, "google_ai_overview")
    keyword = await track(migrated, world.project, "best crm")
    store = MemoryStore()
    await _overview_answer(worker_db, migrated, world, keyword, True, store, 0)
    await _overview_answer(worker_db, migrated, world, keyword, True, store, 1)
    assert await _event_types(migrated, keyword) == []
    later = NOW + timedelta(days=2)
    urls = [f"https://elsewhere-{i}.example/page" for i in range(1, 6)]

    # A monthly rank check does not load the overview: it finds a state that says "cited".
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(urls, when=later, depth=100),
        store,
        fetched_at=later,
    )
    await rank_ingest(worker_db, store)

    assert await _event_types(migrated, keyword) == []
    state = await fetchrow(
        migrated,
        "SELECT aio_state, current_rank FROM seo.tracked_keyword_state "
        "WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert (state["aio_state"], state["current_rank"]) == ("present_cited", None)
