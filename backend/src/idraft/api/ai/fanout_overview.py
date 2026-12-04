"""The overview of the Fan-out queries page: how often the answers searched, how many queries they
issued, what each platform shows, and the words and brands the queries say (plan Task 7).

Reads the answers of the platforms that show their searches for every fan-out number, and the
answers of every prompt platform for the platforms table, which names a platform that does not
show its searches instead of counting it as zero."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import date
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai import fanout_overview_repository as repository
from idraft.api.ai.fanout_repository import brands
from idraft.api.ai.fanout_wording import added_word_counts, brand_counts
from idraft.api.ai.sources import FANOUT_ENGINES, NO_FANOUT, SourceQuery, scoped
from idraft.api.ai.summary import summary_weeks
from idraft.api.schemas.ai_fanout_overview import (
    ADDED_WORDS_MAX,
    BRANDS_MAX,
    BucketLabel,
    FanoutAddedWord,
    FanoutBrandCount,
    FanoutBucket,
    FanoutEngineRow,
    FanoutOverview,
    FanoutOverviewWeek,
    FanoutTotalsOut,
)
from idraft.api.schemas.ai_sources import FanoutMeta
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.engine import workspace_transaction
from idraft.domain.ai_engines import PROMPT_ENGINES, EngineCode

BUCKETS: tuple[BucketLabel, ...] = ("0", "1", "2", "3", "4", "5+")


def _mean(queries: int, answers: int) -> float | None:
    return queries / answers if answers else None


def _engine_row(code: str, count: repository.EngineCount | None) -> FanoutEngineRow:
    """A platform's row; the fan-out columns are null unless the platform shows its searches."""
    shows = code in FANOUT_ENGINES
    return FanoutEngineRow(
        engine_code=EngineCode(code),
        exposes_fanout=shows,
        answers=count.answers if count else 0,
        answers_with_fanout=(count.answers_with_fanout if count else 0) if shows else None,
        fanout_mean=_mean(count.queries, count.answers_with_fanout) if count and shows else None,
    )


class FanoutOverviewService:
    def __init__(self, *, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    @asynccontextmanager
    async def _transaction(self, access: WorkspaceAccess) -> AsyncIterator[AsyncSession]:
        # The same snapshot and join settings as the source reads (`SourceService._transaction`):
        # one snapshot for every number of the page, and no nested loop over the citations.
        async with workspace_transaction(
            self._sessions,
            access.workspace_id,
            user_id=access.user_id,
            isolation_level="REPEATABLE READ",
        ) as db:
            await db.execute(text("SET LOCAL enable_nestloop = off"))
            yield db

    async def overview(
        self, access: WorkspaceAccess, project_id: UUID, query: SourceQuery
    ) -> FanoutOverview:
        asked = {str(code) for code in query.engine_codes} if query.engine_codes else None
        shown = sorted(str(code) for code in PROMPT_ENGINES if asked is None or str(code) in asked)
        fanout = [code for code in shown if code in FANOUT_ENGINES]
        async with self._transaction(access) as db:
            now = await scoped(db, access, project_id, query, shown)
            zone = now.window.timezone
            reading = replace(now.scope, engine_codes=tuple(fanout))
            slices = await repository.answer_slices(db, reading, zone)
            platforms = await repository.engine_counts(db, now.scope)
            wording, distinct = await repository.wording_rows(db, reading)
            names = await brands(db, reading)

        by_week: dict[date, list[int]] = {
            week: [0, 0] for week in summary_weeks(now.first, now.last)
        }
        by_bucket: dict[str, int] = dict.fromkeys(BUCKETS, 0)
        for part in slices:
            week = by_week.setdefault(part.week_start, [0, 0])
            week[0] += part.answers
            week[1] += part.answers if part.bucket != "0" else 0
            by_bucket[part.bucket] += part.answers
        answers = sum(part.answers for part in slices)
        searched = answers - by_bucket["0"]
        queries = sum(part.queries for part in slices)
        counts = {row.engine_code: row for row in platforms}
        known = {brand.entity_id: brand for brand in names}
        return FanoutOverview(
            meta=FanoutMeta(
                window=now.window,
                include_branded=query.include_branded,
                engine_codes=[EngineCode(code) for code in fanout],
                min_support=1,
                answers=answers,
                answers_with_fanout=searched,
                answers_truncated=sum(part.truncated for part in slices),
                engines_without_fanout=[
                    EngineCode(code) for code in NO_FANOUT if EngineCode(code) in PROMPT_ENGINES
                ],
            ),
            totals=FanoutTotalsOut(
                answers=answers,
                answers_with_fanout=searched,
                answers_truncated=sum(part.truncated for part in slices),
                fanout_mean=_mean(queries, searched),
                fanout_max=max((part.max_queries for part in slices), default=0) or None,
                distinct_queries=distinct,
                answers_with_retrieval=sum(part.with_retrieval for part in slices),
                answers_not_stored=sum(part.not_stored for part in slices),
                own_retrieved=sum(part.own_retrieved for part in slices),
                own_cited=sum(part.own_cited for part in slices),
            ),
            weeks=[
                FanoutOverviewWeek(week_start=week, answers=total[0], answers_with_fanout=total[1])
                for week, total in sorted(by_week.items())
            ],
            histogram=[
                FanoutBucket(bucket=bucket, answers=by_bucket[bucket]) for bucket in BUCKETS
            ],
            engines=[
                _engine_row(code, counts.get(code))
                for code in sorted(shown, key=lambda code: (code not in FANOUT_ENGINES, code))
            ],
            added_words=[
                FanoutAddedWord(word=word, queries=seen, observations=issued)
                for word, seen, issued in added_word_counts(
                    ((row.text, row.observations, row.prompt_texts) for row in wording),
                    top=ADDED_WORDS_MAX,
                )
            ],
            brands=[
                FanoutBrandCount(
                    entity_id=entity_id,
                    name=known[entity_id].name,
                    role="own" if known[entity_id].role == "own" else "competitor",
                    queries=seen,
                )
                for entity_id, seen in brand_counts(
                    (row.text for row in wording),
                    {brand.entity_id: brand.names for brand in names},
                    top=BRANDS_MAX,
                )
            ],
            queries_scanned=len(wording),
        )
