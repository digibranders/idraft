"""The pure parts of the Search Console numbers beside the Cannibalization rows."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from idraft.api.cannibalization import search_console as console
from idraft.api.keywords.gsc_repository import GscScope
from idraft.domain.page_search import Totals
from idraft.providers.google.client import AnalyticsRow

WINDOW = (date(2026, 11, 3), date(2026, 11, 30))
PAGES = {1: "https://example.com/soc/", 2: "https://example.com/providers"}


def _row(query: str, page: str, clicks: int, impressions: int, position: float) -> AnalyticsRow:
    return AnalyticsRow((query, page), clicks, impressions, position)


def test_the_period_is_the_stored_window_until_the_history_is_complete() -> None:
    integration = uuid.uuid4()

    assert console.period_of(GscScope("pending", integration), 90) is None
    assert console.period_of(GscScope("ok", integration, WINDOW), 90) == WINDOW
    assert console.period_of(GscScope("ok", integration, WINDOW, True), 90) == (
        date(2026, 9, 2),
        date(2026, 11, 30),
    )


def test_page_numbers_keep_the_keyword_and_its_pages_only() -> None:
    rows = [
        _row("SOC  providers", "http://example.com/soc#top", 2, 10, 4.0),
        _row("soc providers", "https://example.com/soc/", 1, 30, 8.0),
        _row("soc providers in india", "https://example.com/soc/", 9, 90, 1.0),
        _row("soc providers", "https://example.com/elsewhere", 5, 50, 2.0),
    ]

    found = console.page_numbers(rows, "soc providers", PAGES)

    assert (found[1].clicks, found[1].impressions, found[1].position) == (3, 40, 7.0)
    assert (found[2].clicks, found[2].impressions, found[2].position) == (0, 0, None)


def test_a_share_of_nothing_is_zero() -> None:
    assert console.share(3, 12) == 0.25
    assert console.share(0, 0) == 0.0


async def test_page_numbers_are_asked_for_once_and_kept() -> None:
    calls: list[dict[str, Any]] = []

    async def query(**asked: Any) -> list[AnalyticsRow]:
        calls.append(asked)
        return [_row("soc providers", "https://example.com/providers", 4, 20, 3.0)]

    integration, keyword = uuid.uuid4(), uuid.uuid4()

    async def read() -> dict[int, Totals]:
        return await console.fetch_page_numbers(
            query,
            integration_id=integration,
            tracked_keyword_id=keyword,
            normalized_text="soc providers",
            country_iso="IN",
            device="desktop",
            period=WINDOW,
            pages=PAGES,
        )

    first = await read()
    second = await read()

    assert first == second
    assert first[2].impressions == 20
    assert len(calls) == 1
    assert calls[0]["dimensions"] == ("query", "page")
    assert [(f.dimension, f.operator, f.expression) for f in calls[0]["filters"]] == [
        ("query", "contains", "soc providers"),
        ("device", "equals", "DESKTOP"),
        ("country", "equals", "ind"),
    ]
