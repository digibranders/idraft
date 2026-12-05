"""The rank ingest tick (plan R5, R17 to R22 of docs/superpowers/plans/2026-10-05-rank-ingest.md):
a stored SERP becomes a snapshot, its features, rank observations, the keyword's state, the
current top 20 and rank events, once. As `app_worker`."""

from __future__ import annotations

import json
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.exc import DBAPIError

from idraft.collectors import seo_rank_ingest
from idraft.collectors.ingest_waits import IngestReport
from idraft.collectors.seo_rank_ingest import ingest
from idraft.providers.dataforseo import serp as serp_endpoint
from idraft.storage.raw import RawStorageError
from tests.api.auth.support import execute, fetch, fetchrow
from tests.collectors.ai_support import enable_engine
from tests.collectors.rank_support import (
    DAY,
    OWN_HOST,
    RIVAL_HOST,
    Ledger,
    World,
    add_competitor,
    answer,
    fetched_task,
    make_world,
    track,
)
from tests.collectors.support import NOW, another_project, make_tenant
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

FIXTURES = Path(__file__).parents[1] / "fixtures" / "dataforseo"


class LosingStore(MemoryStore):
    """Storage that cannot read the objects under `lost`."""

    def __init__(self) -> None:
        super().__init__()
        self.lost: set[str] = set()

    async def get(self, key: str) -> bytes:
        if key in self.lost:
            raise RawStorageError("reading a payload failed: NoSuchKey")
        return await super().get(key)


def own(path: str = "pricing") -> str:
    return f"https://www.{OWN_HOST}/{path}"


def rival(path: str = "crm") -> str:
    return f"https://{RIVAL_HOST}/{path}"


def other(number: int) -> str:
    return f"https://elsewhere-{number}.example/page"


def results(own_at: int | None, rival_at: int | None = None, total: int = 12) -> list[str]:
    """`total` URLs where the own brand is at rank `own_at` and the rival at `rival_at`."""
    total = max(total, own_at or 0, rival_at or 0)
    urls = [other(i) for i in range(1, total + 1)]
    if own_at is not None:
        urls[own_at - 1] = own()
    if rival_at is not None:
        urls[rival_at - 1] = rival()
    return urls


async def _rows(pg: PostgresServer, table: str, keyword: uuid.UUID, order: str) -> list[Any]:
    return [
        dict(row)
        for row in await fetch(
            pg, f"SELECT * FROM {table} WHERE tracked_keyword_id = $1 ORDER BY {order}", keyword
        )
    ]


async def _state(pg: PostgresServer, keyword: uuid.UUID) -> dict[str, Any]:
    row = await fetchrow(
        pg, "SELECT * FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1", keyword
    )
    return dict(row)


async def _events(pg: PostgresServer, keyword: uuid.UUID) -> list[str]:
    rows = await fetch(
        pg,
        "SELECT event_type FROM seo.rank_events WHERE tracked_keyword_id = $1 "
        "ORDER BY occurred_at, id",
        keyword,
    )
    return [row["event_type"] for row in rows]


async def _task_status(pg: PostgresServer, task_id: int) -> str:
    row = await fetchrow(pg, "SELECT status FROM ops.collection_tasks WHERE id = $1", task_id)
    status: str = row["status"]
    return status


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> World:
    return await make_world(migrated)


async def test_a_stored_serp_becomes_its_facts(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    video = {
        "type": "video",
        "rank_absolute": 2,
        "position": "left",
        "items": [{"url": own("video"), "domain": f"www.{OWN_HOST}"}, {"url": rival("v")}],
    }
    store = MemoryStore()
    task_id = await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=4, rival_at=7), extra=[video]),
        store,
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=1)
    assert await _task_status(migrated, task_id) == "ingested"
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert (snapshot["depth_requested"], snapshot["depth_returned"], snapshot["device"]) == (
        20,
        12,
        "desktop",
    )
    assert snapshot["collection_task_id"] == task_id
    assert snapshot["provider_code"] == "dataforseo"
    assert snapshot["observed_at"] == NOW
    assert str(snapshot["cost_usd"]) == "0.000600"
    assert len(snapshot["organic_url_ids"]) == len(snapshot["organic_domain_ids"]) == 12

    (feature,) = await _rows(migrated, "seo.serp_features", keyword, "id")
    assert (feature["feature_type"], feature["owned_by_project"], feature["owned_position"]) == (
        "video",
        True,
        1,
    )
    assert feature["competitor_entity_ids"] == [world.rival]

    observations = {
        row["entity_id"]: row
        for row in await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
    }
    assert (observations[world.own]["role"], observations[world.own]["organic_rank"]) == ("own", 4)
    assert observations[world.own]["all_organic_ranks"] == [4]
    assert observations[world.own]["owned_feature_types"] == ["video"]
    assert observations[world.rival]["organic_rank"] == 7

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["best_rank"], state["worst_rank"]) == (4, 4, 4)
    assert (state["previous_rank"], state["consecutive_beyond"]) == (None, 0)
    assert state["last_snapshot_id"] == snapshot["id"]
    assert state["owned_feature_types"] == ["video"]
    # A rank check leaves the AI Overview columns to the AI Overview check.
    assert state["aio_state"] is None

    current = await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    assert [row["organic_rank"] for row in current] == list(range(1, 13))
    assert await _events(migrated, keyword) == []


async def test_ingesting_twice_writes_one_snapshot(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, keyword, answer(results(3)), store)
    await ingest(worker_db, store)
    # The task is fetched again, as if its first ingest had been rolled back after the commit.
    await execute(
        migrated, "UPDATE ops.collection_tasks SET status = 'fetched' WHERE id = $1", task_id
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=1)
    assert len(await _rows(migrated, "seo.serp_snapshots", keyword, "id")) == 1
    assert len(await _rows(migrated, "seo.domain_rank_observations", keyword, "role")) == 2
    assert (await _state(migrated, keyword))["current_rank"] == 3


async def test_the_business_date_of_a_check_is_the_projects_local_day(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await execute(
        migrated,
        "UPDATE core.projects SET timezone = 'Asia/Kolkata' WHERE id = $1",
        world.project.id,
    )
    keyword = await track(migrated, world.project)
    # 20:30 UTC is 02:00 the next day in Kolkata.
    at = NOW.replace(hour=20, minute=30, second=0, microsecond=0)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=4), when=at),
        store,
        fetched_at=at,
    )

    await ingest(worker_db, store)

    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    (observation,) = await fetch(
        migrated,
        "SELECT DISTINCT observed_date FROM seo.domain_rank_observations "
        "WHERE tracked_keyword_id = $1 AND entity_id = $2",
        keyword,
        world.own,
    )
    expected = (at + timedelta(hours=5, minutes=30)).date()
    assert snapshot["observed_date"] == observation["observed_date"] == expected


async def test_the_next_days_check_moves_the_state_and_writes_the_events(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=12, rival_at=8), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=2, rival_at=8), when=NOW),
        store,
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=2)
    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["previous_rank"], state["rank_change"]) == (2, 12, 10)
    assert (state["best_rank"], state["worst_rank"]) == (2, 12)
    assert state["previous_observed_at"] == NOW - DAY
    assert await _events(migrated, keyword) == [
        "entered_top_3",
        "entered_top_10",
        "rank_gain",
        "overtook",
    ]
    (current,) = {
        row["serp_snapshot_id"]
        for row in await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    }
    assert current == state["last_snapshot_id"]


HIDDEN = "https://google.com/goto?url=CAESVQHrOzAVgBDTW51JSGSz9_1jDk4e3wXMyMj8"


async def test_a_check_that_cannot_tell_if_the_site_is_absent_keeps_history_and_moves_nothing(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=5), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    events = await _events(migrated, keyword)

    hidden = [other(1), HIDDEN + "1", HIDDEN + "2", other(2)]
    await fetched_task(worker_db, migrated, world, keyword, answer(hidden, when=NOW), store)
    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["last_observed_at"]) == (5, NOW - DAY)
    first, second = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert json.loads(first["extras"]) is None
    assert json.loads(second["extras"])["inconclusive"] == {"unattributed": 2}
    observed = await _rows(migrated, "seo.domain_rank_observations", keyword, "observed_at")
    assert {row["serp_snapshot_id"] for row in observed} == {first["id"]}
    assert await _events(migrated, keyword) == events


async def test_a_dropped_duplicate_leaves_a_gap_and_the_own_rank_is_the_providers(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    # Rank 2 repeats rank 1 and is dropped; the own site is the provider's third result.
    urls = [other(1), other(1) + "#again", own(), other(4)]
    await fetched_task(worker_db, migrated, world, keyword, answer(urls), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert state["current_rank"] == 3
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert snapshot["depth_returned"] == 4
    assert [snapshot["organic_url_ids"][i] is None for i in range(4)] == [False, True, False, False]
    assert len(snapshot["organic_url_ids"]) == len(snapshot["organic_abs_positions"]) == 4
    assert snapshot["organic_abs_positions"][2] == 3
    assert [
        row["organic_rank"]
        for row in await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    ] == [1, 3, 4]


async def test_a_project_without_a_tracked_own_entity_does_not_report_its_keywords_as_unranked(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    await execute(
        migrated,
        "UPDATE core.project_entities SET track_seo = false WHERE project_id = $1 AND role = 'own'",
        world.project.id,
    )
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, answer(results(own_at=3)), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    assert await _rows(migrated, "seo.tracked_keyword_state", keyword, "tracked_keyword_id") == []
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert json.loads(snapshot["extras"])["inconclusive"] == {"reason": "no_own_entity"}


async def test_a_live_answer_is_kept_for_comparison_and_never_moves_the_keyword(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=5), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    events = await _events(migrated, keyword)

    # The live call found the site nowhere, as it did for `fynix digital` on 2026-11-03.
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=None), when=NOW),
        store,
        endpoint=serp_endpoint.SERP_ORGANIC_LIVE,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["last_observed_at"]) == (5, NOW - DAY)
    first, second = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert json.loads(second["extras"])["inconclusive"] == {"reason": "live_diagnostic"}
    assert second["provider_endpoint"] == serp_endpoint.SERP_ORGANIC_LIVE
    observed = await _rows(migrated, "seo.domain_rank_observations", keyword, "observed_at")
    assert {row["serp_snapshot_id"] for row in observed} == {first["id"]}
    current = await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    assert {row["serp_snapshot_id"] for row in current} == {first["id"]}
    assert await _events(migrated, keyword) == events


async def test_a_later_check_leaves_every_earlier_snapshot_and_observation_as_it_was(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=5, rival_at=8), when=NOW - 2 * DAY),
        store,
        fetched_at=NOW - 2 * DAY,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    snapshots = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    observations = await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
    events = await _events(migrated, keyword)

    # A later check, a live diagnostic and an inconclusive one: none may touch the first reading.
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=3), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=None), when=NOW),
        store,
        endpoint=serp_endpoint.SERP_ORGANIC_LIVE,
    )
    await fetched_task(
        worker_db, migrated, world, keyword, answer([other(1), HIDDEN, other(2)], when=NOW), store
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=3)

    later = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert later[0] == snapshots[0]
    kept = [
        row
        for row in await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
        if row["serp_snapshot_id"] == snapshots[0]["id"]
    ]
    assert kept == observations
    assert (await _events(migrated, keyword))[: len(events)] == events
    assert len(later) == 4


async def test_a_manual_and_a_scheduled_check_of_the_same_answer_give_the_same_rank(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    manual = await track(migrated, world.project, "crm manual")
    scheduled = await track(migrated, world.project, "crm scheduled")
    store = MemoryStore()
    # The same answer for both: a repeated URL above the site, a hidden result read back, the
    # rival below. What differs is only how the check was asked for.
    urls = [other(1), other(1) + "#again", own(), rival(), other(5)]
    body = answer(urls)
    await fetched_task(
        worker_db,
        migrated,
        world,
        manual,
        body,
        store,
        selector={"tracked_keyword_ids": [str(manual)]},
    )
    await fetched_task(worker_db, migrated, world, scheduled, body, store)

    assert await ingest(worker_db, store) == IngestReport(ingested=2)

    same = (
        "current_rank",
        "current_absolute_rank",
        "current_depth_requested",
        "best_rank",
        "worst_rank",
        "feature_types_present",
        "aio_state",
        "rank_change",
        "consecutive_beyond",
    )
    a, b = await _state(migrated, manual), await _state(migrated, scheduled)
    assert {name: a[name] for name in same} == {name: b[name] for name in same}
    assert a["current_rank"] == 3
    first = (await _rows(migrated, "seo.serp_snapshots", manual, "id"))[0]
    second = (await _rows(migrated, "seo.serp_snapshots", scheduled, "id"))[0]
    for name in ("depth_returned", "organic_abs_positions", "parser_version", "provider_endpoint"):
        assert first[name] == second[name], name
    assert [x is None for x in first["organic_url_ids"]] == [
        x is None for x in second["organic_url_ids"]
    ]
    rank_of = {}
    for keyword in (manual, scheduled):
        rows = await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
        rank_of[keyword] = [(row["role"], row["organic_rank"]) for row in rows]
    assert rank_of[manual] == rank_of[scheduled] == [("competitor", 4), ("own", 3)]


async def test_a_first_check_that_cannot_tell_leaves_the_keyword_without_a_rank(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db, migrated, world, keyword, answer([other(1), HIDDEN, other(2)]), store
    )

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    assert await _rows(migrated, "seo.tracked_keyword_state", keyword, "tracked_keyword_id") == []
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert json.loads(snapshot["extras"])["inconclusive"] == {"unattributed": 1}


async def test_an_older_answer_ingested_late_leaves_history_and_moves_nothing(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, answer(results(5), when=NOW), store)
    await ingest(worker_db, store)
    before = await _state(migrated, keyword)
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(1), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=1)
    assert len(await _rows(migrated, "seo.serp_snapshots", keyword, "observed_at")) == 2
    assert await _state(migrated, keyword) == before
    assert await _events(migrated, keyword) == []
    current = await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    assert {row["serp_snapshot_id"] for row in current} == {before["last_snapshot_id"]}


async def test_a_deleted_keyword_gets_nothing_and_its_task_is_ingested(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    gone = await track(migrated, world.project, "gone", deleted=True)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, gone, answer(results(1)), store)
    nameless = await fetched_task(
        worker_db, migrated, world, "not-a-keyword", answer(results(1)), store
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=2)
    assert await _task_status(migrated, task_id) == "ingested"
    assert await _task_status(migrated, nameless) == "ingested"
    assert await _rows(migrated, "seo.serp_snapshots", gone, "id") == []
    assert (await fetchrow(migrated, "SELECT count(*) AS n FROM seo.tracked_keyword_state"))[
        "n"
    ] == 0


async def test_an_answer_that_cannot_be_read_fails_its_task_with_the_payload_kept(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    html = await fetched_task(worker_db, migrated, world, keyword, b"<html>gateway</html>", store)
    no_echo = await fetched_task(
        worker_db, migrated, world, keyword, answer(results(1), echo=False), store
    )
    odd_device = await fetched_task(
        worker_db, migrated, world, keyword, answer(results(1), device="watch"), store
    )

    report = await ingest(worker_db, store)

    assert report == IngestReport(failed=3)
    for task_id in (html, no_echo, odd_device):
        row = await fetchrow(
            migrated,
            "SELECT status, last_error_code, raw_payload_id FROM ops.collection_tasks "
            "WHERE id = $1",
            task_id,
        )
        assert (row["status"], row["last_error_code"]) == ("failed", seo_rank_ingest.UNREADABLE)
        assert row["raw_payload_id"] is not None
    assert await _rows(migrated, "seo.serp_snapshots", keyword, "id") == []


async def test_a_missing_answer_waits_then_fails_after_a_day(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = LosingStore()
    task_id = await fetched_task(worker_db, migrated, world, keyword, answer(results(1)), store)
    store.lost = set(store.objects)

    report = await ingest(worker_db, store)

    assert report == IngestReport(waiting=1)
    row = await fetchrow(
        migrated,
        "SELECT status, last_error_code, next_attempt_at FROM ops.collection_tasks WHERE id = $1",
        task_id,
    )
    assert (row["status"], row["last_error_code"]) == ("fetched", seo_rank_ingest.NOT_READ)
    assert row["next_attempt_at"] > NOW
    assert (await ingest(worker_db, store)).quiet

    await execute(
        migrated,
        "UPDATE ops.collection_tasks SET ready_at = now() - interval '25 hours', "
        "next_attempt_at = NULL WHERE id = $1",
        task_id,
    )
    assert await ingest(worker_db, store) == IngestReport(failed=1)
    assert await _task_status(migrated, task_id) == "failed"


async def test_a_write_that_fails_rolls_back_all_of_it_and_waits(
    worker_db: Ledger, migrated: PostgresServer, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, keyword, answer(results(3)), store)

    async def fails(*_: Any, **__: Any) -> None:
        raise ConnectionError("the database went away")

    monkeypatch.setattr(seo_rank_ingest, "_replace_current", fails)

    report = await ingest(worker_db, store)

    assert report == IngestReport(waiting=1)
    assert await _task_status(migrated, task_id) == "fetched"
    for table in (
        "seo.serp_snapshots",
        "seo.domain_rank_observations",
        "seo.tracked_keyword_state",
    ):
        assert await _rows(migrated, table, keyword, "tracked_keyword_id") == []


async def test_two_workspaces_never_mix(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    second = await make_world(migrated)
    mine = await track(migrated, world.project)
    theirs = await track(migrated, second.project)
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, mine, answer(results(2, 5)), store)
    await fetched_task(worker_db, migrated, second, theirs, answer(results(9, 3)), store)

    await ingest(worker_db, store)

    assert (await _state(migrated, mine))["current_rank"] == 2
    assert (await _state(migrated, theirs))["current_rank"] == 9
    for keyword, owner in ((mine, world), (theirs, second)):
        (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
        assert snapshot["workspace_id"] == owner.project.workspace_id
        entities = {
            row["entity_id"]
            for row in await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
        }
        assert entities == {owner.own, owner.rival}


async def test_a_competitor_the_keyword_excludes_has_no_observation(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    await execute(
        migrated,
        "INSERT INTO seo.tracked_keyword_competitors (tracked_keyword_id, entity_id, "
        "workspace_id, mode) VALUES ($1, $2, $3, 'exclude')",
        keyword,
        world.rival,
        world.project.workspace_id,
    )
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, answer(results(2, 5)), store)

    await ingest(worker_db, store)

    observations = await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
    assert [row["entity_id"] for row in observations] == [world.own]


async def test_a_project_without_a_primary_own_entity_has_a_state_and_no_events(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    await execute(
        migrated,
        "UPDATE core.project_entities SET is_primary = false WHERE project_id = $1",
        world.project.id,
    )
    store = MemoryStore()
    for day, rank in ((1, 15), (0, 2)):
        await fetched_task(
            worker_db,
            migrated,
            world,
            keyword,
            answer(results(rank), when=NOW - day * DAY),
            store,
            fetched_at=NOW - day * DAY,
        )

    await ingest(worker_db, store)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["previous_rank"]) == (2, 15)
    assert await _events(migrated, keyword) == []


async def test_a_feature_type_the_registry_does_not_know_is_added(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    box = {"type": "brand_new_box", "rank_absolute": 3, "position": "left", "items": [{"x": 1}]}
    await fetched_task(worker_db, migrated, world, keyword, answer(results(2), extra=[box]), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    (feature,) = await _rows(migrated, "seo.serp_features", keyword, "id")
    assert feature["feature_type"] == "other:brand_new_box"
    known = await fetchrow(
        migrated, "SELECT code FROM seo.serp_feature_types WHERE code = 'other:brand_new_box'"
    )
    assert known is not None


async def test_an_owned_feature_gained_and_a_url_change_are_events_of_the_primary_entity(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    video = {
        "type": "video",
        "rank_absolute": 2,
        "position": "left",
        "items": [{"url": own("video")}],
    }
    first = results(own_at=3)
    second = results(own_at=3)
    second[2] = own("pricing-new")
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(first, when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    await fetched_task(
        worker_db, migrated, world, keyword, answer(second, extra=[video], when=NOW), store
    )

    await ingest(worker_db, store)

    rows = await fetch(
        migrated,
        "SELECT event_type, feature_type, entity_id, from_url_id, to_url_id "
        "FROM seo.rank_events WHERE tracked_keyword_id = $1 ORDER BY id",
        keyword,
    )
    assert [(row["event_type"], row["feature_type"]) for row in rows] == [
        ("url_changed", None),
        ("feature_gained", "video"),
    ]
    assert {row["entity_id"] for row in rows} == {world.own}
    assert rows[0]["from_url_id"] != rows[0]["to_url_id"]
    assert (await _state(migrated, keyword))["url_changed_at"] == NOW


# Cases from the review of the ingest.


async def test_a_result_with_grouped_sub_results_is_ingested(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    urls = results(own_at=2)
    body = answer(urls)
    grouped = json.loads(body)
    grouped["tasks"][0]["result"][0]["items"][1]["related_result"] = [
        {"url": own("pricing/sub")},
        {"url": other(99)},
    ]
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, json.dumps(grouped).encode(), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    observation = next(
        row
        for row in await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
        if row["entity_id"] == world.own
    )
    assert observation["all_organic_ranks"] == [2, 2]
    assert len(observation["all_url_ids"]) == 2
    assert observation["result_count"] == 1


async def test_a_late_answers_features_and_observations_are_kept_as_history(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    video = {
        "type": "video",
        "rank_absolute": 2,
        "position": "left",
        "items": [{"url": own("video")}],
    }
    await fetched_task(worker_db, migrated, world, keyword, answer(results(5)), store)
    await ingest(worker_db, store)
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(1), extra=[video], when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )

    await ingest(worker_db, store)

    assert len(await _rows(migrated, "seo.serp_features", keyword, "id")) == 1
    assert len(await _rows(migrated, "seo.domain_rank_observations", keyword, "role")) == 4


async def test_a_keyword_of_another_project_gets_nothing(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    sibling = await another_project(migrated, world.project)
    foreign = await track(migrated, sibling)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, foreign, answer(results(1)), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    assert await _task_status(migrated, task_id) == "ingested"
    assert await _rows(migrated, "seo.serp_snapshots", foreign, "id") == []


async def test_a_rival_that_passes_the_own_site_is_an_overtake_and_two_rivals_are_kept(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    second = await add_competitor(migrated, world, "second-rival.example")
    keyword = await track(migrated, world.project)
    store = MemoryStore()

    def page(own_at: int, rival_at: int) -> list[str]:
        urls = results(own_at, rival_at)
        urls[10] = "https://second-rival.example/x"
        return urls

    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(page(4, 8), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
    )
    await fetched_task(worker_db, migrated, world, keyword, answer(page(6, 2), when=NOW), store)

    await ingest(worker_db, store)

    observed = await _rows(migrated, "seo.domain_rank_observations", keyword, "role")
    assert {row["entity_id"] for row in observed} == {world.own, world.rival, second}
    events = await fetch(
        migrated,
        "SELECT event_type, other_entity_id FROM seo.rank_events "
        "WHERE tracked_keyword_id = $1 AND event_type LIKE 'overtaken%' ORDER BY id",
        keyword,
    )
    assert [(row["event_type"], row["other_entity_id"]) for row in events] == [
        ("overtaken_by", world.rival)
    ]


async def test_an_empty_serp_is_a_snapshot_of_nothing_and_a_state_beyond_the_depth(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    empty = {
        "status_code": 20000,
        "tasks": [
            {
                "status_code": 40102,
                "result": None,
                "data": {"depth": 20, "device": "desktop", "language_code": "en"},
            }
        ],
    }
    await fetched_task(worker_db, migrated, world, keyword, json.dumps(empty).encode(), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert (snapshot["depth_requested"], snapshot["depth_returned"]) == (20, 0)
    assert snapshot["organic_url_ids"] == []
    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["current_depth_requested"]) == (None, 20)
    assert await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank") == []


async def test_a_depth_below_the_results_returned_limits_what_is_read(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db, migrated, world, keyword, answer(results(own_at=15, total=30), depth=10), store
    )

    await ingest(worker_db, store)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["current_depth_requested"]) == (None, 10)
    current = await _rows(migrated, "seo.serp_current_results", keyword, "organic_rank")
    assert len(current) == 10


async def test_a_return_after_two_beyond_checks_is_a_new_ranking(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    for day, own_at in ((2, None), (1, None), (0, 5)):
        await fetched_task(
            worker_db,
            migrated,
            world,
            keyword,
            answer(results(own_at), when=NOW - day * DAY),
            store,
            fetched_at=NOW - day * DAY,
        )

    await ingest(worker_db, store)

    assert await _events(migrated, keyword) == ["entered_top_10", "entered_top_20", "new_ranking"]


async def test_tasks_sharing_one_stored_answer_are_each_ingested(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    first = await track(migrated, world.project, "best crm")
    second = await track(migrated, world.project, "best crm software")
    store = MemoryStore()
    body = answer(results(3))
    await fetched_task(worker_db, migrated, world, first, body, store)
    await fetched_task(worker_db, migrated, world, second, body, store)

    assert await ingest(worker_db, store) == IngestReport(ingested=2)
    assert (await _state(migrated, first))["current_rank"] == 3
    assert (await _state(migrated, second))["current_rank"] == 3


async def test_an_answer_that_can_never_be_stored_fails_instead_of_waiting(
    worker_db: Ledger, migrated: PostgresServer, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, keyword, answer(results(3)), store)

    async def fails(*_: Any, **__: Any) -> None:
        raise _database_error("22003")

    monkeypatch.setattr(seo_rank_ingest, "_replace_current", fails)

    assert await ingest(worker_db, store) == IngestReport(failed=1)
    row = await fetchrow(
        migrated, "SELECT status, last_error_code FROM ops.collection_tasks WHERE id = $1", task_id
    )
    assert (row["status"], row["last_error_code"]) == ("failed", seo_rank_ingest.NOT_STORABLE)


async def test_a_fault_of_our_own_code_waits_like_a_lost_connection(
    worker_db: Ledger, migrated: PostgresServer, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, keyword, answer(results(3)), store)

    async def fails(*_: Any, **__: Any) -> None:
        raise KeyError("a bug a deploy fixes")

    monkeypatch.setattr(seo_rank_ingest, "_replace_current", fails)

    assert await ingest(worker_db, store) == IngestReport(waiting=1)
    assert await _task_status(migrated, task_id) == "fetched"


class _OrigError(Exception):
    def __init__(self, sqlstate: str, message: str = "") -> None:
        super().__init__(message)
        self.sqlstate = sqlstate


def _database_error(sqlstate: str, message: str = "") -> DBAPIError:
    return DBAPIError("insert", {}, _OrigError(sqlstate, message))


@pytest.mark.parametrize(
    ("error", "repeats"),
    [
        (_database_error("22003"), True),  # numeric value out of range
        (_database_error("23505"), True),  # unique violation
        (_database_error("23514", "check violation"), True),
        (_database_error("42703"), True),  # undefined column
        (_database_error("23514", "no partition of relation found for row"), False),
        (_database_error("40P01"), False),  # deadlock
        (_database_error("08006"), False),  # connection failure
        (KeyError("bug"), False),
        (ValueError("bug"), False),
        (ConnectionError("gone"), False),
    ],
)
def test_only_the_databases_verdict_on_the_data_counts_as_repeating(
    error: BaseException, repeats: bool
) -> None:
    assert seo_rank_ingest.repeats(error) is repeats


async def test_a_right_column_result_has_no_absolute_position_and_warnings_are_counted(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    document = json.loads(answer(results(3)))
    items = document["tasks"][0]["result"][0]["items"]
    items[1]["position"] = "right"
    items[4]["url"] = items[3]["url"]
    items[5]["url"] = items[3]["url"]
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, json.dumps(document).encode(), store)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert snapshot["organic_abs_positions"][1] is None
    assert json.loads(snapshot["extras"])["warnings"]["duplicate_url"] == 2


async def test_the_providers_time_is_used_only_when_it_is_believable(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project)
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(2), when=NOW - 40 * DAY),
        store,
    )

    await ingest(worker_db, store)

    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert snapshot["observed_at"] == NOW


async def test_a_tenant_never_sees_another_tenants_task_for_a_keyword_it_does_not_own(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    """A task names a tracked keyword of another workspace: nothing is written for it."""
    stranger = await make_tenant(migrated)
    foreign = await track(migrated, stranger)
    store = MemoryStore()
    task_id = await fetched_task(worker_db, migrated, world, foreign, answer(results(1)), store)

    report = await ingest(worker_db, store)

    assert report == IngestReport(ingested=1)
    assert await _task_status(migrated, task_id) == "ingested"
    assert await _rows(migrated, "seo.serp_snapshots", foreign, "id") == []


# Bing.


async def test_a_bing_check_ranks_the_site_and_leaves_the_google_overview_columns_empty(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, engine="bing")
    # With the Google AI Overview engine on, the Google path would write an observation: the
    # Bing path must not.
    await enable_engine(migrated, world.project, "google_ai_overview")
    store = MemoryStore()
    copilot = {
        "type": "ai_overview",
        "rank_group": 1,
        "rank_absolute": 1,
        "markdown": "An answer.",
        "references": [{"url": own()}],
    }
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=4), extra=[copilot]),
        store,
        endpoint=serp_endpoint.SERP_BING_ORGANIC,
    )

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert state["current_rank"] == 4
    overview_columns = (
        "has_ai_overview",
        "cited_in_ai_overview",
        "aio_state",
        "aio_citation_position",
    )
    assert [state[c] for c in overview_columns] == [None] * 4
    (snapshot,) = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert (
        snapshot["has_ai_overview"],
        snapshot["ai_overview_state"],
        snapshot["provider_endpoint"],
    ) == (False, None, "serp/bing/organic")
    observations = await fetch(
        migrated, "SELECT 1 FROM ai.observations WHERE project_id = $1", world.project.id
    )
    assert observations == []
    features = await _rows(migrated, "seo.serp_features", keyword, "id")
    assert [f["feature_type"] for f in features] == ["other:ai_overview"]


async def test_a_bing_answer_with_no_results_never_says_not_ranked(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, engine="bing")
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=2), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
        endpoint=serp_endpoint.SERP_BING_ORGANIC,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    empty = (FIXTURES / "bing" / "task_get_advanced_no_results.json").read_bytes()
    await fetched_task(
        worker_db, migrated, world, keyword, empty, store, endpoint=serp_endpoint.SERP_BING_ORGANIC
    )

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["consecutive_beyond"]) == (2, 0)
    *_, last = await _rows(migrated, "seo.serp_snapshots", keyword, "observed_at")
    assert json.loads(last["extras"])["inconclusive"] == {"reason": "bing_no_results"}


async def test_a_live_bing_answer_is_kept_for_comparison_and_never_moves_the_keyword(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, engine="bing")
    store = MemoryStore()
    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=5), when=NOW - DAY),
        store,
        fetched_at=NOW - DAY,
        endpoint=serp_endpoint.SERP_BING_ORGANIC,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    await fetched_task(
        worker_db,
        migrated,
        world,
        keyword,
        answer(results(own_at=None), when=NOW),
        store,
        endpoint=serp_endpoint.SERP_BING_ORGANIC_LIVE,
    )
    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["last_observed_at"]) == (5, NOW - DAY)
    _, second = await _rows(migrated, "seo.serp_snapshots", keyword, "id")
    assert json.loads(second["extras"])["inconclusive"] == {"reason": "live_diagnostic"}
    assert second["provider_endpoint"] == serp_endpoint.SERP_BING_ORGANIC_LIVE
