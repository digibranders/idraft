"""One fan-out query in detail. Reading needs `data:read`; the membership dependency has already
refused a project outside the caller's scope. Its path shares the prefix of the list route
`/fanout-queries` and has no path parameter, so the two never match each other's requests."""

from __future__ import annotations

from dataclasses import replace
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import AfterValidator

from idraft.api.ai.fanout_detail import FanoutDetailService
from idraft.api.ai.source_routes import PROJECT, SCOPE, AnswerScope, CountryFilter, ReadData
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.ai_fanout_detail import FanoutQueryDetailResponse
from idraft.api.schemas.common import printable

router = APIRouter(prefix=f"{PROJECT}/ai", tags=["ai"])


def get_fanout_detail_service(
    resources: Annotated[Resources, Depends(get_resources)],
) -> FanoutDetailService:
    return FanoutDetailService(sources=resources.ai_sources)


Detail = Annotated[FanoutDetailService, Depends(get_fanout_detail_service)]


@router.get(
    "/fanout-queries/detail",
    summary="One fan-out query: its prompts, its pages and whether they reached your site",
    description=SCOPE
    + "The query is named by `normalized_text`, as `/fanout-queries` returns it. `404` when no "
    "counted answer in scope issued it; `filter[engine_code_in]` naming an engine that does not "
    "show its queries is `422 engine_has_no_fanout`. Gives the answers that issued it, the "
    "prompts (at most 50) and the other queries (at most 10) of those answers, the pages they "
    "retrieved (at most 20, with the answers that cited each: which query found which page is "
    "not stored, so these are the pages of the answers that issued it), what they did about your "
    "site (`own.answers_with_retrieval` is the denominator of `own.retrieved`: an answer "
    "ingested before retrieved pages were stored says nothing about it), the answers per week "
    "of the window, the words it adds to its prompts and the brands it names.",
)
async def fanout_query_detail(
    project_id: UUID,
    access: ReadData,
    service: Detail,
    scope: AnswerScope,
    normalized_text: Annotated[
        str,
        Query(
            min_length=1,
            max_length=1000,
            description="The query's normalized text: lower case, trimmed, inner whitespace as "
            "one space.",
        ),
        AfterValidator(printable),
    ],
    country_iso: CountryFilter = None,
) -> FanoutQueryDetailResponse:
    return await service.detail(
        access, project_id, replace(scope, country_iso=country_iso), text=normalized_text
    )
