"""The numbers of every GA4 channel, summed to the rows `fp.ga4_traffic_daily` holds (GA4 all
traffic, spec 2026-12-01 section 6.2). Report 1 has a manual source that the table does not, so
rows that differ only by it are added together here, in Python, where the sums can be range
checked before the insert. Nothing here reads a clock or a database."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from idraft.domain.ai_referrals import SessionRow


@dataclass(frozen=True, slots=True)
class TrafficRow:
    """One day of one channel, source and medium, over all pages."""

    day: date
    channel_group: str
    source: str
    medium: str
    sessions: int
    engaged_sessions: int
    key_events: Decimal
    revenue: Decimal


@dataclass(slots=True)
class _Totals:
    sessions: int = 0
    engaged_sessions: int = 0
    key_events: Decimal = Decimal(0)
    revenue: Decimal = Decimal(0)


type _Key = tuple[date, str, str, str]


def traffic_totals(rows: Iterable[SessionRow]) -> list[TrafficRow]:
    """The rows summed per day, channel, source and medium, in a fixed order. A row is read as
    the report gave it: its numbers are checked by the pull before they reach here."""
    totals: dict[_Key, _Totals] = {}
    for row in rows:
        entry = totals.setdefault((row.day, row.channel_group, row.source, row.medium), _Totals())
        entry.sessions += row.sessions
        entry.engaged_sessions += row.engaged_sessions
        entry.key_events += row.key_events
        entry.revenue += row.revenue
    return [
        TrafficRow(
            day, channel, source, medium, e.sessions, e.engaged_sessions, e.key_events, e.revenue
        )
        for (day, channel, source, medium), e in sorted(totals.items(), key=lambda item: item[0])
    ]


def data_state_of(day: date, *, today: date) -> Literal["final", "partial"]:
    """`partial` for the property's current day, which GA4 may still change; else `final`."""
    return "partial" if day >= today else "final"
