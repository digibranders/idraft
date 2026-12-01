"""What the GA4 pull stores for every channel, for the property's current day and for the pages a
project knows (GA4 all traffic, spec 2026-12-01 section 6.2)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors import ga4_store, gsc_store
from idraft.collectors.ga4_landing import LANDING_DIMENSIONS, LANDING_ROW_LIMIT, LandingRow
from idraft.collectors.ga4_sync import HOURLY_TOKENS, SyncReport, sync_integration
from idraft.collectors.gsc_sync import Outcome
from idraft.db.engine import workspace_transaction
from idraft.domain.ga4_pull import FIRST_PULL_DAYS, Ga4PullState
from tests.api.auth.support import execute
from tests.collectors.ga4_support import (
    ai_day,
    ga4_context,
    ga4_row,
    known_page,
    landing_row,
    reports,
    serve,
    stored,
    stored_traffic,
    yesterday,
)
from tests.collectors.gsc_support import GA4_PROPERTY, integration_row, make_property, today
from tests.conftest import PostgresServer
from tests.providers.google.fake_google import FakeGoogle

type Sessions = async_sessionmaker[AsyncSession]
REDIRECT = "https://app.example.com/api/v1/oauth/google/callback"
PROPERTY_URL = f"/v1beta/{GA4_PROPERTY}"


@pytest.fixture
def fake() -> FakeGoogle:
    return FakeGoogle(REDIRECT)


async def _pull(sessions: Sessions, fake: FakeGoogle, prop: Any, **changes: Any) -> SyncReport:
    return await sync_integration(
        ga4_context(sessions, fake, **changes), prop.workspace_id, prop.integration_id
    )


def _state(row: dict[str, Any]) -> Ga4PullState:
    return Ga4PullState.read(row["backfill_state"])


def _property_reads(fake: FakeGoogle) -> int:
    return len([call for call in fake.calls if call.url.endswith(PROPERTY_URL)])


async def test_every_channel_is_stored_summed_to_day_channel_source_and_medium(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    (day,) = serve(fake, GA4_PROPERTY, 1)

    report = await _pull(worker_db, fake, prop)

    assert report.outcome is Outcome.DONE
    assert await stored_traffic(migrated, prop.integration_id) == [
        (
            day,
            "AI Assistant",
            "chatgpt.com",
            "referral",
            0,
            10,
            7,
            Decimal(2),
            Decimal("19.99"),
            "final",
        ),
        (day, "AI Assistant", "claude", "ai-assistant", 0, 3, 2, Decimal(0), Decimal(0), "final"),
        # the two (direct) rows differ only by their manual source and are one row
        (day, "Direct", "(direct)", "(none)", 0, 302, 201, Decimal(0), Decimal(0), "final"),
        (day, "Organic Search", "google", "organic", 0, 500, 400, Decimal(9), Decimal(90), "final"),
        (day, "Referral", "perplexity.ai", "referral", 0, 4, 3, Decimal(1), Decimal(0), "final"),
    ]
    # the AI tables are as they were: both classifiers, and no traffic of search or direct in them
    assert {row[3] for row in await stored(migrated, prop.integration_id)} == {
        "chatgpt.com",
        "claude",
        "chatgpt",
        "perplexity",
    }


async def test_the_current_day_is_stored_partial_and_stays_out_of_the_ai_numbers(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    serve(fake, GA4_PROPERTY, 5)
    fake.ga4_rows[GA4_PROPERTY] += ai_day(today(), 100)

    await _pull(worker_db, fake, prop)

    (body,) = reports(fake)
    assert body["dateRanges"][0]["endDate"] == today().isoformat()
    rows = await stored_traffic(migrated, prop.integration_id)
    assert {row[9] for row in rows if row[0] == today()} == {"partial"}
    assert {row[9] for row in rows if row[0] < today()} == {"final"}
    assert max(row[0] for row in await stored(migrated, prop.integration_id)) == yesterday()
    row = await integration_row(migrated, prop.integration_id)
    # `through` is the last final day, so the sync control and the AI card keep their meaning
    assert _state(row).through == yesterday()


async def test_the_run_ends_on_the_property_day_when_its_time_zone_is_known(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    fake.ga4_time_zone[GA4_PROPERTY] = "Pacific/Kiritimati"
    now = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)  # December 2 at 02:00 in Kiritimati
    serve(fake, GA4_PROPERTY, 3, through=date(2026, 12, 1))
    fake.ga4_rows[GA4_PROPERTY] += ai_day(date(2026, 12, 2))

    await _pull(worker_db, fake, prop, now=lambda: now)

    (body,) = reports(fake)
    assert body["dateRanges"][0]["endDate"] == "2026-12-02"
    rows = await stored_traffic(migrated, prop.integration_id)
    assert {row[9] for row in rows if row[0] == date(2026, 12, 2)} == {"partial"}
    assert {row[9] for row in rows if row[0] == date(2026, 12, 1)} == {"final"}
    state = _state(await integration_row(migrated, prop.integration_id))
    assert (state.time_zone, state.through) == ("Pacific/Kiritimati", date(2026, 12, 1))


async def test_the_time_zone_is_read_once_and_kept(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    fake.ga4_time_zone[GA4_PROPERTY] = "Europe/Berlin"
    serve(fake, GA4_PROPERTY, 5)

    await _pull(worker_db, fake, prop)
    await _pull(worker_db, fake, prop)

    assert _property_reads(fake) == 1
    assert _state(await integration_row(migrated, prop.integration_id)).time_zone == "Europe/Berlin"


@pytest.mark.parametrize("status", [403, 404, 429, 500])
async def test_a_property_read_that_fails_never_fails_the_run_and_the_day_is_pacific(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle, status: int
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    fake.ga4_property_status = status
    serve(fake, GA4_PROPERTY, 5)

    report = await _pull(worker_db, fake, prop)

    assert (report.outcome, report.error) == (Outcome.DONE, None)
    (body,) = reports(fake)
    assert body["dateRanges"][0]["endDate"] == today().isoformat()
    # nothing is remembered about the failure: the next run asks again
    assert _state(await integration_row(migrated, prop.integration_id)).time_zone is None


async def test_a_zone_name_that_is_not_one_is_not_kept(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    fake.ga4_time_zone[GA4_PROPERTY] = "Mars/Olympus"
    serve(fake, GA4_PROPERTY, 5)

    report = await _pull(worker_db, fake, prop)

    assert report.outcome is Outcome.DONE
    assert _state(await integration_row(migrated, prop.integration_id)).time_zone is None


async def test_a_state_of_version_one_pulls_ninety_days_once_and_keeps_its_ai_first_day(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    first_ai_day = yesterday() - timedelta(days=200)
    old = {
        "ga4": {
            "version": 1,
            "through": yesterday().isoformat(),
            "since": first_ai_day.isoformat(),
            "complete": True,
            "failures": 0,
            "retry_at": None,
        }
    }
    await execute(
        migrated,
        "UPDATE fp.integrations SET backfill_state = $2::jsonb WHERE id = $1",
        prop.integration_id,
        json.dumps(old),
    )
    days = serve(fake, GA4_PROPERTY, FIRST_PULL_DAYS)

    await _pull(worker_db, fake, prop)

    (body,) = reports(fake)
    assert body["dateRanges"][0]["startDate"] == days[0].isoformat()
    state = _state(await integration_row(migrated, prop.integration_id))
    assert (state.since, state.traffic_since) == (first_ai_day, days[0])
    assert state.complete is True
    # the next run is the short one
    await _pull(worker_db, fake, prop)
    assert (
        reports(fake)[-1]["dateRanges"][0]["startDate"]
        == (yesterday() - timedelta(days=2)).isoformat()
    )


async def test_a_run_that_stops_part_way_stores_no_traffic_either(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    serve(fake, GA4_PROPERTY, 10)
    fake.ga4_tokens_remaining = HOURLY_TOKENS * 3 // 10 - 1

    report = await _pull(worker_db, fake, prop, page_size=15)

    assert (report.outcome, report.error) == (Outcome.FAILED, "quota_exceeded")
    assert await stored_traffic(migrated, prop.integration_id) == []
    assert await stored(migrated, prop.integration_id) == []


async def test_a_traffic_row_outside_the_window_is_refused_and_nothing_changes(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    days = serve(fake, GA4_PROPERTY, 3)
    await _pull(worker_db, fake, prop)
    before = await stored_traffic(migrated, prop.integration_id)
    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await gsc_store.load_integration(db, prop.workspace_id, prop.integration_id, "ga4")
    assert facts is not None
    outside = LandingRow(
        day=days[0] - timedelta(days=1),
        channel_group="Direct",
        url_hash=b"\x01" * 32,
        sessions=1,
        engaged_sessions=1,
        key_events=Decimal(0),
        revenue=Decimal(0),
    )

    with pytest.raises(ValueError, match="outside the window"):
        async with workspace_transaction(worker_db, prop.workspace_id) as db:
            await ga4_store.replace_landing(db, facts, days[0], days[-1], [outside], today=today())

    assert await stored_traffic(migrated, prop.integration_id) == before


async def test_a_project_without_a_website_asks_for_no_landing_report(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    serve(fake, GA4_PROPERTY, 3)

    report = await _pull(worker_db, fake, prop)

    assert (report.outcome, report.calls) == (Outcome.DONE, 1)
    assert len(reports(fake)) == 1
    assert _state(await integration_row(migrated, prop.integration_id)).landing_through is None


async def test_pages_the_project_knows_are_stored_and_the_others_are_dropped(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    pricing = await known_page(migrated, prop.project_id, "/pricing")
    (day,) = serve(fake, GA4_PROPERTY, 1)
    fake.ga4_landing_rows[GA4_PROPERTY] = [
        landing_row(day, "/pricing", "Organic Search", 7, 5, "1", "20.50"),
        landing_row(day, "/pricing", "Direct", 2, 1),
        landing_row(day, "/not-a-known-page", "Organic Search", 90, 80),
        landing_row(day, "(not set)", "Direct", 4, 2),
    ]

    report = await _pull(worker_db, fake, prop)

    assert (report.outcome, report.calls) == (Outcome.DONE, 2)
    first, second = reports(fake)
    assert [d["name"] for d in first["dimensions"]] != list(LANDING_DIMENSIONS)
    assert [d["name"] for d in second["dimensions"]] == list(LANDING_DIMENSIONS)
    assert second["limit"] == str(LANDING_ROW_LIMIT)
    assert second["orderBys"] == [{"metric": {"metricName": "sessions"}, "desc": True}]
    pages = [row for row in await stored_traffic(migrated, prop.integration_id) if row[4] != 0]
    assert pages == [
        (day, "Direct", "", "", pricing, 2, 1, Decimal(0), Decimal(0), "final"),
        (day, "Organic Search", "", "", pricing, 7, 5, Decimal(1), Decimal("20.50"), "final"),
    ]
    assert _state(await integration_row(migrated, prop.integration_id)).landing_through == day


async def test_landing_rows_of_the_current_day_are_partial(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    pricing = await known_page(migrated, prop.project_id, "/pricing")
    serve(fake, GA4_PROPERTY, 2)
    fake.ga4_landing_rows[GA4_PROPERTY] = [
        landing_row(today(), "/pricing", "Direct", 3, 2),
        landing_row(yesterday(), "/pricing", "Direct", 5, 4),
    ]

    await _pull(worker_db, fake, prop)

    pages = [
        row for row in await stored_traffic(migrated, prop.integration_id) if row[4] == pricing
    ]
    assert [(row[0], row[9]) for row in pages] == [(yesterday(), "final"), (today(), "partial")]


async def test_a_landing_report_that_cannot_be_read_leaves_the_pages_and_the_run_alone(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    pricing = await known_page(migrated, prop.project_id, "/pricing")
    (day,) = serve(fake, GA4_PROPERTY, 1)
    fake.ga4_landing_rows[GA4_PROPERTY] = [landing_row(day, "/pricing", "Direct", 5, 4)]
    await _pull(worker_db, fake, prop)
    pages = [row for row in await stored_traffic(migrated, prop.integration_id) if row[4] != 0]
    assert len(pages) == 1

    for status in (429, 503, 400):
        fake.ga4_landing_status = status
        report = await _pull(worker_db, fake, prop)
        assert (report.outcome, report.error) == (Outcome.DONE, None)

    after = [row for row in await stored_traffic(migrated, prop.integration_id) if row[4] != 0]
    assert after == pages
    assert pages[0][4] == pricing
    # the all-pages numbers were replaced by the later runs and the run counts as a success
    row = await integration_row(migrated, prop.integration_id)
    assert (row["status"], row["last_error"]) == ("active", None)
    assert _state(row).landing_through == day


async def test_a_property_with_little_quota_left_is_not_asked_for_the_landing_report(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    await known_page(migrated, prop.project_id, "/pricing")
    (day,) = serve(fake, GA4_PROPERTY, 1)
    fake.ga4_landing_rows[GA4_PROPERTY] = [landing_row(day, "/pricing", "Direct", 5, 4)]
    fake.ga4_tokens_remaining = HOURLY_TOKENS * 3 // 10 - 1

    report = await _pull(worker_db, fake, prop)

    # one page of report 1 needs no more quota, and report 2 is a second request that does
    assert (report.outcome, report.calls) == (Outcome.DONE, 1)
    assert len(reports(fake)) == 1
    assert [row for row in await stored_traffic(migrated, prop.integration_id) if row[4] != 0] == []
    assert len(await stored_traffic(migrated, prop.integration_id)) == 5


async def test_a_run_out_of_time_after_the_first_report_skips_the_landing_report(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    await known_page(migrated, prop.project_id, "/pricing")
    (day,) = serve(fake, GA4_PROPERTY, 1)
    fake.ga4_landing_rows[GA4_PROPERTY] = [landing_row(day, "/pricing", "Direct", 5, 4)]
    # the clock is read at the run's start, the zone lookup, the first report, then the second
    clock = iter([0.0, 0.0, 0.0, 1_000.0, 1_000.0, 1_000.0])

    report = await _pull(worker_db, fake, prop, monotonic=lambda: next(clock))

    assert (report.outcome, report.calls) == (Outcome.DONE, 1)
    assert len(reports(fake)) == 1


async def test_a_landing_value_that_is_not_what_the_api_documents_is_a_skipped_report(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    prop = await make_property(migrated, fake, kind="ga4")
    await known_page(migrated, prop.project_id, "/pricing")
    (day,) = serve(fake, GA4_PROPERTY, 1)
    fake.ga4_landing_rows[GA4_PROPERTY] = [
        landing_row(day, "/pricing", "Direct", 5, 4),
        ((day.strftime("%Y%m%d"), "/pricing", "Direct"), ("many", "4", "0", "0")),
    ]

    report = await _pull(worker_db, fake, prop)

    assert (report.outcome, report.error) == (Outcome.DONE, None)
    assert [row for row in await stored_traffic(migrated, prop.integration_id) if row[4] != 0] == []
    assert len(await stored_traffic(migrated, prop.integration_id)) == 5


async def test_the_rows_of_another_workspace_with_the_same_property_are_never_touched(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeGoogle
) -> None:
    mine = await make_property(migrated, fake, kind="ga4")
    theirs = await make_property(migrated, fake, kind="ga4")
    serve(fake, GA4_PROPERTY, 2)
    await _pull(worker_db, fake, theirs)
    before = await stored_traffic(migrated, theirs.integration_id)

    await _pull(worker_db, fake, mine)
    serve(
        fake,
        GA4_PROPERTY,
        2,
        rows=lambda day, back: [ga4_row(day, "x", "y", "(not set)", "Other", 1, 1)],
    )
    await _pull(worker_db, fake, mine)

    assert await stored_traffic(migrated, theirs.integration_id) == before
