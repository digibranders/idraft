"""Pages the engines retrieved while answering.

WP-57 (retrieval-fanout) fills this router; api/main.py includes it already (docs/ai-visibility/
MASTER-PLAN.md section 3.3). Its service comes from a dependency in this file, built from
`Resources`, so resources.py and main.py stay as they are.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import AfterValidator

from idraft.api.ai.retrieval import RetrievalService
from idraft.api.ai.source_routes import PROJECT, AnswerScope, ReadData
from idraft.api.pagination import Commas, Offset
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.ai_retrieval import (
    RetrievalCited,
    RetrievalLevel,
    RetrievalPage,
    RetrievalSort,
)
from idraft.api.schemas.ai_sources import DomainRole
from idraft.api.schemas.common import printable

router = APIRouter(prefix=f"{PROJECT}/ai", tags=["ai"])


def get_retrieval(resources: Annotated[Resources, Depends(get_resources)]) -> RetrievalService:
    return RetrievalService(sessions=resources.sessions)


Retrieval = Annotated[RetrievalService, Depends(get_retrieval)]


@router.get(
    "/retrieval-results",
    summary="The domains or pages ChatGPT retrieved while answering, and whether it cited them",
    description="Over `from` to `to` (default the 28 days ending today; at most 92, "
    "`422 window_too_large`), the answers the prompts summary counts. Engines that show their "
    "searches: ChatGPT; `filter[engine_code_in]` naming another is `422 engine_has_no_fanout`, "
    "and `meta.engines_without_fanout` lists them so they read as not exposed, never zero. One "
    "row per registrable domain (`level=domain`, default) or per page (`level=page`), by role "
    "and entity: `retrieved` is the answers that retrieved it and `cited` those that went on "
    "to cite it (an answer once, whatever the pages). `filter[cited]=never` keeps what was "
    "retrieved and cited in no answer. `q` searches the registrable domain, or the URL of a "
    "page. `fanout_queries` is how many different queries the answers that retrieved it "
    "issued: which query found which page is not stored. `meta.answers_with_retrieval` is the "
    "denominator of `retrieved`; `meta.answers_not_stored` counts the answers the provider "
    "listed results for and that have none stored (the backfill has not reached them), so the "
    "rows are partial. Offset pages; `sort` is `-retrieved` (default), `retrieved`, `-cited`, "
    "`cited`, `-fanout_queries`, `fanout_queries`, `name` or `-name`.",
)
async def retrieval_results(
    project_id: UUID,
    access: ReadData,
    service: Retrieval,
    scope: AnswerScope,
    page: Offset,
    level: RetrievalLevel = "domain",
    roles: Annotated[
        list[DomainRole] | None,
        Commas,
        Query(alias="filter[domain_role]", max_length=3, description="Roles to keep, commas."),
    ] = None,
    cited: Annotated[
        RetrievalCited | None,
        Query(alias="filter[cited]", description="`never`: retrieved and cited in no answer."),
    ] = None,
    q: Annotated[
        Annotated[str, AfterValidator(printable)] | None, Query(min_length=1, max_length=200)
    ] = None,
    sort: RetrievalSort = "-retrieved",
) -> RetrievalPage:
    return await service.retrieval_results(
        access,
        project_id,
        scope,
        level=level,
        roles=roles,
        never_cited=cited == "never",
        q=q.strip() if q else None,
        sort=sort,
        page=page,
    )
