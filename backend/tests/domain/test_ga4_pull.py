"""Where the GA4 pull of a property has got to, and which days the next run asks for
(docs/18 section 7.2)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from idraft.domain.ga4_pull import (
    FIRST_PULL_DAYS,
    READABLE_VERSIONS,
    TRAILING_DAYS,
    VERSION,
    Ga4PullState,
    known_zone,
    property_today,
)

TODAY = date(2026, 11, 26)
YESTERDAY = date(2026, 11, 25)
NOW = datetime(2026, 11, 26, 14, 0, tzinfo=UTC)
FIRST_DAY = date(2026, 8, 28)


def test_the_first_run_pulls_ninety_final_days_and_today() -> None:
    start, end = Ga4PullState().window(TODAY)

    # the report ends today, which may still change; the last final day is yesterday
    assert end == TODAY
    assert (YESTERDAY - start).days + 1 == FIRST_PULL_DAYS == 90


def test_a_run_that_has_not_finished_a_pull_asks_for_ninety_days_again() -> None:
    failed_first = Ga4PullState().failed(NOW)

    assert failed_first.window(TODAY) == Ga4PullState().window(TODAY)


def test_a_complete_state_without_a_day_is_a_pull_not_begun() -> None:
    assert Ga4PullState(complete=True, through=None).window(TODAY) == Ga4PullState().window(TODAY)


def test_a_complete_state_without_traffic_asks_for_ninety_days_again() -> None:
    # a state of before all traffic was stored: complete, through a day, no `traffic_since`
    old = Ga4PullState(through=YESTERDAY, since=FIRST_DAY, complete=True)

    assert old.window(TODAY) == Ga4PullState().window(TODAY)


def test_a_later_run_pulls_the_trailing_three_final_days_and_today() -> None:
    state = Ga4PullState().succeeded(YESTERDAY - timedelta(days=1), first_day=FIRST_DAY)

    start, end = state.window(TODAY)

    assert end == TODAY
    assert (YESTERDAY - start).days + 1 == TRAILING_DAYS == 3


def test_a_run_after_a_gap_starts_where_the_last_one_ended_and_not_later() -> None:
    state = Ga4PullState().succeeded(YESTERDAY - timedelta(days=10), first_day=FIRST_DAY)

    start, end = state.window(TODAY)

    # the last day that was pulled is read again, since GA4 restates it
    assert start == YESTERDAY - timedelta(days=11)
    assert end == TODAY


def test_a_gap_longer_than_the_first_pull_is_cut_to_the_first_pull() -> None:
    state = Ga4PullState().succeeded(YESTERDAY - timedelta(days=200), first_day=FIRST_DAY)

    assert state.window(TODAY) == Ga4PullState().window(TODAY)


def test_succeeding_clears_the_failures_and_keeps_the_day() -> None:
    state = Ga4PullState().failed(NOW).failed(NOW).succeeded(YESTERDAY)

    assert state == Ga4PullState(through=YESTERDAY, complete=True)


def test_a_failure_keeps_the_day_and_the_wait_grows_to_a_cap() -> None:
    state = Ga4PullState().succeeded(YESTERDAY)
    waits: list[timedelta] = []
    for _ in range(5):
        state = state.failed(NOW)
        assert state.retry_at is not None
        waits.append(state.retry_at - NOW)

    assert [wait.total_seconds() / 60 for wait in waits] == [15, 30, 60, 60, 60]
    assert (state.through, state.complete, state.failures) == (YESTERDAY, True, 5)


def test_a_retry_is_due_once_its_wait_is_over() -> None:
    state = Ga4PullState().failed(NOW)

    assert not state.retry_due(NOW)
    assert not state.retry_due(NOW + timedelta(minutes=14))
    assert state.retry_due(NOW + timedelta(minutes=15))
    assert Ga4PullState().retry_due(NOW)


def test_the_state_is_written_under_its_own_key_and_other_keys_stay() -> None:
    state = (
        Ga4PullState()
        .failed(NOW)
        .succeeded(YESTERDAY, first_day=FIRST_DAY, landing_through=YESTERDAY)
        .with_time_zone("Europe/Berlin")
        .failed(NOW)
    )

    written = state.write({"gsc": {"version": 2}, "other": 1})

    assert written["gsc"] == {"version": 2}
    assert written["other"] == 1
    assert written["ga4"] == {
        "version": VERSION,
        "through": "2026-11-25",
        "since": "2026-08-28",
        "complete": True,
        "failures": 1,
        "retry_at": (NOW + timedelta(minutes=15)).isoformat(),
        "traffic_since": "2026-08-28",
        "landing_through": "2026-11-25",
        "time_zone": "Europe/Berlin",
    }
    assert Ga4PullState.read(written) == state


def test_the_first_pull_records_its_first_day_and_later_runs_never_move_it() -> None:
    first = Ga4PullState().succeeded(YESTERDAY, first_day=FIRST_DAY)
    later = first.succeeded(TODAY, first_day=TODAY - timedelta(days=3))
    after_failure = later.failed(NOW).succeeded(TODAY, first_day=TODAY - timedelta(days=3))

    assert first.since == later.since == after_failure.since == FIRST_DAY
    assert first.traffic_since == later.traffic_since == after_failure.traffic_since == FIRST_DAY
    assert Ga4PullState.read(first.write(None)).since == FIRST_DAY


def test_a_state_of_version_one_is_kept_and_its_traffic_is_not_begun() -> None:
    old = Ga4PullState.read(
        {"ga4": {"version": 1, "through": "2026-11-24", "since": "2026-08-28", "complete": True}}
    )

    assert (old.through, old.since, old.complete) == (date(2026, 11, 24), FIRST_DAY, True)
    assert (old.traffic_since, old.landing_through, old.time_zone) == (None, None, None)
    assert READABLE_VERSIONS == (1, VERSION)
    assert VERSION == 2
    # the re-pull stores the traffic from its first day and leaves the AI first day where it was
    again = old.succeeded(YESTERDAY, first_day=YESTERDAY - timedelta(days=89))
    assert again.since == FIRST_DAY
    assert again.traffic_since == YESTERDAY - timedelta(days=89)
    assert Ga4PullState.read(again.write(None)).traffic_since == again.traffic_since


def test_a_landing_day_is_kept_until_a_run_stores_a_newer_one() -> None:
    state = Ga4PullState().succeeded(YESTERDAY, first_day=FIRST_DAY, landing_through=YESTERDAY)

    skipped = state.succeeded(TODAY, first_day=FIRST_DAY)
    stored = skipped.succeeded(TODAY, first_day=FIRST_DAY, landing_through=TODAY)

    assert skipped.landing_through == YESTERDAY
    assert stored.landing_through == TODAY


def test_a_failed_first_pull_records_nothing_and_the_next_one_does() -> None:
    state = Ga4PullState().failed(NOW)

    assert state.since is None
    assert state.succeeded(YESTERDAY, first_day=date(2026, 8, 28)).since == date(2026, 8, 28)


def test_a_complete_state_without_a_first_day_stays_without_one() -> None:
    legacy = Ga4PullState.read(
        {"ga4": {"version": VERSION, "through": "2026-11-24", "complete": True}}
    )

    assert legacy.since is None
    assert legacy.succeeded(YESTERDAY, first_day=YESTERDAY - timedelta(days=2)).since is None


def test_a_state_that_is_missing_of_another_version_or_unreadable_is_a_pull_not_begun() -> None:
    cases: list[dict[str, Any] | None] = [
        None,
        {},
        {"gsc": {"version": 2}},
        {"ga4": "complete"},
        {"ga4": {"version": VERSION + 1, "through": "2026-11-25", "complete": True}},
        {"ga4": {"version": 0, "through": "2026-11-25", "complete": True}},
        {"ga4": {"through": "2026-11-25", "complete": True}},
    ]

    for backfill_state in cases:
        assert Ga4PullState.read(backfill_state) == Ga4PullState()


@pytest.mark.parametrize(
    ("found", "expected"),
    [
        ({"through": "not a day", "complete": True}, Ga4PullState(complete=True)),
        ({"through": 20261125, "complete": "yes"}, Ga4PullState()),
        ({"failures": -3, "retry_at": "tomorrow"}, Ga4PullState()),
        ({"failures": True}, Ga4PullState()),
        ({"since": "last spring"}, Ga4PullState()),
        ({"traffic_since": "last spring", "landing_through": 5}, Ga4PullState()),
        ({"time_zone": "Mars/Olympus"}, Ga4PullState()),
        ({"time_zone": "../etc/passwd"}, Ga4PullState()),
        ({"time_zone": 3}, Ga4PullState()),
        ({"time_zone": "Asia/Tokyo"}, Ga4PullState(time_zone="Asia/Tokyo")),
    ],
)
def test_a_field_that_is_not_what_was_written_reads_as_not_set(
    found: dict[str, Any], expected: Ga4PullState
) -> None:
    assert Ga4PullState.read({"ga4": {"version": VERSION, **found}}) == expected


def test_a_retry_time_without_a_zone_is_read_as_utc() -> None:
    state = Ga4PullState.read(
        {"ga4": {"version": VERSION, "failures": 1, "retry_at": "2026-11-26T14:15:00"}}
    )

    assert state.retry_at == datetime(2026, 11, 26, 14, 15, tzinfo=UTC)


def test_the_property_day_follows_its_zone_and_is_pacific_until_it_is_known() -> None:
    now = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)

    assert property_today(now, None) == date(2026, 12, 1)  # 04:00 in Los Angeles
    assert property_today(now, "Pacific/Kiritimati") == date(2026, 12, 2)  # 02:00 the next day
    assert property_today(now, "Pacific/Pago_Pago") == date(2026, 12, 1)  # 01:00 the same day
    assert property_today(datetime(2026, 12, 1, 3, 0, tzinfo=UTC), None) == date(2026, 11, 30)


def test_a_zone_name_is_kept_only_when_it_is_one() -> None:
    assert known_zone("Asia/Tokyo") == "Asia/Tokyo"
    assert known_zone("Mars/Olympus") is None
    assert known_zone("") is None
