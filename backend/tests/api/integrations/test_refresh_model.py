"""Whether a request to sync is open, and what a property's refresh block says."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from idraft.api.integrations.refresh import (
    COOLDOWN,
    PENDING_FOR,
    cooldown_until,
    refresh_of,
    unanswered,
)
from idraft.domain.ga4_pull import Ga4PullState
from idraft.domain.gsc_pull import PullState

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
# A property whose first import is done: without this its state is `importing`.
SYNCED: dict[str, dict[str, object]] = {
    "gsc": PullState(recent_done=True, complete=True).write({}),
    "ga4": Ga4PullState(complete=True).write({}),
}


def _of(kind: str = "gsc", **changes: object):  # type: ignore[no-untyped-def]
    values: dict[str, object] = {
        "kind": kind,
        "backfill_state": SYNCED.get(kind, {}),
        "last_error": None,
        "requested_at": None,
        "last_attempt_at": None,
        "now": NOW,
    }
    return refresh_of(**(values | changes))  # type: ignore[arg-type]


def test_a_request_is_open_until_a_pass_ends_after_it() -> None:
    asked = NOW - timedelta(minutes=1)
    assert unanswered(None, None) is False
    assert unanswered(asked, None) is True
    assert unanswered(asked, asked - timedelta(seconds=1)) is True
    assert unanswered(asked, asked + timedelta(seconds=1)) is False


def test_a_kind_that_is_not_synced_has_no_refresh() -> None:
    assert _of("cloudflare") is None


def test_a_property_nobody_asked_about_is_idle() -> None:
    found = _of()
    assert found is not None
    assert (found.state, found.requested_at, found.cooldown_until) == ("idle", None, None)


def test_an_open_request_is_pending_then_stalled() -> None:
    fresh = _of(requested_at=NOW - PENDING_FOR + timedelta(seconds=1))
    old = _of(requested_at=NOW - PENDING_FOR)
    assert fresh is not None
    assert fresh.state == "pending"
    assert old is not None
    assert old.state == "stalled"


def test_an_answered_request_with_an_error_is_failed() -> None:
    asked = NOW - timedelta(minutes=10)
    found = _of(
        requested_at=asked, last_attempt_at=asked + timedelta(minutes=1), last_error="quota"
    )
    assert found is not None
    assert found.state == "failed"


def test_pending_wins_over_an_older_error() -> None:
    found = _of(requested_at=NOW - timedelta(seconds=30), last_error="quota")
    assert found is not None
    assert found.state == "pending"


def test_a_first_import_that_is_still_running_is_importing() -> None:
    for kind in ("gsc", "ga4"):
        found = _of(kind, backfill_state={})
        assert found is not None
        assert found.state == "importing"


def test_a_first_import_that_failed_is_failed_so_a_person_can_ask_again() -> None:
    found = _of(backfill_state={}, last_error="quota")
    assert found is not None
    assert found.state == "failed"


def test_the_cooldown_ends_five_minutes_after_the_last_pass() -> None:
    ended = NOW - timedelta(minutes=2)
    assert cooldown_until(None, NOW) is None
    assert cooldown_until(ended, NOW) == ended + COOLDOWN
    assert cooldown_until(NOW - COOLDOWN, NOW) is None


def test_data_through_and_retry_come_from_each_products_state() -> None:
    gsc_wait = NOW + timedelta(minutes=15)
    ga4_wait = NOW + timedelta(minutes=45)
    gsc_state = PullState(
        recent_done=True, complete=True, window_end=date(2026, 11, 28), retry_after=gsc_wait
    )
    ga4_state = Ga4PullState(through=date(2026, 11, 30), complete=True, retry_at=ga4_wait)

    gsc = _of("gsc", backfill_state=gsc_state.write({}))
    ga4 = _of("ga4", backfill_state=ga4_state.write({}))

    assert gsc is not None

    assert (gsc.data_through, gsc.retry_after) == (date(2026, 11, 28), gsc_wait)
    assert ga4 is not None
    assert (ga4.data_through, ga4.retry_after) == (date(2026, 11, 30), ga4_wait)


def test_fresh_through_is_the_newest_day_after_the_final_one_for_search_console_only() -> None:
    state = PullState(
        recent_done=True,
        complete=True,
        window_end=date(2026, 11, 28),
        fresh_through=date(2026, 11, 30),
    )
    ga4_state = Ga4PullState(through=date(2026, 11, 30), complete=True)

    gsc = _of("gsc", backfill_state=state.write({}))
    ga4 = _of("ga4", backfill_state=ga4_state.write({}))

    assert gsc is not None
    assert ga4 is not None
    assert (gsc.data_through, gsc.fresh_through) == (date(2026, 11, 28), date(2026, 11, 30))
    assert ga4.fresh_through is None


def test_a_fresh_day_that_is_not_after_the_final_day_is_not_reported() -> None:
    caught_up = PullState(
        recent_done=True,
        complete=True,
        window_end=date(2026, 11, 30),
        fresh_through=date(2026, 11, 29),
    )
    none = PullState(recent_done=True, complete=True, window_end=date(2026, 11, 30))

    for state in (caught_up, none):
        found = _of("gsc", backfill_state=state.write({}))
        assert found is not None
        assert found.fresh_through is None
