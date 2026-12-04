"""The Fan-out queries page's reads by prompt and by answer (docs/16 F1 and F2): what each prompt's
answers searched for, and the answers of one prompt with the queries they issued."""

from __future__ import annotations

from dataclasses import asdict
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai import fanout_prompt_repository as repository
from idraft.api.ai.source_repository import fanout_totals
from idraft.api.ai.sources import (
    FANOUT_ENGINES,
    NO_FANOUT,
    Scoped,
    SourceQuery,
    SourceService,
    scoped,
    shown_engines,
)
from idraft.api.pagination import OffsetPageInfo, OffsetParams
from idraft.api.problems import EngineHasNoFanoutError
from idraft.api.schemas.ai_fanout_prompts import (
    FanoutAnswerPage,
    FanoutAnswerRow,
    FanoutPromptPage,
    FanoutPromptRow,
    FanoutPromptSort,
)
from idraft.api.schemas.ai_sources import FanoutMeta
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.domain.ai_engines import PROMPT_ENGINES, EngineCode


class FanoutPromptService(SourceService):
    """Reads in one `REPEATABLE READ` snapshot, so a page and its `meta` agree (`SourceService`)."""

    async def _scope(
        self, db: AsyncSession, access: WorkspaceAccess, project_id: UUID, query: SourceQuery
    ) -> tuple[Scoped, list[str]]:
        """The request's scope on the engines that show their searches; one that does not is
        refused, never read as zero. The project is looked up first: an unknown or deleted one
        is 404 whatever engines the request names."""
        engines = shown_engines(query.engine_codes) if query.engine_codes else list(FANOUT_ENGINES)
        now = await scoped(db, access, project_id, query, engines)
        refused = [code for code in engines if code in NO_FANOUT]
        if refused:
            raise EngineHasNoFanoutError(
                "These engines do not show the queries they issue.", engine_codes=refused
            )
        return now, engines

    async def _meta(
        self, db: AsyncSession, now: Scoped, query: SourceQuery, engines: list[str]
    ) -> FanoutMeta:
        counts = await fanout_totals(db, now.scope)
        return FanoutMeta(
            window=now.window,
            include_branded=query.include_branded,
            engine_codes=[EngineCode(code) for code in engines],
            # Every prompt is listed, however few answers issued the same query.
            min_support=1,
            answers=counts.answers,
            answers_with_fanout=counts.answers_with_fanout,
            answers_truncated=counts.answers_truncated,
            engines_without_fanout=[
                EngineCode(code) for code in NO_FANOUT if EngineCode(code) in PROMPT_ENGINES
            ],
        )

    async def fanout_prompts(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        query: SourceQuery,
        *,
        sort: FanoutPromptSort,
        search: str | None,
        page: OffsetParams,
    ) -> FanoutPromptPage:
        """One row per prompt with a counted answer."""
        async with self._transaction(access) as db:
            now, engines = await self._scope(db, access, project_id, query)
            rows, total = await repository.prompt_counts(
                db,
                now.scope,
                sort=sort.removeprefix("-"),
                descending=sort.startswith("-"),
                search=search,
                offset=page.offset,
                limit=page.limit,
            )
            meta = await self._meta(db, now, query, engines)
        return FanoutPromptPage(
            data=[FanoutPromptRow(**asdict(row)) for row in rows],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=total),
            meta=meta,
        )

    async def fanout_answers(
        self, access: WorkspaceAccess, project_id: UUID, query: SourceQuery, *, page: OffsetParams
    ) -> FanoutAnswerPage:
        """The counted answers of the prompt `query.prompt_id` names, newest first."""
        async with self._transaction(access) as db:
            now, engines = await self._scope(db, access, project_id, query)
            rows, total = await repository.answer_records(
                db, now.scope, offset=page.offset, limit=page.limit
            )
            meta = await self._meta(db, now, query, engines)
        return FanoutAnswerPage(
            data=[
                FanoutAnswerRow(
                    observation_id=str(row.observation_id),
                    observed_at=row.observed_at,
                    engine_code=EngineCode(row.engine_code),
                    fanout_count=row.fanout_count,
                    queries=list(row.queries),
                    truncated=row.truncated,
                    retrieved=row.retrieved,
                    own_retrieved=row.own_retrieved,
                    own_cited=row.own_cited,
                )
                for row in rows
            ],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=total),
            meta=meta,
        )
