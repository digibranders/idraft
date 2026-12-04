"""One fan-out query in detail: which answers issued it, for which prompts, beside which other
queries, which pages those answers retrieved and cited, whether they reached the project's own
site, and what its wording says (the words it adds, the brands it names). Over the same scope and
answers as the list of fan-out queries."""

from __future__ import annotations

from typing import Literal, cast
from uuid import UUID

from idraft.api.ai import fanout_detail_repository as detail
from idraft.api.ai import fanout_repository, source_repository
from idraft.api.ai.fanout_wording import added_words, brands_named
from idraft.api.ai.sources import (
    FANOUT_ENGINES,
    NO_FANOUT,
    SourceQuery,
    SourceService,
    scoped,
    shown_engines,
)
from idraft.api.ai.summary import summary_weeks
from idraft.api.problems import EngineHasNoFanoutError, NotFoundError
from idraft.api.schemas.ai_fanout_detail import (
    FanoutBrand,
    FanoutCoIssued,
    FanoutDetailPage,
    FanoutDetailPrompt,
    FanoutOwn,
    FanoutQueryDetail,
    FanoutQueryDetailResponse,
    FanoutWeek,
)
from idraft.api.schemas.ai_sources import DomainRole, FanoutMeta
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.domain.ai_engines import PROMPT_ENGINES, EngineCode


class FanoutDetailService:
    def __init__(self, *, sources: SourceService) -> None:
        self._sources = sources

    async def detail(
        self, access: WorkspaceAccess, project_id: UUID, query: SourceQuery, *, text: str
    ) -> FanoutQueryDetailResponse:
        """The detail of the query with this normalized text; `404` when no counted answer in
        scope issued it, `422` when a requested engine does not show its queries."""
        engines = shown_engines(query.engine_codes) if query.engine_codes else list(FANOUT_ENGINES)
        async with self._sources._transaction(access) as db:
            # The project is looked up first: an unknown or deleted one is 404 whatever engines
            # the request names.
            now = await scoped(db, access, project_id, query, engines)
            refused = [code for code in engines if code in NO_FANOUT]
            if refused:
                raise EngineHasNoFanoutError(
                    "These engines do not show the queries they issue.", engine_codes=refused
                )
            found = await detail.head(db, now.scope, text)
            if found is None:
                raise NotFoundError
            engine = found.engine_code
            prompts = await detail.prompts(db, now.scope, text, engine)
            beside = await detail.co_issued(db, now.scope, text, engine)
            pages = await detail.pages(db, now.scope, text, engine)
            reach = await detail.own(db, now.scope, text, engine)
            weekly = await detail.weeks(db, now.scope, text, engine, now.window.timezone)
            brands = await fanout_repository.brands(db, now.scope)
            counts = await source_repository.fanout_totals(db, now.scope)
        named = brands_named(found.query_text, {brand.entity_id: brand.names for brand in brands})
        by_id = {brand.entity_id: brand for brand in brands}
        return FanoutQueryDetailResponse(
            data=FanoutQueryDetail(
                query_text=found.query_text,
                normalized_text=text,
                engine_code=EngineCode(engine),
                observations=found.observations,
                first_seen_at=found.first_seen_at,
                last_seen_at=found.last_seen_at,
                prompts=[
                    FanoutDetailPrompt(
                        prompt_id=row.prompt_id, text=row.text, observations=row.observations
                    )
                    for row in prompts
                ],
                co_issued=[
                    FanoutCoIssued(
                        query_text=row.query_text,
                        normalized_text=row.normalized_text,
                        observations=row.observations,
                    )
                    for row in beside
                ],
                pages=[
                    FanoutDetailPage(
                        url_id=row.url_id,
                        url=row.url,
                        registrable_domain=row.registrable_domain,
                        domain_role=cast(DomainRole, row.domain_role),
                        retrieved=row.retrieved,
                        cited=row.cited,
                    )
                    for row in pages
                ],
                own=FanoutOwn(
                    answers=reach.answers,
                    retrieved=reach.retrieved,
                    cited=reach.cited,
                    answers_with_retrieval=reach.with_retrieval,
                ),
                weeks=[
                    FanoutWeek(
                        week_start=week,
                        observations=weekly.get(week, (0, 0))[0],
                        answers=weekly.get(week, (0, 0))[1],
                    )
                    for week in summary_weeks(now.first, now.last)
                ],
                added_words=added_words(found.query_text, [row.text for row in prompts]),
                brands=[
                    FanoutBrand(
                        entity_id=entity_id,
                        name=by_id[entity_id].name,
                        role=cast(Literal["own", "competitor"], by_id[entity_id].role),
                    )
                    for entity_id in named
                ],
            ),
            meta=FanoutMeta(
                window=now.window,
                include_branded=query.include_branded,
                engine_codes=[EngineCode(code) for code in engines],
                min_support=1,
                answers=counts.answers,
                answers_with_fanout=counts.answers_with_fanout,
                answers_truncated=counts.answers_truncated,
                engines_without_fanout=[
                    EngineCode(code) for code in NO_FANOUT if EngineCode(code) in PROMPT_ENGINES
                ],
            ),
        )
