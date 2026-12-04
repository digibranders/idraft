"""The pages retrieved by answers stored before `ai.retrieval_results` existed, read again from
their stored bodies (plan docs/superpowers/plans/2026-12-04-fanout-queries-page.md, Task 2).

No provider is called. An answer is a candidate while its search returned pages and it has no
retrieved row, so a second run finds only what the first could not read. Each answer is written
in its own transaction: one that cannot be read or written is logged and counted as skipped, and
never stops the run. An answer whose results are all unreadable stays a candidate and is skipped
again on the next run.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any, Final

import structlog
from sqlalchemy import Integer, Select, cast, exists, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.ai_answer_rows import insert_retrieved
from idraft.collectors.ai_context import AiContextCache
from idraft.collectors.raw_payloads import load_raw_payload
from idraft.db.tables import ai_citations, ai_observations, ai_retrieval_results
from idraft.providers.dataforseo.ai_parse import AiSchemaMismatchError, parse_ai_answer
from idraft.storage.raw import ObjectStore, RawStorageError

BATCH: Final = 500
_log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class RetrievalBackfillReport:
    candidates: int
    written: int
    skipped: int


async def backfill_retrieved(
    sessions: async_sessionmaker[AsyncSession],
    store: ObjectStore,
    *,
    project_id: uuid.UUID | None = None,
    batch: int = BATCH,
) -> RetrievalBackfillReport:
    """Retrieved pages for the stored answers whose search returned pages and that have none
    stored, of one project when given. Safe to run twice; calls no provider."""
    contexts = AiContextCache()
    candidates = written = skipped = 0
    cursor: tuple[int, int] = (0, 0)
    # The rows come ordered by payload, so only the last body needs to be held.
    held_id: int | None = None
    held_body: bytes | None = None
    while True:
        async with sessions() as db:
            rows = (await db.execute(_candidates(cursor, project_id, batch))).all()
        if not rows:
            return RetrievalBackfillReport(candidates, written, skipped)
        for row in rows:
            cursor = (row.raw_payload_id, row.id)
            candidates += 1
            if row.raw_payload_id != held_id:
                held_id = row.raw_payload_id
                try:
                    held_body = await load_raw_payload(sessions, store, held_id)
                except RawStorageError as error:
                    _log.warning("stored answer not read", payload=held_id, error=str(error))
                    held_body = None
            if held_body is None:
                skipped += 1
                continue
            try:
                answer = parse_ai_answer(row.engine_code, held_body)
            except AiSchemaMismatchError as error:
                _log.warning("AI answer of another shape", observation=row.id, path=error.path)
                skipped += 1
                continue
            try:
                async with sessions() as db, db.begin():
                    context = await contexts.get(db, row.workspace_id, row.project_id)
                    if context is None:
                        skipped += 1
                        continue
                    cited_rows = await db.execute(
                        select(ai_citations.c.url_id).where(
                            ai_citations.c.observation_id == row.id,
                            ai_citations.c.observed_at == row.observed_at,
                        )
                    )
                    cited: set[int] = set(cited_rows.scalars())
                    wrote = await insert_retrieved(
                        db,
                        workspace_id=row.workspace_id,
                        project_id=row.project_id,
                        engine_code=row.engine_code,
                        observation_id=row.id,
                        observed_at=row.observed_at,
                        retrieved=answer.retrieved,
                        cited_url_ids=cited,
                        context=context,
                    )
            except Exception:
                _log.exception("retrieved pages not written", observation=row.id)
                skipped += 1
                continue
            if wrote:
                written += 1
            else:
                skipped += 1


def _candidates(cursor: tuple[int, int], project_id: uuid.UUID | None, batch: int) -> Select[Any]:
    o, r = ai_observations.c, ai_retrieval_results.c
    query = (
        select(o.id, o.observed_at, o.workspace_id, o.project_id, o.engine_code, o.raw_payload_id)
        .where(
            o.raw_payload_id.is_not(None),
            cast(o.provider_extras["search_results"].astext, Integer) > 0,
            tuple_(o.raw_payload_id, o.id) > tuple_(*cursor),
            ~exists().where(r.observation_id == o.id, r.observed_at == o.observed_at),
        )
        .order_by(o.raw_payload_id, o.id)
        .limit(batch)
    )
    if project_id is not None:
        query = query.where(o.project_id == project_id)
    return query
