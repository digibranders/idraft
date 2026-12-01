"""Search Console fresh days (spec 2026-12-01 section 5.1, decisions D12 and D13): the days after
the latest final day are stored as `all`, replaced as a whole on every pass, and replaced by final
numbers once Google finalises them."""

from __future__ import annotations

import itertools
from datetime import date, timedelta
from typing import Any

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.gsc_store import fresh_days, load_integration, replace_day
from idraft.collectors.gsc_sync import Outcome, SyncReport, day_rows, sync_integration
from idraft.db.engine import workspace_transaction
from idraft.domain.gsc_pull import PullState
from idraft.providers.google.client import AnalyticsRow
from tests.api.auth.support import execute, fetch
from tests.api.internal_links.support import url_id
from tests.collectors.gsc_support import (
    SITE,
    FakeSearchConsole,
    Property,
    Row,
    crm_rows,
    fill,
    integration_row,
    make_property,
    stored,
    sync_context,
    today,
)
from tests.conftest import PostgresServer

type Sessions = async_sessionmaker[AsyncSession]
PRICING = "https://example.com/pricing"


async def _pull(
    sessions: Sessions, fake: FakeSearchConsole, prop: Property, **changes: Any
) -> SyncReport:
    return await sync_integration(
        sync_context(sessions, fake, **changes), prop.workspace_id, prop.integration_id
    )


def _state(row: dict[str, Any]) -> PullState:
    return PullState.read(row["backfill_state"])


def _states(rows: list[tuple[Any, ...]]) -> dict[date, set[str]]:
    """The data states stored for each day: a day's rows are all of one state."""
    found: dict[date, set[str]] = {}
    for row in rows:
        found.setdefault(row[0], set()).add(row[9])
    return found


@pytest.fixture
def fake() -> FakeSearchConsole:
    return FakeSearchConsole()


async def test_the_days_after_the_last_final_day_are_stored_as_fresh_and_counted_apart(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    final = fill(fake, SITE, days=10)
    fresh = [fake.final_through + timedelta(days=n) for n in (1, 2)]
    for day in fresh:
        fake.set_day(SITE, day, crm_rows(5))

    report = await _pull(worker_db, fake, prop)

    assert report.outcome is Outcome.DONE
    assert (report.days_written, report.fresh_days) == (10, 2)
    states = _states(await stored(migrated, prop.integration_id))
    assert {day: states[day] for day in fresh} == {day: {"all"} for day in fresh}
    assert {state for day in final for state in states[day]} == {"final"}
    state = _state(await integration_row(migrated, prop.integration_id))
    # the window and the counters are the final days' alone
    assert (state.window_end, state.fresh_through, state.days_stored) == (
        final[-1],
        fresh[-1],
        10,
    )
    all_rows = await stored(migrated, prop.integration_id)
    assert state.rows_stored == len([row for row in all_rows if row[9] == "final"])
    # one probe for all data, from the day after the last final day to today
    probes = [
        body
        for _, body in fake.requests
        if body["dimensions"] == ["date"] and body["dataState"] == "all"
    ]
    assert [(body["startDate"], body["endDate"]) for body in probes] == [
        (fresh[0].isoformat(), today().isoformat())
    ]
    # a fresh day is asked for with all data, a final day with final data
    fresh_text = {day.isoformat() for day in fresh}
    for body in fake.detail_requests():
        assert (body["dataState"] == "all") == (body["startDate"] in fresh_text)


async def test_a_fresh_day_is_replaced_as_a_whole_each_pass_and_by_final_numbers_once_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=10)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    await _pull(worker_db, fake, prop)

    # still fresh, and Google now has fewer rows for it: the old rows are gone, not added to
    fake.set_day(SITE, day, [Row("erp", "usa", "DESKTOP", 1, 2)])
    await _pull(worker_db, fake, prop)
    rows = [row for row in await stored(migrated, prop.integration_id) if row[0] == day]
    assert [(row[1], row[9], row[6]) for row in rows] == [("erp", "all", 1)]

    # Google finalises the day: its final numbers replace the fresh ones and it is counted once
    before = _state(await integration_row(migrated, prop.integration_id))
    fake.final_through = day
    fake.set_day(SITE, day, crm_rows(7))
    report = await _pull(worker_db, fake, prop)

    assert report.days_written == 1
    rows = [row for row in await stored(migrated, prop.integration_id) if row[0] == day]
    assert len(rows) == len(crm_rows(7))
    assert {row[9] for row in rows} == {"final"}
    state = _state(await integration_row(migrated, prop.integration_id))
    assert (state.window_end, state.fresh_through) == (day, None)
    assert state.days_stored == before.days_stored + 1
    assert state.rows_stored == len(await stored(migrated, prop.integration_id))


async def test_a_fresh_day_that_google_no_longer_names_is_dropped(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=10)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    await _pull(worker_db, fake, prop)
    assert _state(await integration_row(migrated, prop.integration_id)).fresh_through == day

    del fake.days[SITE][day]
    report = await _pull(worker_db, fake, prop)

    assert report.fresh_days == 0
    assert [row for row in await stored(migrated, prop.integration_id) if row[9] == "all"] == []
    assert _state(await integration_row(migrated, prop.integration_id)).fresh_through is None


async def test_a_day_stored_fresh_long_ago_is_replaced_by_its_final_numbers(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    days = fill(fake, SITE, days=40)
    await _pull(worker_db, fake, prop)
    # a day older than the trailing days that was left marked fresh (a property that failed for
    # weeks): the next pass must still turn it final
    old = days[-16]
    await execute(
        migrated,
        "UPDATE fp.gsc_search_analytics SET data_state = 'all' "
        "WHERE integration_id = $1 AND metric_date = $2",
        prop.integration_id,
        old,
    )
    fake.requests.clear()

    report = await _pull(worker_db, fake, prop)

    assert report.days_written == 1
    assert fake.detail_days() == [old.isoformat()]
    assert _states(await stored(migrated, prop.integration_id))[old] == {"final"}


async def test_a_property_whose_final_data_stopped_pulls_only_the_last_seven_days(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fake.final_through = today() - timedelta(days=40)
    fill(fake, SITE, days=3)
    for back in (20, 1):
        fake.set_day(SITE, today() - timedelta(days=back), crm_rows())

    report = await _pull(worker_db, fake, prop)

    assert report.fresh_days == 1
    probes = [
        body
        for _, body in fake.requests
        if body["dimensions"] == ["date"] and body["dataState"] == "all"
    ]
    assert [(body["startDate"], body["endDate"]) for body in probes] == [
        ((today() - timedelta(days=6)).isoformat(), today().isoformat())
    ]
    fresh = {row[0] for row in await stored(migrated, prop.integration_id) if row[9] == "all"}
    assert fresh == {today() - timedelta(days=1)}


async def test_fresh_days_wait_while_the_first_import_is_unfinished(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=40)
    fake.set_day(SITE, fake.final_through + timedelta(days=1), crm_rows())
    ticks = itertools.count()

    first = await _pull(
        worker_db, fake, prop, monotonic=lambda: float(next(ticks)), budget=timedelta(seconds=32)
    )

    assert first.more is True
    assert first.fresh_days == 0
    assert [body for _, body in fake.requests if body["dataState"] == "all"] == []

    second = await _pull(worker_db, fake, prop)

    assert (second.more, second.fresh_days) == (False, 1)


async def test_writing_a_fresh_day_over_final_rows_fails_instead_of_replacing_them(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    days = fill(fake, SITE, days=3)
    await _pull(worker_db, fake, prop)
    day = days[-1]
    # the same key as a stored final row: query "crm software", USA, desktop
    rows, _ = day_rows(
        [AnalyticsRow((day.isoformat(), "crm software", "usa", "DESKTOP"), 1, 2, 3.0)], day
    )

    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await load_integration(db, prop.workspace_id, prop.integration_id)
    assert facts is not None
    with pytest.raises(IntegrityError):
        async with workspace_transaction(worker_db, prop.workspace_id) as db:
            await replace_day(db, facts, day, rows, data_state="all")

    assert _states(await stored(migrated, prop.integration_id))[day] == {"final"}


async def test_fresh_days_lists_the_days_that_are_not_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=5)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows())
    await _pull(worker_db, fake, prop)

    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await load_integration(db, prop.workspace_id, prop.integration_id)
        assert facts is not None
        assert await fresh_days(db, facts) == {day}


async def test_page_totals_of_a_fresh_day_are_fresh_and_replaced_once_the_day_is_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    await url_id(migrated, PRICING)
    fill(fake, SITE, days=40)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    fake.set_page_day(SITE, day, [(PRICING, 4, 40)])
    sql = (
        "SELECT data_state, clicks FROM fp.gsc_page_daily "
        "WHERE integration_id = $1 AND metric_date = $2"
    )

    await sync_integration(
        sync_context(worker_db, fake, page_totals=True), prop.workspace_id, prop.integration_id
    )
    rows = await fetch(migrated, sql, prop.integration_id, day)
    assert [(row["data_state"], row["clicks"]) for row in rows] == [("all", 4)]
    asked = [body for body in fake.page_requests() if body["startDate"] == day.isoformat()]
    assert {body["dataState"] for body in asked} == {"all"}

    fake.final_through = day
    fake.set_page_day(SITE, day, [(PRICING, 6, 60)])
    await sync_integration(
        sync_context(worker_db, fake, page_totals=True), prop.workspace_id, prop.integration_id
    )
    rows = await fetch(migrated, sql, prop.integration_id, day)
    assert [(row["data_state"], row["clicks"]) for row in rows] == [("final", 6)]


async def test_a_final_day_already_stored_inside_the_fresh_range_is_skipped_without_error(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=10)
    await _pull(worker_db, fake, prop)
    final_day = fake.final_through
    before = [row for row in await stored(migrated, prop.integration_id) if row[0] == final_day]
    # the final probe now answers one day short, so the stored final day lies in the fresh range
    fake.final_through = final_day - timedelta(days=1)
    fake.set_day(SITE, final_day, [Row("erp", "usa", "DESKTOP", 1, 2)])
    fake.first_incomplete = final_day

    report = await _pull(worker_db, fake, prop)

    assert report.outcome is Outcome.DONE
    after = [row for row in await stored(migrated, prop.integration_id) if row[0] == final_day]
    assert after == before
    assert {row[9] for row in after} == {"final"}


async def test_a_final_page_day_already_stored_inside_the_fresh_range_is_skipped_without_error(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    await url_id(migrated, PRICING)
    fill(fake, SITE, days=40)
    final_day = fake.final_through
    fake.set_page_day(SITE, final_day, [(PRICING, 6, 60)])
    sql = (
        "SELECT data_state, clicks FROM fp.gsc_page_daily "
        "WHERE integration_id = $1 AND metric_date = $2"
    )
    context = sync_context(worker_db, fake, page_totals=True)
    await sync_integration(context, prop.workspace_id, prop.integration_id)
    first = await fetch(migrated, sql, prop.integration_id, final_day)
    assert [(row["data_state"], row["clicks"]) for row in first] == [("final", 6)]
    fake.final_through = final_day - timedelta(days=1)
    fake.set_page_day(SITE, final_day, [(PRICING, 1, 2)])
    fake.first_incomplete = final_day

    report = await sync_integration(context, prop.workspace_id, prop.integration_id)

    assert report.outcome is Outcome.DONE
    rows = await fetch(migrated, sql, prop.integration_id, final_day)
    assert [(row["data_state"], row["clicks"]) for row in rows] == [("final", 6)]
