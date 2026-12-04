"""Statements of the Fan-out queries overview. Each is one grouped statement whatever the size of
the project, so the read costs the same number of statements for 10 answers and for 3,600.

The answers of the platforms that show their searches are read over one scope (`fanout scope`);
the platforms table reads another scope that holds every prompt platform. Every function runs
inside `workspace_transaction`, and every statement names the workspace."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final

from sqlalchemy import Text, and_, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.fanout_repository import answer_reach
from idraft.api.ai.source_repository import (
    SourceScope,
    _answers_with_queries,
    _issued,
    _observed,
    week_of,
)
from idraft.db.tables import ai_observations, ai_prompt_versions, ai_prompts

_O = ai_observations.c

# The wording lists are read from this many fan-out queries at most, the most issued ones.
QUERIES_SCANNED_MAX: Final = 2000
# An answer that issued this many queries or more is in the last bucket.
BUCKET_TOP: Final = 5


@dataclass(frozen=True, slots=True)
class AnswerSlice:
    """The counted answers of one week and one bucket (`bucket` is the number of queries the
    answer issued, `BUCKET_TOP` for that many or more, as text)."""

    week_start: date
    bucket: str
    answers: int
    queries: int
    max_queries: int
    truncated: int
    with_retrieval: int
    not_stored: int
    own_retrieved: int
    own_cited: int


@dataclass(frozen=True, slots=True)
class EngineCount:
    engine_code: str
    answers: int
    answers_with_fanout: int
    queries: int


@dataclass(frozen=True, slots=True)
class QueryWording:
    text: str
    observations: int
    prompt_texts: tuple[str, ...]


async def answer_slices(db: AsyncSession, scope: SourceScope, timezone: str) -> list[AnswerSlice]:
    """The counted answers by week and by queries issued, with what each group stored of its
    fan-out and retrieval. One statement: the answers joined to what they retrieved and to their
    observations (the stored list and the count of results the provider listed). An answer with
    results listed and no stored page is `not_stored`; the own counts are of answers that searched
    (`fanout_count` above 0)."""
    reach = answer_reach(scope)
    joined, bounds = _observed(scope, reach)
    stored = _O.provider_extras["fan_out_queries"]
    listed = _O.provider_extras["search_results"]
    inner = (
        select(
            week_of(reach.c.observed_at, timezone).label("week_start"),
            case(
                (_O.fanout_count >= BUCKET_TOP, f"{BUCKET_TOP}+"),
                else_=cast(_O.fanout_count, Text),
            ).label("bucket"),
            _O.fanout_count.label("queries"),
            case(
                (func.jsonb_typeof(stored) == "array", func.jsonb_array_length(stored)),
                else_=0,
            ).label("stored"),
            case((func.jsonb_typeof(listed) == "number", listed.as_integer()), else_=0).label(
                "listed"
            ),
            reach.c.pages_retrieved,
            reach.c.own_retrieved,
            reach.c.own_cited,
        )
        .select_from(joined)
        .where(*bounds)
        .subquery("slices")
    )
    c = inner.c
    searched = c.queries > 0
    rows = await db.execute(
        select(
            c.week_start,
            c.bucket,
            func.count().label("answers"),
            func.coalesce(func.sum(c.queries), 0).label("queries"),
            func.coalesce(func.max(c.queries), 0).label("max_queries"),
            func.count().filter(c.stored < c.queries).label("truncated"),
            func.count().filter(c.pages_retrieved > 0).label("with_retrieval"),
            func.count().filter(and_(c.listed > 0, c.pages_retrieved == 0)).label("not_stored"),
            func.count().filter(and_(searched, c.own_retrieved)).label("own_retrieved"),
            func.count().filter(and_(searched, c.own_cited)).label("own_cited"),
        ).group_by(c.week_start, c.bucket)
    )
    return [
        AnswerSlice(
            week_start=row.week_start,
            bucket=row.bucket,
            answers=row.answers,
            queries=int(row.queries),
            max_queries=int(row.max_queries),
            truncated=row.truncated,
            with_retrieval=row.with_retrieval,
            not_stored=row.not_stored,
            own_retrieved=row.own_retrieved,
            own_cited=row.own_cited,
        )
        for row in rows
    ]


async def engine_counts(db: AsyncSession, scope: SourceScope) -> list[EngineCount]:
    """The counted answers of every platform in `scope`, those that issued a query and the
    queries they issued, by platform. One statement."""
    answers = _answers_with_queries(scope)
    rows = await db.execute(
        select(
            answers.c.engine_code,
            func.count().label("answers"),
            func.count().filter(answers.c.fanout_count > 0).label("with_fanout"),
            func.coalesce(func.sum(answers.c.fanout_count), 0).label("queries"),
        ).group_by(answers.c.engine_code)
    )
    return [
        EngineCount(
            engine_code=row.engine_code,
            answers=row.answers,
            answers_with_fanout=row.with_fanout,
            queries=int(row.queries),
        )
        for row in rows
    ]


async def wording_rows(db: AsyncSession, scope: SourceScope) -> tuple[Sequence[QueryWording], int]:
    """The most issued fan-out queries (by normalized text, at most `QUERIES_SCANNED_MAX`), each
    with its most common spelling, the answers that issued it and the current texts of the prompts
    that did, and how many different queries there are in all. One statement."""
    issued = _issued(scope)
    p, v = ai_prompts.c, ai_prompt_versions.c
    observations = func.count(issued.c.observation_id.distinct())
    rows = await db.execute(
        select(
            func.mode().within_group(issued.c.query_text).label("text"),
            observations.label("observations"),
            func.array_agg(v.text.distinct()).label("prompt_texts"),
            func.count().over().label("total"),
        )
        .select_from(
            issued.join(
                ai_prompts,
                and_(p.id == issued.c.prompt_id, p.workspace_id == scope.workspace_id),
            ).join(
                ai_prompt_versions,
                and_(v.id == p.current_version_id, v.workspace_id == scope.workspace_id),
            )
        )
        .where(issued.c.normalized_text != "")
        .group_by(issued.c.normalized_text)
        .order_by(observations.desc(), issued.c.normalized_text)
        .limit(QUERIES_SCANNED_MAX)
    )
    listed = rows.all()
    return (
        [
            QueryWording(
                text=row.text, observations=row.observations, prompt_texts=tuple(row.prompt_texts)
            )
            for row in listed
        ],
        listed[0].total if listed else 0,
    )
