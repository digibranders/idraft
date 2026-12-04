"""Statements of the Fan-out queries page's reads by prompt and by answer. Each runs inside
`workspace_transaction` and builds on `answer_reach` (what each counted answer retrieved) and on
`source_repository._issued` (the queries each stored)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, case, desc, func, literal_column, nulls_last, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.fanout_repository import answer_reach
from idraft.api.ai.source_repository import SourceScope, _issued, _observed, page_of
from idraft.db.tables import ai_observations, ai_prompt_versions, ai_prompts

_O = ai_observations.c


@dataclass(frozen=True, slots=True)
class PromptCount:
    prompt_id: UUID
    text: str
    answers: int
    answers_with_fanout: int
    fanout_mean: float | None
    distinct_queries: int
    stable_queries: int | None
    top_query: str | None
    top_query_observations: int | None
    own_retrieved: int
    own_cited: int


@dataclass(frozen=True, slots=True)
class AnswerRecord:
    observation_id: int
    observed_at: datetime
    engine_code: str
    fanout_count: int
    queries: tuple[str, ...]
    truncated: bool
    retrieved: int
    own_retrieved: bool
    own_cited: bool


def _contains(text: str) -> str:
    """A LIKE pattern for a substring, with the wildcards of `text` taken as text."""
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _reach_with_queries(scope: SourceScope) -> Any:
    """`answer_reach` with each answer's `fanout_count` and its stored list `fan_out` (an empty
    array when there is none), joined to the observations after the counted answers are known."""
    reach = answer_reach(scope)
    stored = _O.provider_extras["fan_out_queries"]
    joined, bounds = _observed(scope, reach)
    return (
        select(
            *reach.c,
            func.coalesce(_O.fanout_count, 0).label("fanout_count"),
            case(
                (func.jsonb_typeof(stored) == "array", stored),
                else_=literal_column("'[]'::jsonb"),
            ).label("fan_out"),
        )
        .select_from(joined)
        .where(*bounds)
        .subquery("reach_queries")
    )


async def prompt_counts(
    db: AsyncSession,
    scope: SourceScope,
    *,
    sort: str,
    descending: bool,
    search: str | None,
    offset: int,
    limit: int,
) -> tuple[list[PromptCount], int]:
    """A page of the prompts with a counted answer, and how many there are: one statement. Per
    prompt, the answers, those that issued a query and the mean they issued, the own-site counts
    among those, and from the stored lists the different queries, those every searching answer
    issued and the most issued one. A cut list keeps its first queries, so those counts read
    what was stored."""
    answers = _reach_with_queries(scope)
    searched = answers.c.fanout_count > 0
    per_prompt = (
        select(
            answers.c.prompt_id,
            func.count().label("answers"),
            func.count().filter(searched).label("answers_with_fanout"),
            # `avg` over no row is null: a prompt that never searched has no mean.
            func.avg(answers.c.fanout_count).filter(searched).label("fanout_mean"),
            func.count().filter(searched, answers.c.own_retrieved).label("own_retrieved"),
            func.count().filter(searched, answers.c.own_cited).label("own_cited"),
        )
        .group_by(answers.c.prompt_id)
        .subquery("per_prompt")
    )
    issued = _issued(scope)
    per_query = (
        select(
            issued.c.prompt_id,
            issued.c.normalized_text,
            func.count(issued.c.observation_id.distinct()).label("seen"),
            func.mode().within_group(issued.c.query_text).label("query_text"),
        )
        .where(issued.c.normalized_text != "")
        .group_by(issued.c.prompt_id, issued.c.normalized_text)
        .subquery("per_query")
    )
    queries = (
        select(
            per_query.c.prompt_id,
            func.count().label("distinct_queries"),
            func.count()
            .filter(per_query.c.seen == per_prompt.c.answers_with_fanout)
            .label("stable"),
            func.max(per_query.c.seen).label("top_seen"),
            func.array_agg(
                aggregate_order_by(
                    per_query.c.query_text, desc(per_query.c.seen), per_query.c.normalized_text
                )
            )[1].label("top_query"),
        )
        .select_from(per_query.join(per_prompt, per_prompt.c.prompt_id == per_query.c.prompt_id))
        .group_by(per_query.c.prompt_id)
        .subquery("queries")
    )
    p, v = ai_prompts.c, ai_prompt_versions.c
    columns = {
        "answers_with_fanout": per_prompt.c.answers_with_fanout,
        "distinct_queries": func.coalesce(queries.c.distinct_queries, 0),
        "fanout_mean": per_prompt.c.fanout_mean,
        "text": v.text,
    }
    chosen = columns[sort]
    ordered = chosen.desc() if descending else chosen.asc()
    grouped = select(
        per_prompt.c.prompt_id,
        v.text.label("text"),
        per_prompt.c.answers,
        per_prompt.c.answers_with_fanout,
        per_prompt.c.fanout_mean,
        func.coalesce(queries.c.distinct_queries, 0).label("distinct_queries"),
        case(
            (per_prompt.c.answers_with_fanout >= 2, func.coalesce(queries.c.stable, 0)),
            else_=None,
        ).label("stable_queries"),
        queries.c.top_query,
        queries.c.top_seen.label("top_query_observations"),
        per_prompt.c.own_retrieved,
        per_prompt.c.own_cited,
    ).select_from(
        per_prompt.join(
            ai_prompts,
            and_(p.id == per_prompt.c.prompt_id, p.workspace_id == scope.workspace_id),
        )
        .join(
            ai_prompt_versions,
            and_(v.id == p.current_version_id, v.workspace_id == p.workspace_id),
        )
        .outerjoin(queries, queries.c.prompt_id == per_prompt.c.prompt_id)
    )
    if search is not None:
        grouped = grouped.where(v.text.ilike(_contains(search), escape="\\"))
    rows, total = await page_of(
        db,
        grouped,
        [nulls_last(ordered), per_prompt.c.prompt_id],
        offset=offset,
        limit=limit,
    )
    return [
        PromptCount(
            prompt_id=row.prompt_id,
            text=row.text,
            answers=row.answers,
            answers_with_fanout=row.answers_with_fanout,
            fanout_mean=None if row.fanout_mean is None else float(row.fanout_mean),
            distinct_queries=row.distinct_queries,
            stable_queries=row.stable_queries,
            top_query=row.top_query,
            top_query_observations=row.top_query_observations,
            own_retrieved=row.own_retrieved,
            own_cited=row.own_cited,
        )
        for row in rows
    ], total


async def answer_records(
    db: AsyncSession, scope: SourceScope, *, offset: int, limit: int
) -> tuple[list[AnswerRecord], int]:
    """A page of the counted answers of the scope's prompt, newest first, and how many there
    are: one statement."""
    answers = _reach_with_queries(scope)
    grouped = select(
        answers.c.observation_id,
        answers.c.observed_at,
        answers.c.engine_code,
        answers.c.fanout_count,
        answers.c.fan_out,
        (func.jsonb_array_length(answers.c.fan_out) < answers.c.fanout_count).label("truncated"),
        answers.c.pages_retrieved,
        answers.c.own_retrieved,
        answers.c.own_cited,
    )
    rows, total = await page_of(
        db,
        grouped,
        [desc(answers.c.observed_at), desc(answers.c.observation_id)],
        offset=offset,
        limit=limit,
    )
    return [
        AnswerRecord(
            observation_id=row.observation_id,
            observed_at=row.observed_at,
            engine_code=row.engine_code,
            fanout_count=row.fanout_count,
            queries=tuple(row.fan_out),
            truncated=row.truncated,
            retrieved=row.pages_retrieved,
            own_retrieved=row.own_retrieved,
            own_cited=row.own_cited,
        )
        for row in rows
    ], total
