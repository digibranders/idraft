"""The blocks of the fan-out queries list that `include` adds: what the answers that issued each
query did with the project's own site, and how many of them fall in each week. Each is one
statement over the texts of the page, in the style of `source_repository.fanout_cited`: one
list of texts, the engine in the grouping.

Which query found which page is not stored, so every figure here is an association over the
answers that issued the query."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.fanout_repository import answer_reach, retrieval_bounds
from idraft.api.ai.source_repository import SourceScope, _issued, week_of
from idraft.db.tables import ai_retrieval_results


@dataclass(frozen=True, slots=True)
class QueryReach:
    own_retrieved: int
    own_cited: int
    pages_retrieved: int


async def fanout_reach(
    db: AsyncSession, scope: SourceScope, keys: Sequence[tuple[str, str]]
) -> dict[tuple[str, str], QueryReach]:
    """For each (normalized text, engine), the answers that issued it and retrieved a page of
    the project's site, those that cited one, and the different pages retrieved in all of them.
    One statement."""
    if not keys:
        return {}
    issued = _issued(scope)
    pairs = (
        select(
            issued.c.observation_id,
            issued.c.observed_at,
            issued.c.normalized_text,
            issued.c.engine_code,
        )
        .where(issued.c.normalized_text.in_(sorted({text for text, _ in keys})))
        .distinct()
        .subquery("pairs")
    )
    reach = answer_reach(scope)
    r = ai_retrieval_results.c
    rows = await db.execute(
        select(
            pairs.c.normalized_text,
            pairs.c.engine_code,
            func.count(pairs.c.observation_id.distinct())
            .filter(reach.c.own_retrieved)
            .label("own_retrieved"),
            func.count(pairs.c.observation_id.distinct())
            .filter(reach.c.own_cited)
            .label("own_cited"),
            func.count(r.url_id.distinct()).label("pages"),
        )
        .select_from(
            pairs.join(
                reach,
                and_(
                    reach.c.observation_id == pairs.c.observation_id,
                    reach.c.observed_at == pairs.c.observed_at,
                ),
            ).outerjoin(
                ai_retrieval_results,
                and_(
                    r.observation_id == pairs.c.observation_id,
                    r.observed_at == pairs.c.observed_at,
                    *retrieval_bounds(scope),
                ),
            )
        )
        .group_by(pairs.c.normalized_text, pairs.c.engine_code)
    )
    return {
        (row.normalized_text, row.engine_code): QueryReach(
            row.own_retrieved, row.own_cited, row.pages
        )
        for row in rows
    }


async def answers_with_retrieval(db: AsyncSession, scope: SourceScope) -> int:
    """The counted answers with at least one stored retrieved page."""
    reach = answer_reach(scope)
    count: int = (
        await db.execute(select(func.count()).select_from(reach).where(reach.c.pages_retrieved > 0))
    ).scalar_one()
    return count


async def fanout_weeks(
    db: AsyncSession, scope: SourceScope, keys: Sequence[tuple[str, str]], timezone: str
) -> dict[tuple[str, str], dict[date, int]]:
    """For each (normalized text, engine), the answers that issued it in each week of the
    project's zone (weeks with none are absent). One statement."""
    if not keys:
        return {}
    issued = _issued(scope)
    pairs = (
        select(
            issued.c.observation_id,
            issued.c.normalized_text,
            issued.c.engine_code,
            week_of(issued.c.observed_at, timezone).label("week_start"),
        )
        .where(issued.c.normalized_text.in_(sorted({text for text, _ in keys})))
        .distinct()
        .subquery("pairs")
    )
    rows = await db.execute(
        select(
            pairs.c.normalized_text,
            pairs.c.engine_code,
            pairs.c.week_start,
            func.count().label("answers"),
        ).group_by(pairs.c.normalized_text, pairs.c.engine_code, pairs.c.week_start)
    )
    found: dict[tuple[str, str], dict[date, int]] = {}
    for row in rows:
        found.setdefault((row.normalized_text, row.engine_code), {})[row.week_start] = row.answers
    return found
