"""Whether a person's request to sync a property is still open, and what the screens show about
the property's last and next sync (spec 2026-12-01, decisions D2 to D8).

A request is open while it is later than the end of the last pass. An open request is `pending`
for `PENDING_FOR`; after that the worker did not take it and it is `stalled`, which lets the person
ask again. A property whose first import is not finished is `importing`: the planner already runs
its passes back to back, so there is nothing for a person to ask for (and every pass end would
otherwise read as a cool-down). The route and the read both go by `refresh_of`. Nothing here reads
a clock or a database.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final, Literal

from idraft.domain.ga4_pull import Ga4PullState
from idraft.domain.gsc_pull import PullState

SYNCED_KINDS: Final = frozenset({"gsc", "ga4"})
# A queue handler runs 8 minutes at most (`worker.queues.HANDLER_TIME_LIMIT`).
PENDING_FOR: Final = timedelta(minutes=15)
COOLDOWN: Final = timedelta(minutes=5)

RefreshState = Literal["idle", "pending", "stalled", "failed", "importing"]


@dataclass(frozen=True, slots=True)
class Refresh:
    state: RefreshState
    requested_at: datetime | None
    last_attempt_at: datetime | None
    data_through: date | None
    fresh_through: date | None
    retry_after: datetime | None
    cooldown_until: datetime | None


def unanswered(requested_at: datetime | None, last_attempt_at: datetime | None) -> bool:
    """A person asked and no pass has ended since."""
    return requested_at is not None and (last_attempt_at is None or last_attempt_at < requested_at)


def cooldown_until(last_attempt_at: datetime | None, now: datetime) -> datetime | None:
    """When a new press is accepted again, or None when it already is."""
    if last_attempt_at is None:
        return None
    until = last_attempt_at + COOLDOWN
    return until if until > now else None


def _progress(
    kind: str, backfill_state: Mapping[str, Any] | None
) -> tuple[date | None, datetime | None, bool, date | None]:
    """The last day the property's stored numbers reach, when a failed pass is tried again,
    whether the first import is finished, and the newest fresh day (Search Console only: a day
    after the last final day that Google may still change)."""
    if kind == "gsc":
        gsc = PullState.read(backfill_state)
        fresh = (
            gsc.fresh_through
            if gsc.window_end is not None
            and gsc.fresh_through is not None
            and gsc.fresh_through > gsc.window_end
            else None
        )
        return gsc.window_end, gsc.retry_after, gsc.complete, fresh
    ga4 = Ga4PullState.read(backfill_state)
    return ga4.through, ga4.retry_at, ga4.complete, None


def refresh_of(
    *,
    kind: str,
    backfill_state: Mapping[str, Any] | None,
    last_error: str | None,
    requested_at: datetime | None,
    last_attempt_at: datetime | None,
    now: datetime,
) -> Refresh | None:
    """The refresh block of a property; None for a kind that has no sync."""
    if kind not in SYNCED_KINDS:
        return None
    through, retry, complete, fresh = _progress(kind, backfill_state)
    state: RefreshState
    if requested_at is not None and unanswered(requested_at, last_attempt_at):
        state = "pending" if now - requested_at < PENDING_FOR else "stalled"
    elif last_error is not None:
        state = "failed"
    elif not complete:
        state = "importing"
    else:
        state = "idle"
    return Refresh(
        state=state,
        requested_at=requested_at,
        last_attempt_at=last_attempt_at,
        data_through=through,
        fresh_through=fresh,
        retry_after=retry,
        cooldown_until=cooldown_until(last_attempt_at, now),
    )
