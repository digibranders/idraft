"""Search Console numbers beside the Cannibalization rows.

The list reads the stored rows over all pages by the rules of the keyword list (docs/18 section
4.9): final `web` days, the keyword's country and device, queries that equal the keyword after
the normalizer. The sum covers the page's own period once every day of the history is stored,
and the 28 stored days until then; the response names the days it covers.

A keyword's numbers for each of its pages are not stored (the pull dropped the page dimension on
2026-11-05, because summing a query over pages counts one search once per page). They are asked
of Google when the drawer opens, in one call for the period, and kept in this process for a few
hours. They are compared between the keyword's own pages and never added up to a keyword total.
"""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable, Collection, Mapping, Sequence
from datetime import date, timedelta
from decimal import Decimal
from typing import Final
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import ARRAY, Text, and_, any_, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.keywords.gsc_repository import SEARCH_TYPE, GscScope
from idraft.db.tables import gsc_queries, gsc_search_analytics
from idraft.domain.countries import ISO3_OF, iso2_of
from idraft.domain.gsc_pull import ALL_PAGES
from idraft.domain.page_search import Totals
from idraft.keywords.text import normalize
from idraft.providers.google.client import (
    SEARCH_ANALYTICS_ROW_LIMIT,
    AnalyticsRow,
    Dimension,
    DimensionFilter,
)

type Period = tuple[date, date]
# (normalized keyword, ISO 3166-1 alpha-2 country)
type KeywordKey = tuple[str, str]
type PageQuery = Callable[..., Awaitable[list[AnalyticsRow]]]

PAGE_DIMENSIONS: Final[tuple[Dimension, ...]] = ("query", "page")
# Final days change once a day, so a keyword's page numbers are asked for at most this often.
# shortcut: kept in this process only, so each API process asks once; move to a table when the
# calls near the per-property budget in `api/fp/live.py`.
CACHE_SECONDS: Final = 6 * 60 * 60
CACHE_MAX: Final = 2_000
_CACHE: dict[tuple[UUID, UUID, date, date], tuple[float, dict[int, Totals]]] = {}


def period_of(scope: GscScope, days: int) -> Period | None:
    """The final days the numbers cover: the last `days` once the whole history is stored, the
    stored 28 until then. None where the project has no numbers."""
    if scope.state != "ok" or scope.window is None:
        return None
    if not scope.history_complete:
        return scope.window
    end = scope.window[1]
    return end - timedelta(days=days - 1), end


async def keyword_totals(
    db: AsyncSession,
    workspace_id: UUID,
    integration_id: UUID,
    period: Period,
    device: str,
    keys: Collection[KeywordKey],
) -> dict[KeywordKey, Totals]:
    """Clicks, impressions and position of each (keyword, country) on `device` over `period`.
    A keyword with no rows is absent: its sum is 0."""
    texts = sorted({text for text, _ in keys})
    iso3 = sorted({ISO3_OF[country] for _, country in keys if country in ISO3_OF})
    if not texts or not iso3:
        return {}
    a, q = gsc_search_analytics.c, gsc_queries.c
    rows = await db.execute(
        select(
            q.normalized_text,
            a.country_iso3,
            func.sum(a.clicks).label("clicks"),
            func.sum(a.impressions).label("impressions"),
            func.sum(a.position_sum).label("position_sum"),
        )
        .select_from(
            gsc_search_analytics.join(
                gsc_queries,
                and_(q.workspace_id == a.workspace_id, q.query_hash == a.query_hash),
            )
        )
        .where(
            a.workspace_id == workspace_id,
            a.integration_id == integration_id,
            a.search_type == SEARCH_TYPE,
            a.url_id == ALL_PAGES,
            a.data_state == "final",
            a.metric_date.between(*period),
            a.device == device.upper(),
            q.normalized_text == any_(literal(texts, type_=ARRAY(Text))),
            a.country_iso3 == any_(literal(iso3, type_=ARRAY(Text))),
        )
        .group_by(q.normalized_text, a.country_iso3)
    )
    found: dict[KeywordKey, Totals] = {}
    for row in rows:
        country = iso2_of(row.country_iso3)
        if country is not None:
            impressions = int(row.impressions)
            found[(row.normalized_text, country)] = Totals(
                int(row.clicks), impressions, Decimal(row.position_sum), impressions
            )
    return found


def address_key(url: str) -> str:
    """The form two addresses of one page share: no scheme, no fragment, no trailing slash."""
    parts = urlsplit(url.strip())
    path = parts.path.rstrip("/")
    return f"{parts.netloc.lower()}{path}" + (f"?{parts.query}" if parts.query else "")


def page_numbers(
    rows: Sequence[AnalyticsRow], normalized_text: str, pages: Mapping[int, str]
) -> dict[int, Totals]:
    """The `(query, page)` rows of one call as numbers per page of the keyword. A row counts
    when its query equals the keyword after the normalizer and its address is one of `pages`
    (page id to address); a page with no row is 0."""
    ids = {address_key(url): page for page, url in pages.items()}
    found = dict.fromkeys(pages, Totals())
    for row in rows:
        query, address = row.keys
        page = ids.get(address_key(address))
        if page is None or normalize(query) != normalized_text:
            continue
        weighted = Decimal(str(row.position)) * row.impressions
        found[page] += Totals(row.clicks, row.impressions, weighted, row.impressions)
    return found


def share(part: int, whole: int) -> float:
    """`part` of the sum over the keyword's own pages, 0 where the sum is 0."""
    return part / whole if whole else 0.0


async def fetch_page_numbers(
    query: PageQuery,
    *,
    integration_id: UUID,
    tracked_keyword_id: UUID,
    normalized_text: str,
    country_iso: str,
    device: str,
    period: Period,
    pages: Mapping[int, str],
) -> dict[int, Totals]:
    """One call to Google for the keyword's numbers on each page, or the kept answer."""
    key = (integration_id, tracked_keyword_id, *period)
    kept = _CACHE.get(key)
    now = time.monotonic()
    if kept is not None and now - kept[0] < CACHE_SECONDS and kept[1].keys() >= pages.keys():
        return {page: kept[1][page] for page in pages}
    filters = [
        # Google matches without case; variants in spacing are settled by the normalizer.
        DimensionFilter("query", "contains", normalized_text),
        DimensionFilter("device", "equals", device.upper()),
    ]
    if country_iso in ISO3_OF:
        filters.append(DimensionFilter("country", "equals", ISO3_OF[country_iso].lower()))
    rows = await query(
        start=period[0],
        end=period[1],
        dimensions=PAGE_DIMENSIONS,
        filters=filters,
        row_limit=SEARCH_ANALYTICS_ROW_LIMIT,
    )
    found = page_numbers(rows, normalized_text, pages)
    if len(_CACHE) >= CACHE_MAX:
        _CACHE.clear()
    _CACHE[key] = (now, found)
    return found
