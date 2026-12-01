"""Where the GA4 pull of a property has got to, kept in `fp.integrations.backfill_state["ga4"]`
(docs/18 section 7.2), and which days the next run asks for.

The first run reads the last 90 days. Every later run reads the last 3 days again, because GA4
restates recent days; after a gap (the worker was down, the property failed for days) it starts at
the last day it had pulled, so no day between is left out. A run ends today, the property's date,
which may still change (`window`); `through` is always the last FINAL day.

Version 2 (GA4 all traffic) adds `traffic_since` (the first day `fp.ga4_traffic_daily` holds),
`landing_through` (the last final day of the landing page rows) and `time_zone` (the property's,
read once). A version 1 state is still read, with no traffic yet, so the next run pulls its 90
days once more; its `through`, `since` and `complete` keep the AI referral figures as they were.

Nothing here reads a clock or a database.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any, Final
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

VERSION: Final = 2
# Version 1 is the state of before all traffic was stored.
READABLE_VERSIONS: Final = (1, VERSION)
FIRST_PULL_DAYS: Final = 90
TRAILING_DAYS: Final = 3
# A run that failed is tried again by the planner after this long, growing to the last value.
RETRY_MINUTES: Final = (15, 30, 60)
# The date of a property whose time zone is not known (yet), as the pull has always taken it.
PACIFIC: Final = ZoneInfo("America/Los_Angeles")


def _date(value: object) -> date | None:
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError:
            return None
    return None


def _time(value: object) -> datetime | None:
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return None
        return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=UTC)
    return None


def _count(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def known_zone(value: object) -> str | None:
    """`value` when it is a time zone name `ZoneInfo` accepts, else None: what Google answers is
    never trusted to be a name, and a name that cannot be read must not break every later run."""
    if isinstance(value, str) and value:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            return None
        return value
    return None


def property_today(now: datetime, time_zone: str | None) -> date:
    """The date it is now for the property: in its time zone, or in Pacific Time while that is
    not known. `time_zone` is a name `Ga4PullState.read` has already checked."""
    return now.astimezone(PACIFIC if time_zone is None else ZoneInfo(time_zone)).date()


@dataclass(frozen=True, slots=True)
class Ga4PullState:
    # The last FINAL day of the window of the last run that stored its numbers.
    through: date | None = None
    # The first day the first successful pull stored in `fp.ai_referral_daily`; never moved later.
    # Null for a state of before it was kept: it does not say where its numbers begin.
    since: date | None = None
    # A run has stored its window, so later runs need only the trailing days.
    complete: bool = False
    # Runs that ended in an error since the last one that did not.
    failures: int = 0
    retry_at: datetime | None = None
    # The first day `fp.ga4_traffic_daily` holds; null until a run of version 2 stores it.
    traffic_since: date | None = None
    # The last final day whose landing page rows are stored; null when no run stored them.
    landing_through: date | None = None
    # The property's time zone name, read once from the Analytics Admin API.
    time_zone: str | None = None

    @classmethod
    def read(cls, backfill_state: Mapping[str, Any] | None) -> Ga4PullState:
        """The state in an integration's `backfill_state`. Anything that is not a state of a
        readable version reads as a pull not begun: a run replaces its window, so it can start
        over."""
        found = (backfill_state or {}).get("ga4")
        if not isinstance(found, dict) or found.get("version") not in READABLE_VERSIONS:
            return cls()
        return cls(
            through=_date(found.get("through")),
            since=_date(found.get("since")),
            complete=found.get("complete") is True,
            failures=_count(found.get("failures")),
            retry_at=_time(found.get("retry_at")),
            traffic_since=_date(found.get("traffic_since")),
            landing_through=_date(found.get("landing_through")),
            time_zone=known_zone(found.get("time_zone")),
        )

    def write(self, backfill_state: Mapping[str, Any] | None) -> dict[str, Any]:
        """`backfill_state` with this state in place of the old one; other keys are kept."""
        return {
            **(backfill_state or {}),
            "ga4": {
                "version": VERSION,
                "through": None if self.through is None else self.through.isoformat(),
                "since": None if self.since is None else self.since.isoformat(),
                "complete": self.complete,
                "failures": self.failures,
                "retry_at": None if self.retry_at is None else self.retry_at.isoformat(),
                "traffic_since": None
                if self.traffic_since is None
                else self.traffic_since.isoformat(),
                "landing_through": None
                if self.landing_through is None
                else self.landing_through.isoformat(),
                "time_zone": self.time_zone,
            },
        }

    def window(self, today: date) -> tuple[date, date]:
        """The first day and the last day (today) the next run asks for, `today` being the
        property's date; the last final day is the day before. A state without traffic asks for
        the 90 days."""
        final_end = today - timedelta(days=1)
        first = final_end - timedelta(days=FIRST_PULL_DAYS - 1)
        if not self.complete or self.through is None or self.traffic_since is None:
            return first, today
        # Normally `through` is the day before `final_end`, which gives the trailing days; after
        # a gap the run starts one day before the last day it had, since GA4 restates it.
        start = min(final_end - timedelta(days=TRAILING_DAYS - 1), self.through - timedelta(days=1))
        return max(start, first), today

    def succeeded(
        self,
        through: date,
        *,
        first_day: date | None = None,
        landing_through: date | None = None,
    ) -> Ga4PullState:
        """A run stored its window up to the final day `through`; `first_day` is where the window
        began. Only the first successful pull records it, so the day a later run began is never
        taken. `landing_through` is given when the run stored landing page rows; a run that left
        them out keeps the day of the one before."""
        since = first_day if not self.complete else self.since
        traffic_since = self.traffic_since if self.traffic_since is not None else first_day
        return replace(
            self,
            through=through,
            since=since,
            complete=True,
            failures=0,
            retry_at=None,
            traffic_since=traffic_since,
            landing_through=self.landing_through if landing_through is None else landing_through,
        )

    def with_time_zone(self, time_zone: str) -> Ga4PullState:
        return replace(self, time_zone=time_zone)

    def failed(self, now: datetime) -> Ga4PullState:
        failures = self.failures + 1
        minutes = RETRY_MINUTES[min(failures, len(RETRY_MINUTES)) - 1]
        return replace(self, failures=failures, retry_at=now + timedelta(minutes=minutes))

    def retry_due(self, now: datetime) -> bool:
        return self.retry_at is None or self.retry_at <= now
