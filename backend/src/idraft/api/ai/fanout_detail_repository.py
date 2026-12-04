"""Statements of the detail of one fan-out query: the answers that issued a normalized text, then
what those answers hold. Each is one grouped statement, so the read costs the same number of
statements however many answers a project has. Every function runs inside
`workspace_transaction`, and every statement names the workspace as well.

The text is a normalized one, as `fanout_counts` returns it: the stored lists are normalized in
`source_repository._issued`, and the text is compared as it is given.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from typing import Any, cast

from sqlalchemy import Row, and_, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.fanout_repository import answer_reach, retrieval_bounds
from idraft.api.ai.source_repository import SourceScope, _issued, counted_answers, week_of
from idraft.api.schemas.ai_fanout_detail import CO_ISSUED_MAX, PAGES_MAX, PROMPTS_MAX
from idraft.db.tables import (
    ai_prompt_versions,
    ai_prompts,
    ai_retrieval_results,
    domains,
    urls,
)


def _matching(issued: Any, text: str, engine: str) -> Any:
    """The answers that issued `text` on `engine`, once each: `observation_id`, `observed_at` and
    `prompt_id`. An answer that lists the text twice is one."""
    return (
        select(issued.c.observation_id, issued.c.observed_at, issued.c.prompt_id)
        .where(issued.c.normalized_text == text, issued.c.engine_code == engine)
        .distinct()
        .subquery("matching")
    )


def _on_answer(left: Any, right: Any) -> Any:
    return and_(
        left.c.observation_id == right.c.observation_id, left.c.observed_at == right.c.observed_at
    )


async def head(db: AsyncSession, scope: SourceScope, text: str) -> Row[Any] | None:
    """The text's engine (the one whose answers issued it most), its most common spelling, the
    answers that issued it and when it was first and last seen; None when no counted answer
    issued it."""
    issued = _issued(scope)
    observations = func.count(issued.c.observation_id.distinct())
    return (
        await db.execute(
            select(
                issued.c.engine_code,
                func.mode().within_group(issued.c.query_text).label("query_text"),
                observations.label("observations"),
                func.min(issued.c.observed_at).label("first_seen_at"),
                func.max(issued.c.observed_at).label("last_seen_at"),
            )
            .where(issued.c.normalized_text == text)
            .group_by(issued.c.engine_code)
            .order_by(observations.desc(), issued.c.engine_code)
            .limit(1)
        )
    ).first()


async def prompts(
    db: AsyncSession, scope: SourceScope, text: str, engine: str
) -> Sequence[Row[Any]]:
    """The prompts whose answers issued the text, with the prompt's current wording and the
    answers: `prompt_id`, `text`, `observations`; the most answers first, then the wording."""
    matching = _matching(_issued(scope), text, engine)
    p, v = ai_prompts.c, ai_prompt_versions.c
    observations = func.count(matching.c.observation_id)
    rows = await db.execute(
        select(matching.c.prompt_id, v.text, observations.label("observations"))
        .select_from(
            matching.join(
                ai_prompts,
                and_(p.id == matching.c.prompt_id, p.workspace_id == scope.workspace_id),
            ).join(
                ai_prompt_versions,
                and_(v.id == p.current_version_id, v.workspace_id == scope.workspace_id),
            )
        )
        .group_by(matching.c.prompt_id, v.text)
        .order_by(observations.desc(), v.text, matching.c.prompt_id)
        .limit(PROMPTS_MAX)
    )
    return rows.all()


async def co_issued(
    db: AsyncSession, scope: SourceScope, text: str, engine: str
) -> Sequence[Row[Any]]:
    """The other queries those answers issued: `query_text` (the most common spelling),
    `normalized_text` and `observations`, the most answers first, then the text. The stored lists
    are read once, as a CTE both sides of the join use."""
    rows_of = select(_issued(scope)).cte("issued_rows")
    matching = _matching(rows_of, text, engine)
    observations = func.count(rows_of.c.observation_id.distinct())
    rows = await db.execute(
        select(
            func.mode().within_group(rows_of.c.query_text).label("query_text"),
            rows_of.c.normalized_text,
            observations.label("observations"),
        )
        .select_from(rows_of.join(matching, _on_answer(rows_of, matching)))
        .where(
            rows_of.c.engine_code == engine,
            rows_of.c.normalized_text != text,
            rows_of.c.normalized_text != "",
        )
        .group_by(rows_of.c.normalized_text)
        .order_by(observations.desc(), rows_of.c.normalized_text)
        .limit(CO_ISSUED_MAX)
    )
    return rows.all()


async def pages(db: AsyncSession, scope: SourceScope, text: str, engine: str) -> Sequence[Row[Any]]:
    """The pages those answers retrieved: `url_id`, `url`, `registrable_domain`, `domain_role`,
    `retrieved` (answers) and `cited` (of those, the answers that cited it); the most retrieved
    first, then the most cited, then the address."""
    matching = _matching(_issued(scope), text, engine)
    r = ai_retrieval_results.c
    retrieved = func.count(r.observation_id.distinct())
    cited = func.count(r.observation_id.distinct()).filter(r.was_cited)
    rows = await db.execute(
        select(
            r.url_id,
            urls.c.canonical_url.label("url"),
            domains.c.registrable_domain,
            r.domain_role,
            retrieved.label("retrieved"),
            cited.label("cited"),
        )
        .select_from(
            matching.join(ai_retrieval_results, _on_answer(matching, ai_retrieval_results))
            .join(urls, urls.c.id == r.url_id)
            .join(domains, domains.c.id == r.domain_id)
        )
        .where(*retrieval_bounds(scope))
        .group_by(r.url_id, urls.c.canonical_url, domains.c.registrable_domain, r.domain_role)
        .order_by(desc(retrieved), desc(cited), urls.c.canonical_url, r.url_id)
        .limit(PAGES_MAX)
    )
    return rows.all()


async def own(db: AsyncSession, scope: SourceScope, text: str, engine: str) -> Row[Any]:
    """What those answers did about the project's own site: `answers`, `retrieved` and `cited`
    (see `answer_reach`) and `with_retrieval`, the answers whose retrieved pages are stored or
    that cited the site, which is what `retrieved` can be read against."""
    matching = _matching(_issued(scope), text, engine)
    reach = answer_reach(scope)
    row = (
        await db.execute(
            select(
                func.count().label("answers"),
                func.count().filter(reach.c.own_retrieved).label("retrieved"),
                func.count().filter(reach.c.own_cited).label("cited"),
                func.count()
                .filter(or_(reach.c.pages_retrieved > 0, reach.c.own_cited))
                .label("with_retrieval"),
            ).select_from(reach.join(matching, _on_answer(reach, matching)))
        )
    ).one()
    return cast("Row[Any]", row)


async def weeks(
    db: AsyncSession, scope: SourceScope, text: str, engine: str, timezone: str
) -> dict[date, tuple[int, int]]:
    """Per week with an answer in scope, in the project's zone: the answers that issued the text
    and all the answers. One statement: the counted answers left joined to the ones that issued
    it, so an answer that did not still counts."""
    counted = counted_answers(scope)
    answers = select(
        counted.c.observation_id,
        counted.c.observed_at,
        week_of(counted.c.observed_at, timezone).label("week_start"),
    ).subquery("answer_weeks")
    matching = _matching(_issued(scope), text, engine)
    rows = await db.execute(
        select(
            answers.c.week_start,
            func.count(matching.c.observation_id.distinct()).label("observations"),
            func.count(answers.c.observation_id.distinct()).label("answers"),
        )
        .select_from(answers.outerjoin(matching, _on_answer(answers, matching)))
        .group_by(answers.c.week_start)
    )
    return {row.week_start: (row.observations, row.answers) for row in rows}
