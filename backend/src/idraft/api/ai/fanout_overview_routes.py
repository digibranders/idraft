"""The Fan-out queries page's overview. Reading needs `data:read`; the membership dependency has
already refused a project outside the caller's scope."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends

from idraft.api.ai.fanout_overview import FanoutOverviewService
from idraft.api.ai.source_routes import PROJECT, SCOPE, AnswerScope, ReadData
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.ai_fanout_overview import FanoutOverview

router = APIRouter(prefix=f"{PROJECT}/ai", tags=["ai"])


def get_fanout_overview(
    resources: Annotated[Resources, Depends(get_resources)],
) -> FanoutOverviewService:
    return FanoutOverviewService(sessions=resources.sessions)


Overview = Annotated[FanoutOverviewService, Depends(get_fanout_overview)]


@router.get(
    "/fanout-overview",
    summary="How often answers searched, how many queries they issued and what the queries say",
    description=SCOPE
    + "Totals over the answers of the platforms that show their searches (ChatGPT): the answers "
    "that issued a query, the mean and the most issued by one answer (`fanout_mean` is null "
    "when no answer searched), the different queries, the answers with stored retrieved pages, "
    "the answers whose provider listed results that are not stored yet (`answers_not_stored`), "
    "and the answers that searched and retrieved or cited your site. `weeks` and `histogram` "
    "(six buckets, in order) split the same answers. `engines` lists every platform a prompt is "
    "asked on, those that show searches first; the others have null fan-out columns, never zero. "
    "`added_words` and `brands` are read from the wording of at most 2,000 distinct queries, "
    "the most issued (`queries_scanned`, against `totals.distinct_queries`).",
)
async def fanout_overview(
    project_id: UUID, access: ReadData, service: Overview, scope: AnswerScope
) -> FanoutOverview:
    return await service.overview(access, project_id, scope)
