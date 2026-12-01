"""Report 2 of the GA4 run: the landing pages (spec 2026-12-01 section 6.2, D18).

A report row carries a landing page as a path (`landingPage`, no query string requested, doc 18
section 7.2). The page is the project's own: `https://{primary domain}{path}`, canonicalised and
looked up by its hash in `core.urls`, as the Search Console page pull does. This module turns
parsed report rows into rows keyed by that hash; `ga4_store.replace_landing` keeps the ones
`core.urls` knows. A value that is not a path (`(not set)`) or that the canonicalizer refuses is
counted and left out. Nothing here reads a clock, a database or the network.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Final

from idraft.extraction.urls import UrlRejectedError, canonicalize

LANDING_DIMENSIONS: Final = ("date", "landingPage", "sessionDefaultChannelGroup")
# One request, never paged, the largest pages first (the request orders by sessions): a cut
# drops the smallest rows, which are the ones least likely to be a known page.
LANDING_ROW_LIMIT: Final = 25_000


@dataclass(frozen=True, slots=True)
class LandingSession:
    """One row of report 2 as the report gave it."""

    day: date
    landing_page: str
    channel_group: str
    sessions: int
    engaged_sessions: int
    key_events: Decimal
    revenue: Decimal


@dataclass(frozen=True, slots=True)
class LandingRow:
    """The sessions of one page on one day in one channel, keyed by the page's URL hash."""

    day: date
    channel_group: str
    url_hash: bytes
    sessions: int
    engaged_sessions: int
    key_events: Decimal
    revenue: Decimal


@dataclass(frozen=True, slots=True)
class LandingRows:
    rows: list[LandingRow]
    # Report values left out: no path, or an address the canonicalizer refuses.
    skipped: int


@dataclass(slots=True)
class _Totals:
    sessions: int = 0
    engaged_sessions: int = 0
    key_events: Decimal = Decimal(0)
    revenue: Decimal = Decimal(0)


def resolve_landing(sessions: Iterable[LandingSession], host: str) -> LandingRows:
    """The rows keyed by URL hash, spellings of one URL added together, in a fixed order."""
    totals: dict[tuple[date, str, bytes], _Totals] = {}
    skipped = 0
    for row in sessions:
        if not row.landing_page.startswith("/"):
            skipped += 1
            continue
        try:
            url_hash = canonicalize(f"https://{host}{row.landing_page}").url_hash
        except (UrlRejectedError, ValueError):
            skipped += 1
            continue
        entry = totals.setdefault((row.day, row.channel_group, url_hash), _Totals())
        entry.sessions += row.sessions
        entry.engaged_sessions += row.engaged_sessions
        entry.key_events += row.key_events
        entry.revenue += row.revenue
    rows = [
        LandingRow(day, channel, url_hash, e.sessions, e.engaged_sessions, e.key_events, e.revenue)
        for (day, channel, url_hash), e in sorted(totals.items(), key=lambda item: item[0])
    ]
    return LandingRows(rows=rows, skipped=skipped)
