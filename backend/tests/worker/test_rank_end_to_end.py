"""Rank collection end to end (plan Task 6): a new keyword or a due schedule becomes SERP tasks
sent to DataForSEO, found ready, fetched, kept in object storage and read into a snapshot, the
keyword's state and its current results, each task sent, fetched and paid for once.

DataForSEO is played by an httpx transport that answers as the documented API does; the raw
payloads go to a real S3 server. Recovery from a wiped Redis, a stopped worker and a lost
answer is proven for any workload in `test_end_to_end.py`; here the lost answer and a provider
that lists a task as ready again are run with the real workload and ingest. Intervals are
shortened so a test takes seconds.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from functools import partial
from typing import Any

import httpx
import pytest
from redis.asyncio import Redis

from idraft.collectors.registry import Registry
from idraft.collectors.seo_rank import SeoRankWorkload
from idraft.config.settings import Settings
from idraft.domain import retries
from idraft.domain.retries import ProviderErrorKind as K
from idraft.providers.dataforseo.client import ALL_CALLS, FAMILY_LIMITS, DataForSeoClient
from idraft.providers.dataforseo.provider import DataForSeo
from idraft.providers.dataforseo.serp import BING_ENDPOINT, LIVE_PATH
from idraft.worker import assembly
from idraft.worker.app import WorkerContext, run_worker
from idraft.worker.limiter import RedisCallGate
from idraft.worker.ticks import Tick
from tests.api.auth.support import fetch, fetchrow
from tests.collectors.rank_support import OWN_HOST, World, make_world, track
from tests.collectors.support import empty_ledger, make_schedule
from tests.conftest import ObjectServer, PostgresServer
from tests.providers.dataforseo.support import (
    LOGIN,
    ORIGIN,
    PASSWORD,
    envelope,
    task_answer,
)
from tests.storage.support import object_keys
from tests.worker.conftest import eventually
from tests.worker.test_dataforseo_end_to_end import (
    BASE,
    INSTALLATION,
    FakeDataForSeo,
    bucket,
    quick,
    settings,
)

__all__ = ["bucket", "quick", "settings"]


@pytest.fixture(autouse=True)
def quick_ingest(quick: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(assembly, "INGEST_EVERY", timedelta(seconds=1))
    monkeypatch.setattr(assembly, "INGEST_LOCK", timedelta(milliseconds=900))


class FakeSerp(FakeDataForSeo):
    """DataForSEO's organic SERP: the posted task is echoed in the answer, and the answer lists
    ten results with the project's site at rank three. `relist` keeps listing a task as ready
    after its result was fetched, as a provider sometimes does."""

    def __init__(self, base: str = BASE, search_engine: str = "google") -> None:
        super().__init__(base, search_engine)
        self.relist = False
        self.gets: list[str] = []
        # The bodies of the live calls made.
        self.live: list[dict[str, Any]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == LIVE_PATH:
            return self._live(request)
        if self.relist and request.url.path == f"{self.base}/tasks_ready":
            ready = [
                {"id": task_id, "tag": posted.task["tag"], "se": self.search_engine}
                for task_id, posted in self.tasks.items()
            ]
            return httpx.Response(200, json=envelope([task_answer(result=ready)]))
        return super().__call__(request)

    def _get(self, task_id: str) -> httpx.Response:
        self.gets.append(task_id)
        posted = self.tasks[task_id]
        posted.fetched = True
        return self._answer(task_id, posted.task, cost=0.0006)

    def _live(self, request: httpx.Request) -> httpx.Response:
        """A live call: the search is posted and answered in one, and nothing is left to
        fetch."""
        (task,) = json.loads(request.content)
        self.live.append(task)
        return self._answer(str(uuid.uuid4()), task, cost=0.01)

    def _answer(self, task_id: str, task: dict[str, Any], *, cost: float) -> httpx.Response:
        items = [
            {
                "type": "organic",
                "rank_group": rank,
                "rank_absolute": rank,
                "position": "left",
                "title": f"Result {rank}",
                "description": "A snippet.",
                "url": f"https://www.{OWN_HOST}/page"
                if rank == 3
                else f"https://elsewhere-{rank}.example/",
            }
            for rank in range(1, 11)
        ]
        result = [
            {
                "keyword": task["keyword"],
                "type": "organic",
                "se_domain": f"{self.search_engine}.com",
                "datetime": datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S +00:00"),
                "item_types": ["organic"],
                "se_results_count": 1000,
                "items": items,
            }
        ]
        answer = task_answer(task_id=task_id, result=result, data=task, cost=cost)
        return httpx.Response(200, json=envelope([answer]))

    def depths(self) -> list[int]:
        return sorted(posted.task["depth"] for posted in self.tasks.values())


class FakeBingSerp(FakeSerp):
    """Bing's standard queue, which answers 40102 "No Search Results." to the first
    `no_results_first` fetches overall (a retry is a new provider task, so the count is across
    tasks) and lists the site at rank three after that."""

    def __init__(self, *, no_results_first: int) -> None:
        super().__init__(BING_ENDPOINT.base, "bing")
        self.no_results_left = no_results_first

    def _get(self, task_id: str) -> httpx.Response:
        if self.no_results_left <= 0:
            return super()._get(task_id)
        self.no_results_left -= 1
        self.gets.append(task_id)
        posted = self.tasks[task_id]
        posted.fetched = True
        answer = task_answer(
            status_code=40102, message="No Search Results.", task_id=task_id, data=posted.task
        )
        return httpx.Response(200, json=envelope([answer]))


def _parts(
    context: WorkerContext, *, http: httpx.AsyncClient, bing_enabled: bool = False
) -> Sequence[Tick]:
    """The production parts, with the adapter's HTTP going to the fake."""
    registry = Registry()
    registry.add_workload(SeoRankWorkload(bing_enabled=bing_enabled))
    gate = RedisCallGate(context.redis, "dataforseo", all_calls=ALL_CALLS, families=FAMILY_LIMITS)
    client = DataForSeoClient(http, gate, login=LOGIN, password=PASSWORD, origin=ORIGIN)
    registry.add_provider(DataForSeo(client, installation=INSTALLATION))
    return assembly.assemble(context, registry)


async def _run_until(settings: Settings, api: FakeSerp, *, done: Any) -> None:
    stop = asyncio.Event()
    async with httpx.AsyncClient(transport=httpx.MockTransport(api)) as http:
        worker = asyncio.create_task(
            run_worker(
                settings, partial(_parts, http=http, bing_enabled=settings.bing_enabled), stop
            )
        )
        try:
            await eventually(done, within=60)
            # A few more passes of everything: nothing is sent, fetched or ingested again.
            await asyncio.sleep(3)
        finally:
            stop.set()
            assert await asyncio.wait_for(worker, timeout=30) is True


async def _states(pg: PostgresServer, world: World) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        "SELECT current_rank, current_depth_requested, last_snapshot_id "
        "FROM seo.tracked_keyword_state WHERE project_id = $1 ORDER BY tracked_keyword_id",
        world.project.id,
    )
    return [dict(row) for row in rows]


async def test_a_new_keyword_is_checked_without_anyone_asking(
    settings: Settings,
    redis: Redis,
    migrated: PostgresServer,
    object_server: ObjectServer,
    bucket: str,
) -> None:
    await empty_ledger(migrated)
    world = await make_world(migrated)
    keyword = await track(migrated, world.project, "Best CRM")
    api = FakeSerp()

    async def ingested() -> bool:
        return len(await _states(migrated, world)) == 1

    await _run_until(settings, api, done=ingested)

    # Sent once, as entered, to the top 100 (every profile reads that deep), and fetched and paid
    # for once.
    assert len(api.sent) == len(set(api.sent)) == 1
    (posted,) = api.tasks.values()
    assert posted.task["keyword"] == "Best CRM"
    assert posted.task["depth"] == 100
    assert posted.task["priority"] == 1
    assert len(api.gets) == 1
    (state,) = await _states(migrated, world)
    assert state["current_rank"] == 3
    assert state["current_depth_requested"] == posted.task["depth"]
    (run,) = await fetch(
        migrated,
        "SELECT trigger, created_by_type, status, tasks_succeeded FROM ops.collection_runs "
        "WHERE project_id = $1",
        world.project.id,
    )
    assert (run["trigger"], run["created_by_type"], run["status"]) == (
        "manual",
        "system",
        "completed",
    )
    snapshots = await fetch(
        migrated,
        "SELECT collection_task_id, cost_usd FROM seo.serp_snapshots WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert len(snapshots) == 1
    assert snapshots[0]["cost_usd"] == Decimal("0.000600")
    current = await fetch(
        migrated,
        "SELECT organic_rank FROM seo.serp_current_results WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert len(current) == 10
    payloads = await fetch(migrated, "SELECT object_key FROM ops.raw_payloads")
    assert await object_keys(object_server, bucket) == [row["object_key"] for row in payloads]
    assert len(payloads) == 1


async def test_a_due_daily_schedule_checks_each_keyword_once_even_when_the_provider_relists_them(
    settings: Settings, redis: Redis, migrated: PostgresServer
) -> None:
    await empty_ledger(migrated)
    world = await make_world(migrated)
    for text in ("crm one", "crm two", "crm three"):
        await track(migrated, world.project, text)
    now = datetime.now(UTC)
    # A keyword is planned once a project-local day (UTC here), so the window must open on today's
    # date: two hours ago would be yesterday's date for the first two hours after midnight, and the
    # check of the new keywords made now would then be a second, legitimate check of that day.
    began = max(now - timedelta(hours=2), datetime.combine(now.date(), time(), tzinfo=UTC))
    began = began.replace(second=0, microsecond=0)
    await make_schedule(
        migrated,
        world.project,
        next_run_at=began,
        window_start_local=began.strftime("%H:%M"),
        window_hours=1,
        selector={"all": True},
    )
    api = FakeSerp()
    api.relist = True

    async def all_ingested() -> bool:
        return len(await _states(migrated, world)) == 3

    await _run_until(settings, api, done=all_ingested)

    assert len(api.sent) == len(set(api.sent)) == 3
    assert sorted(api.gets) == sorted(api.tasks)
    snapshots = await fetch(
        migrated,
        "SELECT count(*) AS n, count(DISTINCT collection_task_id) AS tasks FROM seo.serp_snapshots "
        "WHERE project_id = $1",
        world.project.id,
    )
    assert (snapshots[0]["n"], snapshots[0]["tasks"]) == (3, 3)
    costs = await fetch(migrated, "SELECT cost_usd FROM ops.provider_cost_events")
    assert [row["cost_usd"] for row in costs] == [Decimal("0.000600")] * 3


async def test_a_submission_whose_answer_was_lost_is_found_and_ingested_once(
    settings: Settings, redis: Redis, migrated: PostgresServer
) -> None:
    await empty_ledger(migrated)
    world = await make_world(migrated)
    for text in ("crm one", "crm two"):
        await track(migrated, world.project, text)
    api = FakeSerp()
    api.lose_next_answer = True

    async def all_ingested() -> bool:
        return len(await _states(migrated, world)) == 2

    await _run_until(settings, api, done=all_ingested)

    assert len(api.sent) == len(set(api.sent)) == 2
    snapshots = await fetch(
        migrated,
        "SELECT count(*) AS n FROM seo.serp_snapshots WHERE project_id = $1",
        world.project.id,
    )
    assert snapshots[0]["n"] == 2
    assert api.depths() == [100, 100]


async def test_check_now_goes_through_the_standard_queue_and_ingests_the_answer_once(
    settings: Settings,
    redis: Redis,
    migrated: PostgresServer,
    object_server: ObjectServer,
    bucket: str,
) -> None:
    await empty_ledger(migrated)
    world = await make_world(migrated)
    keyword = await track(migrated, world.project, "Best CRM")
    # What `POST .../seo/check-now` records: the worker plans it and sends it like a schedule does.
    selector = {"tracked_keyword_ids": [str(keyword)], "depth": 100}
    await fetch(
        migrated,
        "INSERT INTO ops.collection_runs (workspace_id, project_id, workload, window_start, "
        "window_end, trigger, status, created_by_type, created_by_id, config_snapshot) VALUES "
        "($1, $2, 'seo_rank', now(), now() + interval '1 hour', 'manual', 'planned', 'user', "
        "'00000000-0000-0000-0000-000000000001', $3::jsonb) RETURNING id",
        world.project.workspace_id,
        world.project.id,
        json.dumps({"selector": selector}),
    )
    api = FakeSerp()

    async def ingested() -> bool:
        return len(await _states(migrated, world)) == 1

    await _run_until(settings, api, done=ingested)

    # One task posted and fetched, no live call.
    assert api.live == []
    assert len(api.sent) == 1
    assert api.depths() == [100]
    tasks = await fetch(
        migrated,
        "SELECT provider_endpoint, status FROM ops.collection_tasks WHERE project_id = $1",
        world.project.id,
    )
    assert [(t["provider_endpoint"], t["status"]) for t in tasks] == [
        ("serp/google/organic", "ingested")
    ]
    (run,) = await fetch(
        migrated,
        "SELECT status, tasks_succeeded, tasks_total FROM ops.collection_runs "
        "WHERE project_id = $1 AND created_by_type = 'user'",
        world.project.id,
    )
    assert (run["status"], run["tasks_succeeded"], run["tasks_total"]) == ("completed", 1, 1)
    (state,) = await _states(migrated, world)
    assert state["current_rank"] == 3
    payloads = await fetch(migrated, "SELECT object_key FROM ops.raw_payloads")
    assert await object_keys(object_server, bucket) == [row["object_key"] for row in payloads]
    assert len(payloads) == 1


async def test_a_live_diagnostic_check_is_kept_as_a_snapshot_and_moves_no_rank_state(
    settings: Settings,
    redis: Redis,
    migrated: PostgresServer,
    object_server: ObjectServer,
    bucket: str,
) -> None:
    await empty_ledger(migrated)
    world = await make_world(migrated)
    keyword = await track(migrated, world.project, "Best CRM")
    # A run that asks the live endpoint (a diagnostic; `POST .../seo/check-now` does not any more).
    selector = {"tracked_keyword_ids": [str(keyword)], "live": True, "depth": 100}
    await fetch(
        migrated,
        "INSERT INTO ops.collection_runs (workspace_id, project_id, workload, window_start, "
        "window_end, trigger, status, created_by_type, created_by_id, config_snapshot) VALUES "
        "($1, $2, 'seo_rank', now(), now() + interval '1 hour', 'manual', 'planned', 'user', "
        "'00000000-0000-0000-0000-000000000001', $3::jsonb) RETURNING id",
        world.project.workspace_id,
        world.project.id,
        json.dumps({"selector": selector}),
    )
    api = FakeSerp()

    async def ingested() -> bool:
        return len(await fetch(migrated, "SELECT 1 FROM seo.serp_snapshots")) == 1

    await _run_until(settings, api, done=ingested)

    # One live call, with the search and nothing only `task_post` takes, and nothing to fetch.
    assert (api.posts, api.gets) == ([], [])
    (called,) = api.live
    assert called["keyword"] == "Best CRM"
    assert called["depth"] == 100
    assert not {"tag", "priority"} & called.keys()
    tasks = await fetch(
        migrated,
        "SELECT provider_endpoint, ready_source, status, cost_usd FROM ops.collection_tasks "
        "WHERE project_id = $1 ORDER BY provider_endpoint",
        world.project.id,
    )
    assert [(t["provider_endpoint"], t["ready_source"], t["status"]) for t in tasks] == [
        ("serp/google/organic/live", "live", "ingested")
    ]
    assert tasks[0]["cost_usd"] == Decimal("0.010000")
    (run,) = await fetch(
        migrated,
        "SELECT status, tasks_succeeded, tasks_total FROM ops.collection_runs "
        "WHERE project_id = $1 AND created_by_type = 'user'",
        world.project.id,
    )
    assert (run["status"], run["tasks_succeeded"], run["tasks_total"]) == ("completed", 1, 1)
    snapshot = await fetch(
        migrated,
        "SELECT s.depth_requested, s.cost_usd FROM seo.serp_snapshots s "
        "JOIN ops.collection_tasks t ON t.id = s.collection_task_id "
        "WHERE t.provider_endpoint = 'serp/google/organic/live'",
    )
    assert [(row["depth_requested"], row["cost_usd"]) for row in snapshot] == [
        (100, Decimal("0.010000"))
    ]
    # The answer is a reading for comparison: no state, no observations, no current results.
    assert await _states(migrated, world) == []
    assert await fetch(migrated, "SELECT 1 FROM seo.domain_rank_observations") == []
    assert await fetch(migrated, "SELECT 1 FROM seo.serp_current_results") == []


async def test_a_bing_keyword_is_checked_again_after_no_search_results_and_paid_per_try(
    settings: Settings,
    redis: Redis,
    migrated: PostgresServer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await empty_ledger(migrated)
    monkeypatch.setitem(
        retries._BACKOFF,
        K.NO_SEARCH_RESULTS,
        replace(
            retries._BACKOFF[K.NO_SEARCH_RESULTS],
            first=timedelta(seconds=1),
            cap=timedelta(seconds=1),
        ),
    )
    world = await make_world(migrated)
    keyword = await track(migrated, world.project, engine="bing")
    api = FakeBingSerp(no_results_first=1)

    async def ranked() -> bool:
        rows = await fetch(
            migrated,
            "SELECT current_rank FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1",
            keyword,
        )
        return [row["current_rank"] for row in rows] == [3]

    await _run_until(settings.model_copy(update={"bing_enabled": True}), api, done=ranked)

    state = await fetchrow(
        migrated,
        "SELECT current_rank FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert state["current_rank"] == 3
    # The first try failed with 40102 and a second provider task was posted: two tries, two
    # fetches, both paid for.
    task = await fetchrow(
        migrated,
        "SELECT attempts, status FROM ops.collection_tasks WHERE subject_id LIKE $1",
        f"{keyword}:%",
    )
    assert (task["attempts"], task["status"]) == (2, "ingested")
    assert len(api.tasks) == len(api.gets) == 2
    events = await fetch(
        migrated,
        "SELECT cost_usd FROM ops.provider_cost_events WHERE endpoint = 'serp/bing/organic'",
    )
    assert len(events) == 2
    # Bing's body holds nothing that is Google's.
    assert api.tasks
    for posted in api.tasks.values():
        assert not {
            "load_async_ai_overview",
            "group_organic_results",
            "resolve_poisoned_results",
        } & (posted.task.keys())
