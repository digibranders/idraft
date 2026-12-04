"""Queueing and posting footprint reads (WP-78 task 7): the in-flight guard, the cost events, and
what happens when a call fails, times out or is refused."""

from __future__ import annotations

import uuid
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from structlog.testing import capture_logs

from idraft.collectors import footprint_runs
from idraft.collectors.footprint_runs import GateClosedError, GateReason, post_pending, queue_run
from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import ProviderCallError, ProviderError
from tests.api.auth.support import Workspace, execute, fetch, fetchrow
from tests.collectors.footprint_support import ReadApi, open_project, provider_error
from tests.collectors.support import NOW, Project, make_budget
from tests.conftest import PostgresServer

Sessions = async_sessionmaker[AsyncSession]
SITE = "example.com"
K = ProviderErrorKind


@pytest.fixture(autouse=True)
async def _no_other_reads(migrated: PostgresServer) -> None:
    """The tick takes every queued read, whoever made it."""
    await execute(migrated, "TRUNCATE ai.footprint_reads CASCADE")


async def _queue(
    sessions: Sessions,
    api: ReadApi,
    workspace: Workspace,
    project: uuid.UUID,
    brand: str = SITE,
    *,
    flag: bool = True,
) -> footprint_runs.QueuedRead:
    async with sessions() as db, db.begin():
        return await queue_run(
            db,
            api,
            workspace_id=workspace.id,
            project_id=project,
            brand=brand,
            trigger="manual",
            requested_by=None,
            flag=flag,
            now=NOW,
        )


async def _read(pg: PostgresServer, read_id: uuid.UUID) -> dict[str, Any]:
    return dict(await fetchrow(pg, "SELECT * FROM ai.footprint_reads WHERE id = $1", read_id))


async def _events(pg: PostgresServer, read_id: uuid.UUID) -> list[Any]:
    return await fetch(
        pg,
        "SELECT endpoint, cost_usd, cost_source, workload, channel FROM ops.provider_cost_events "
        "WHERE run_id = $1 ORDER BY id",
        read_id,
    )


async def _post(
    sessions: Sessions, api: ReadApi, *, flag: bool = True
) -> footprint_runs.FootprintTickReport:
    return await post_pending(sessions, api, flag=flag, now=NOW)


async def test_a_queued_read_keeps_the_market_and_the_estimate(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    queued = await _queue(worker_db, ReadApi(), workspace, project)
    row = await _read(migrated, queued.id)
    assert queued.created
    assert (row["state"], row["site_domain"], row["location_code"], row["language_code"]) == (
        "queued",
        SITE,
        2840,
        "en",
    )
    assert row["estimate_usd"] == Decimal("1.632000")
    assert (row["trigger"], row["source"]) == ("manual", "dataforseo_llm_mentions")


async def test_a_closed_gate_queues_nothing_and_makes_no_paid_call(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    with pytest.raises(GateClosedError) as closed:
        await _queue(worker_db, api, workspace, project, flag=False)
    assert closed.value.reason is GateReason.FLAG_OFF
    with pytest.raises(GateClosedError) as stranger:
        await _queue(worker_db, api, workspace, project, brand="stranger.org")
    assert stranger.value.reason is GateReason.BRAND_NOT_ALLOWED
    count = await fetchrow(
        migrated, "SELECT count(*) AS n FROM ai.footprint_reads WHERE project_id = $1", project
    )
    assert (count["n"], api.paid) == (0, 0)


async def test_two_queues_of_one_brand_make_one_read_and_two_brands_make_two(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    first = await _queue(worker_db, api, workspace, project)
    again = await _queue(worker_db, api, workspace, project)
    other = await _queue(worker_db, api, workspace, project, brand="rival.com")
    assert (first.created, again.created, other.created) == (True, False, True)
    assert again.id == first.id
    assert other.id != first.id
    await _post(worker_db, api)
    # Two reads: each is 8 paid calls, and the repeated click billed nothing.
    assert api.paid == 16


async def test_a_read_is_posted_ingested_and_costed_call_by_call(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    queued = await _queue(worker_db, api, workspace, project)

    report = await _post(worker_db, api)

    assert (report.posted, report.failed) == (1, 0)
    row = await _read(migrated, queued.id)
    assert row["state"] == "done"
    assert row["submitted_at"] is not None
    assert row["cost_usd"] == Decimal("0.832000")
    events = await _events(migrated, queued.id)
    assert len(events) == 8
    assert {e["workload"] for e in events} == {"llm_mentions"}
    assert {e["channel"] for e in events} == {"ai"}
    assert {e["cost_source"] for e in events} == {"provider_reported"}
    # The cost event total is the sum of the costs the provider reported, and the read's cost.
    assert sum(e["cost_usd"] for e in events) == row["cost_usd"]
    assert [call[0] for call in api.calls[:4]] == [
        "search_mentions",
        "target_metrics",
        "historical",
        "multi_target_metrics",
    ]
    assert [call[1] for call in api.calls] == ["google"] * 4 + ["chat_gpt"] * 4
    stored = await fetchrow(
        migrated,
        "SELECT (SELECT count(*) FROM ai.footprint_totals WHERE read_id = $1) AS totals, "
        "(SELECT count(*) FROM ai.footprint_answers WHERE read_id = $1) AS answers",
        queued.id,
    )
    assert (stored["totals"], stored["answers"]) == (2, 4)
    # A second tick finds nothing to do.
    again = await _post(worker_db, api)
    assert (again.posted, api.paid) == (0, 8)


async def test_a_price_book_estimate_is_used_when_the_provider_reports_no_cost(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi(cost=None)
    queued = await _queue(worker_db, api, workspace, project)
    await _post(worker_db, api)
    events = await _events(migrated, queued.id)
    assert {e["cost_source"] for e in events} == {"price_book_estimate"}
    # Search: 0.1 + 2 rows at 0.001; totals: 0.1; history: 0.1 + 1 row; compare: 0.1 + 2 rows.
    assert [e["cost_usd"] for e in events[:4]] == [
        Decimal("0.102000"),
        Decimal("0.100000"),
        Decimal("0.101000"),
        Decimal("0.102000"),
    ]


async def test_a_timeout_is_not_sent_again_and_frees_the_slot(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi(fail={3: provider_error(K.TIMEOUT)})
    queued = await _queue(worker_db, api, workspace, project)

    report = await _post(worker_db, api)

    assert (report.posted, report.failed) == (0, 1)
    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "may_have_been_charged")
    # Two calls were answered and recorded; the timed out one is not.
    assert len(await _events(migrated, queued.id)) == 2
    assert row["cost_usd"] == Decimal("0.208000")
    sent = api.paid
    await _post(worker_db, api)
    assert api.paid == sent
    # The slot is free for a read someone asks for.
    assert (await _queue(worker_db, ReadApi(), workspace, project)).created


async def test_a_rejected_request_logs_the_providers_status_and_message(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    rejected = ProviderCallError(
        ProviderError(
            kind=K.INVALID_REQUEST, message="Invalid Field: 'search_scope'.", provider_status=40501
        )
    )
    api = ReadApi(fail={1: rejected})
    queued = await _queue(worker_db, api, workspace, project)

    with capture_logs() as logs:
        report = await _post(worker_db, api)

    assert (report.posted, report.failed) == (0, 1)
    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"], row["cost_usd"]) == (
        "failed",
        "invalid_request",
        None,
    )
    (entry,) = [e for e in logs if e["event"] == "footprint call failed"]
    assert (entry["endpoint"], entry["kind"], entry["provider_status"]) == (
        "search_mentions",
        "invalid_request",
        40501,
    )
    assert entry["provider_message"] == "Invalid Field: 'search_scope'."


@pytest.mark.parametrize("kind", [K.RATE_LIMITED, K.NOT_SENT])
async def test_a_refusal_before_anything_was_charged_waits_for_the_next_tick(
    migrated: PostgresServer, worker_db: Sessions, kind: ProviderErrorKind
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi(fail={1: provider_error(kind)})
    queued = await _queue(worker_db, api, workspace, project)

    report = await _post(worker_db, api)

    assert (report.waiting, report.posted) == (1, 0)
    row = await _read(migrated, queued.id)
    assert (row["state"], row["submitted_at"]) == ("queued", None)
    assert await _events(migrated, queued.id) == []
    api.fail = {}
    assert (await _post(worker_db, api)).posted == 1


async def test_a_refusal_after_a_paid_call_fails_the_read_and_keeps_its_cost(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi(fail={2: provider_error(K.RATE_LIMITED)})
    queued = await _queue(worker_db, api, workspace, project)

    await _post(worker_db, api)

    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "rate_limited")
    assert len(await _events(migrated, queued.id)) == 1
    assert row["cost_usd"] == Decimal("0.104000")


async def test_an_unreadable_answer_still_has_its_cost_event(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi(fail={2: provider_error(K.SCHEMA_MISMATCH)})
    queued = await _queue(worker_db, api, workspace, project)

    await _post(worker_db, api)

    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "schema_mismatch")
    events = await _events(migrated, queued.id)
    # The first call as reported, and the second at the request price, which was spent.
    assert [e["cost_usd"] for e in events] == [Decimal("0.104000"), Decimal("0.100000")]
    assert row["cost_usd"] == Decimal("0.204000")


async def test_a_failure_after_sending_keeps_every_cost_event(
    migrated: PostgresServer, worker_db: Sessions, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    queued = await _queue(worker_db, api, workspace, project)

    async def broken(*_a: Any, **_k: Any) -> None:
        raise RuntimeError("the database went away")

    monkeypatch.setattr(footprint_runs, "store_read", broken)
    await _post(worker_db, api)

    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "ingest_failed")
    assert len(await _events(migrated, queued.id)) == 8
    assert row["cost_usd"] == Decimal("0.832000")


async def test_a_gate_that_closed_while_the_read_waited_stops_it_without_a_call(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    queued = await _queue(worker_db, api, workspace, project)
    await make_budget(migrated, Project(workspace.id, project), "0", workload="llm_mentions")

    await _post(worker_db, api)

    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "gate_budget")
    assert api.paid == 0
    # The flag is judged at post time too.
    await execute(migrated, "DELETE FROM ops.budgets")
    other = await _queue(worker_db, ReadApi(), workspace, project)
    await _post(worker_db, api, flag=False)
    assert (await _read(migrated, other.id))["failure_kind"] == "gate_flag_off"
    assert api.paid == 0


async def test_a_read_begun_and_never_finished_is_ended_as_possibly_charged(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    api = ReadApi()
    queued = await _queue(worker_db, api, workspace, project)
    await execute(
        migrated,
        "UPDATE ai.footprint_reads SET state = 'posted', submitted_at = $2 WHERE id = $1",
        queued.id,
        NOW - timedelta(minutes=30),
    )

    report = await _post(worker_db, api)

    assert report.retired == 1
    row = await _read(migrated, queued.id)
    assert (row["state"], row["failure_kind"]) == ("failed", "may_have_been_charged")
    assert api.paid == 0
