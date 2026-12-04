"""Statements of the retrieved domains and pages read (WP-57 BE-SOURCES-13): the grouping
`domain_counts` and `page_counts` do over `ai.citations`, over `ai.retrieval_results`.

An answer counts when `counted_answers` says so; only the retrieved pages of counted answers are
read, bounded to the window's partitions (`retrieval_bounds`). Each read is one statement: the
fan-out queries an answer issued are joined by key (`_issued`), so a row's distinct queries are
counted in the same grouping. Every function runs inside `workspace_transaction`."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final
from uuid import UUID

from sqlalchemy import Numeric, and_, case, cast, desc, exists, func, literal_column, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.fanout_repository import retrieval_bounds
from idraft.api.ai.source_repository import (
    SourceScope,
    _issued,
    _observed,
    counted_answers,
    page_of,
)
from idraft.db.tables import ai_observations, ai_retrieval_results, domains, urls

_R, _D, _O, _U = ai_retrieval_results.c, domains.c, ai_observations.c, urls.c

MEASURES: Final = ("retrieved", "cited", "fanout_queries")


@dataclass(frozen=True, slots=True)
class RetrievalCount:
    registrable_domain: str
    domain_role: str
    role_entity_id: UUID | None
    url_id: int | None
    url: str | None
    title: str | None
    retrieved: int
    cited: int
    pages: int
    fanout_queries: int
    first_seen_at: datetime
    last_seen_at: datetime


@dataclass(frozen=True, slots=True)
class RetrievalTotals:
    answers: int
    answers_with_fanout: int
    answers_with_retrieval: int
    answers_not_stored: int


def contains(text: str) -> str:
    """A LIKE pattern for `text` anywhere, its wildcards escaped (use with `escape="\\"`)."""
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _ordering(sort: str, keys: Sequence[Any]) -> list[Any]:
    """The sort, then the most retrieved, then the row's keys: a page boundary never moves."""
    descending = sort.startswith("-")
    name = sort.lstrip("-")
    if name == "name":
        return [keys[0].desc() if descending else keys[0].asc(), *keys[1:]]
    column: Any = literal_column(name)
    return [desc(column) if descending else column.asc(), desc(literal_column("retrieved")), *keys]


async def retrieval_counts(
    db: AsyncSession,
    scope: SourceScope,
    *,
    by_page: bool,
    roles: Sequence[str] | None,
    never_cited: bool,
    q: str | None,
    sort: str,
    offset: int,
    limit: int,
) -> tuple[list[RetrievalCount], int]:
    """A page of retrieved domains by (registrable domain, role, entity), or of pages by (page,
    role, entity), and how many there are. `never_cited` keeps the rows retrieved in an answer
    and cited in none; `q` matches the registrable domain, or the canonical URL of a page."""
    answers = counted_answers(scope)
    issued = _issued(scope)
    source = (
        answers.join(
            ai_retrieval_results,
            and_(
                _R.observation_id == answers.c.observation_id,
                _R.observed_at == answers.c.observed_at,
            ),
        )
        .join(domains, _D.id == _R.domain_id)
        .outerjoin(
            issued,
            and_(
                issued.c.observation_id == _R.observation_id,
                issued.c.observed_at == _R.observed_at,
            ),
        )
    )
    cited = func.count(_R.observation_id.distinct()).filter(_R.was_cited)
    columns: list[Any] = [
        func.count(_R.observation_id.distinct()).label("retrieved"),
        cited.label("cited"),
        func.count(_R.url_id.distinct()).label("pages"),
        func.count(issued.c.normalized_text.distinct()).label("fanout_queries"),
        func.min(_R.observed_at).label("first_seen_at"),
        func.max(_R.observed_at).label("last_seen_at"),
    ]
    if by_page:
        source = source.join(urls, _U.id == _R.url_id)
        keys: tuple[Any, ...] = (_U.canonical_url, _R.url_id, _D.registrable_domain)
        # The newest title: the first of the titles newest first, those with none last.
        newest = func.array_agg(
            aggregate_order_by(
                _R.title, _R.title.is_(None), _R.observed_at.desc(), _R.observation_id.desc()
            )
        )[1]
        columns.append(newest.label("title"))
    else:
        keys = (_D.registrable_domain,)
    grouped_by = (*keys, _R.domain_role, _R.role_entity_id)
    grouped = (
        select(*grouped_by, *columns)
        .select_from(source)
        .where(*retrieval_bounds(scope))
        .group_by(*grouped_by)
    )
    if roles:
        grouped = grouped.where(_R.domain_role.in_(list(roles)))
    if q is not None:
        grouped = grouped.where(
            (_U.canonical_url if by_page else _D.registrable_domain).ilike(contains(q), escape="\\")
        )
    if never_cited:
        grouped = grouped.having(cited == 0)
    rows, total = await page_of(
        db,
        grouped,
        _ordering(sort, (*keys, _R.domain_role, _R.role_entity_id.asc().nulls_first())),
        offset=offset,
        limit=limit,
    )
    return [
        RetrievalCount(
            registrable_domain=row.registrable_domain,
            domain_role=row.domain_role,
            role_entity_id=row.role_entity_id,
            url_id=row.url_id if by_page else None,
            url=row.canonical_url if by_page else None,
            title=row.title if by_page else None,
            retrieved=row.retrieved,
            cited=row.cited,
            pages=row.pages,
            fanout_queries=row.fanout_queries,
            first_seen_at=row.first_seen_at,
            last_seen_at=row.last_seen_at,
        )
        for row in rows
    ], total


async def retrieval_totals(db: AsyncSession, scope: SourceScope) -> RetrievalTotals:
    """The counted answers, those that issued a query, those with a stored retrieved page, and
    those whose search the provider listed results for (`search_results` in the stored extras)
    with none stored. One statement."""
    answers = counted_answers(scope)
    joined, bounds = _observed(scope, answers)
    stored = exists().where(
        *retrieval_bounds(scope),
        _R.observation_id == answers.c.observation_id,
        _R.observed_at == answers.c.observed_at,
    )
    listed = _O.provider_extras["search_results"]
    searched = (
        case(
            (func.jsonb_typeof(listed) == "number", cast(listed.astext, Numeric)),
            else_=0,
        )
        > 0
    )
    row = (
        await db.execute(
            select(
                func.count().label("answers"),
                func.count().filter(_O.fanout_count > 0).label("with_fanout"),
                func.count().filter(stored).label("with_retrieval"),
                func.count().filter(searched, ~stored).label("not_stored"),
            )
            .select_from(joined)
            .where(*bounds)
        )
    ).one()
    return RetrievalTotals(
        answers=row.answers,
        answers_with_fanout=row.with_fanout,
        answers_with_retrieval=row.with_retrieval,
        answers_not_stored=row.not_stored,
    )
