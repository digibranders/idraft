"""The pages ChatGPT retrieved while answering, by domain or by page (WP-57 BE-SOURCES-13)."""

from __future__ import annotations

from collections.abc import Sequence
from typing import cast
from uuid import UUID

from idraft.api.ai import retrieval_repository as repository
from idraft.api.ai.sources import (
    FANOUT_ENGINES,
    NO_FANOUT,
    SourceQuery,
    SourceService,
    scoped,
    shown_engines,
)
from idraft.api.pagination import OffsetPageInfo, OffsetParams
from idraft.api.problems import EngineHasNoFanoutError
from idraft.api.schemas.ai_retrieval import (
    RetrievalLevel,
    RetrievalMeta,
    RetrievalPage,
    RetrievalRow,
)
from idraft.api.schemas.ai_sources import DomainRole
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.domain.ai_engines import PROMPT_ENGINES, EngineCode


class RetrievalService(SourceService):
    """Shares the source reads' transaction (one snapshot, no nested loops over the wide join)."""

    async def retrieval_results(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        query: SourceQuery,
        *,
        level: RetrievalLevel,
        roles: Sequence[DomainRole] | None,
        never_cited: bool,
        q: str | None,
        sort: str,
        page: OffsetParams,
    ) -> RetrievalPage:
        """The retrieved domains, or pages, of the counted answers. An engine that does not show
        its searches is refused, never read as zero."""
        engines = shown_engines(query.engine_codes) if query.engine_codes else list(FANOUT_ENGINES)
        async with self._transaction(access) as db:
            # The project is looked up first: an unknown or deleted one is 404 whatever engines
            # the request names.
            now = await scoped(db, access, project_id, query, engines)
            refused = [code for code in engines if code in NO_FANOUT]
            if refused:
                raise EngineHasNoFanoutError(
                    "These engines do not show the queries they issue.", engine_codes=refused
                )
            rows, total = await repository.retrieval_counts(
                db,
                now.scope,
                by_page=level == "page",
                roles=roles,
                never_cited=never_cited,
                q=q,
                sort=sort,
                offset=page.offset,
                limit=page.limit,
            )
            counts = await repository.retrieval_totals(db, now.scope)
        by_page = level == "page"
        return RetrievalPage(
            data=[
                RetrievalRow(
                    registrable_domain=row.registrable_domain,
                    domain_role=cast(DomainRole, row.domain_role),
                    role_entity_id=row.role_entity_id,
                    url_id=row.url_id,
                    url=row.url,
                    title=row.title,
                    retrieved=row.retrieved,
                    cited=row.cited,
                    pages=None if by_page else row.pages,
                    fanout_queries=row.fanout_queries,
                    first_seen_at=row.first_seen_at,
                    last_seen_at=row.last_seen_at,
                )
                for row in rows
            ],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=total),
            meta=RetrievalMeta(
                window=now.window,
                engine_codes=[EngineCode(code) for code in engines],
                level=level,
                answers=counts.answers,
                answers_with_fanout=counts.answers_with_fanout,
                answers_with_retrieval=counts.answers_with_retrieval,
                answers_not_stored=counts.answers_not_stored,
                engines_without_fanout=[
                    EngineCode(code) for code in NO_FANOUT if EngineCode(code) in PROMPT_ENGINES
                ],
            ),
        )
