"""The Site footprint page (WP-78; the design preview's #/footprint). Reading needs `data:read`,
asking for a read `runs:trigger`, and adding or removing a site `projects:write`.

The prefix is `site-footprint`, never `fp`, which already means first party."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query, Response
from pydantic import AfterValidator

from idraft.api.ai.site_footprint import FootprintQuery, SiteFootprintService
from idraft.api.ai.source_routes import PROJECT, ReadData
from idraft.api.pagination import Offset
from idraft.api.permissions import Permission
from idraft.api.request_info import Info
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.ai_site_footprint import (
    EngineChoice,
    FootprintBrandAdd,
    FootprintBrandList,
    FootprintBrandRow,
    FootprintCompetition,
    FootprintFirstParty,
    FootprintOverview,
    FootprintPageDetail,
    FootprintPageList,
    FootprintPromptDetail,
    FootprintPromptList,
    FootprintRefreshAccepted,
    FootprintRefreshEstimate,
    FootprintRefreshRequest,
    PageSort,
    PagesScope,
    PromptSort,
)
from idraft.api.schemas.common import printable
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.api.workspaces.dependencies import require_permission

router = APIRouter(prefix=f"{PROJECT}/ai/site-footprint", tags=["ai"])

TriggerRuns = Annotated[WorkspaceAccess, Depends(require_permission(Permission.RUNS_TRIGGER))]
WriteProjects = Annotated[WorkspaceAccess, Depends(require_permission(Permission.PROJECTS_WRITE))]


def get_footprint(resources: Annotated[Resources, Depends(get_resources)]) -> SiteFootprintService:
    return resources.ai_site_footprint


Footprint = Annotated[SiteFootprintService, Depends(get_footprint)]


def footprint_query(
    brand: Annotated[
        str | None,
        Query(
            max_length=255,
            description="A domain the project holds: its own site (the default), a tracked "
            "competitor or a site added on this page. Any other is a 404.",
        ),
    ] = None,
    platform: Annotated[
        EngineChoice,
        Query(
            description="`all` (the default) or one engine of the platform select. The source "
            "holds Google AI Overview and ChatGPT only; the others answer `in_source: false`."
        ),
    ] = "all",
) -> FootprintQuery:
    return FootprintQuery(brand=brand, platform=platform)


Scope = Annotated[FootprintQuery, Depends(footprint_query)]

SOURCE = (
    "DataForSEO's own database of AI answers (LLM Mentions): a modeled sample refreshed about "
    "every 60 days, never our observation and never part of Mention Rate, Citation Rate or any "
    "trend of the tracked prompts. Modeled demand is never added across platforms. "
)


@router.get(
    "",
    summary="The Site footprint overview: the strip, the trend and the cards of one brand",
    description=SOURCE
    + "Every number is counted from the stored answers of the brand's latest finished read, "
    "with the provider's total beside the stored count. `state` says why there are no numbers: "
    "`disabled`, `no_market`, `market_unavailable`, `no_read`, `reading`.",
)
async def overview(
    project_id: UUID, access: ReadData, service: Footprint, query: Scope
) -> FootprintOverview:
    return await service.overview(access, project_id, query)


@router.get(
    "/pages",
    summary="Pages of the site that answers cite, or other sites' pages in the same answers",
    description=SOURCE + "Offset pages; sort and search run on the server.",
)
async def pages(
    project_id: UUID,
    access: ReadData,
    service: Footprint,
    query: Scope,
    page: Offset,
    scope: PagesScope = "own",
    q: Annotated[Annotated[str, AfterValidator(printable)] | None, Query(max_length=200)] = None,
    sort: PageSort = "-answers",
) -> FootprintPageList:
    return await service.pages(access, project_id, query, which=scope, q=q, sort=sort, page=page)


@router.get(
    "/pages/{page_id}",
    summary="One page: the prompts that cite it",
    description=SOURCE,
)
async def page_detail(
    project_id: UUID,
    access: ReadData,
    service: Footprint,
    query: Scope,
    page_id: Annotated[str, Path(min_length=1, max_length=64)],
) -> FootprintPageDetail:
    return await service.page_detail(access, project_id, query, page_id)


@router.get(
    "/prompts",
    summary="Answers that cite the site, with their modeled demand and pages",
    description=SOURCE + "Offset pages; sort and search run on the server.",
)
async def prompts(
    project_id: UUID,
    access: ReadData,
    service: Footprint,
    query: Scope,
    page: Offset,
    q: Annotated[Annotated[str, AfterValidator(printable)] | None, Query(max_length=200)] = None,
    sort: PromptSort = "-volume",
) -> FootprintPromptList:
    return await service.prompts(access, project_id, query, q=q, sort=sort, page=page)


@router.get(
    "/prompts/{answer_id}",
    summary="One answer: its excerpt and its sources, with the site's pages marked",
    description=SOURCE,
)
async def prompt_detail(
    project_id: UUID, answer_id: UUID, access: ReadData, service: Footprint, query: Scope
) -> FootprintPromptDetail:
    return await service.prompt_detail(access, project_id, query, answer_id)


@router.get(
    "/competition",
    summary="Tracked competitors with their answer counts, and the domains cited beside the site",
    description=SOURCE,
)
async def competition(
    project_id: UUID, access: ReadData, service: Footprint, query: Scope
) -> FootprintCompetition:
    return await service.competition(access, project_id, query)


@router.get(
    "/first-party",
    summary="What Search Console and Bing report on AI answers, as far as it can be read",
    description="Real figures only: a source whose report cannot be read through its API says "
    "so, and any brand but the own site answers `own_site_only`.",
)
async def first_party(
    project_id: UUID, access: ReadData, service: Footprint, query: Scope
) -> FootprintFirstParty:
    return await service.first_party(access, project_id, query)


@router.get(
    "/brands",
    summary="The own site, the tracked competitors and the sites added on this page",
    description="Each with its kind, its state and its latest read. At most 5 sites are added.",
)
async def brands(project_id: UUID, access: ReadData, service: Footprint) -> FootprintBrandList:
    return await service.brands(access, project_id)


@router.post(
    "/brands",
    status_code=201,
    summary="Add a site to look at",
    description="The domain is normalised: scheme, `www.`, path and trailing dot dropped, lower "
    "case, a real host under a public suffix. The own site, a tracked competitor, a site "
    "already added or a sixth added site is a problem document.",
)
async def add_brand(
    project_id: UUID, body: FootprintBrandAdd, access: WriteProjects, service: Footprint, info: Info
) -> FootprintBrandRow:
    return await service.add_brand(access, project_id, body.domain, info)


@router.delete(
    "/brands",
    status_code=204,
    summary="Remove an added site",
    description="Its past reads stay for the cost history and are no longer shown.",
)
async def remove_brand(
    project_id: UUID,
    access: WriteProjects,
    service: Footprint,
    info: Info,
    domain: Annotated[str, Query(min_length=1, max_length=2048)],
) -> Response:
    await service.remove_brand(access, project_id, domain, info)
    return Response(status_code=204)


@router.get(
    "/refresh-estimate",
    summary="The most one read of a brand can cost now, with the budget headroom",
    description="Worst case: every call at its request price and every row the caps allow. "
    "`blocked` names the first closed gate when a read cannot start.",
)
async def refresh_estimate(
    project_id: UUID,
    access: TriggerRuns,
    service: Footprint,
    brand: Annotated[str | None, Query(max_length=255)] = None,
) -> FootprintRefreshEstimate:
    return await service.refresh_estimate(access, project_id, brand)


@router.post(
    "/refresh",
    status_code=202,
    summary="Ask for a read of a brand now",
    description="`confirm_estimate_usd` is the amount shown to the person; a different current "
    "estimate is a 409 carrying it. A brand the project does not hold is a 404 and calls the "
    "provider for nothing. One read is under way per brand: asking again returns it and bills "
    "nothing.",
)
async def refresh(
    project_id: UUID,
    body: FootprintRefreshRequest,
    access: TriggerRuns,
    service: Footprint,
    info: Info,
) -> FootprintRefreshAccepted:
    return await service.refresh(access, project_id, body, info)
