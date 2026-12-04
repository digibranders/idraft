"""The Fan-out queries page's reads by prompt and by answer. Reading needs `data:read`; the
membership dependency has already refused a project outside the caller's scope. The service comes
from a dependency in this file, built from `Resources`."""

from __future__ import annotations

from dataclasses import replace
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.exceptions import RequestValidationError

from idraft.api.ai.fanout_prompts import FanoutPromptService
from idraft.api.ai.source_routes import PROJECT, AnswerScope, CountryFilter, ReadData
from idraft.api.pagination import OFFSET_MAX, Offset, OffsetParams
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.ai_fanout_prompts import (
    ANSWERS_LIMIT_MAX,
    FanoutAnswerPage,
    FanoutPromptPage,
    FanoutPromptSort,
)
from idraft.api.schemas.common import QueryText

router = APIRouter(prefix=f"{PROJECT}/ai", tags=["ai"])


def get_fanout_prompts(
    resources: Annotated[Resources, Depends(get_resources)],
) -> FanoutPromptService:
    return FanoutPromptService(sessions=resources.sessions)


Prompts = Annotated[FanoutPromptService, Depends(get_fanout_prompts)]


def answers_page(
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
    limit: Annotated[int, Query(ge=1, le=ANSWERS_LIMIT_MAX)] = ANSWERS_LIMIT_MAX,
) -> OffsetParams:
    return OffsetParams(offset=offset, limit=limit)


@router.get(
    "/fanout-prompts",
    summary="The prompts whose answers ChatGPT searched for, with what each searched",
    description="One row per prompt with at least one counted answer in the window (the answers "
    "the prompts summary counts, on the engines that show their searches: ChatGPT; "
    "`filter[engine_code_in]` naming another is `422 engine_has_no_fanout`). Per prompt: its "
    "answers, those that issued a fan-out query (`answers_with_fanout`) and the mean number "
    "they issued (`fanout_mean`, null when none did, never 0), and from the stored lists the "
    "different queries, those every searching answer issued (`stable_queries`, null when fewer "
    "than 2 answers searched) and the most issued one. A list the 16 KB bound cut keeps its "
    "first queries, so those counts read what was stored. `own_retrieved` and `own_cited` count "
    "the answers that searched and retrieved or cited your site (a cited page was read). "
    "`sort` orders the rows (default `-answers_with_fanout`, ties by prompt id; a null mean is "
    "last either way); `filter[q]` keeps the prompts whose text holds the given text, case "
    "folded. Offset pages. `meta` counts all the answers in scope, not those the search keeps.",
)
async def fanout_prompts(
    project_id: UUID,
    access: ReadData,
    prompts: Prompts,
    scope: AnswerScope,
    page: Offset,
    sort: FanoutPromptSort = "-answers_with_fanout",
    q: Annotated[QueryText | None, Query(alias="filter[q]")] = None,
    country_iso: CountryFilter = None,
) -> FanoutPromptPage:
    return await prompts.fanout_prompts(
        access,
        project_id,
        replace(scope, country_iso=country_iso),
        sort=sort,
        search=q,
        page=page,
    )


@router.get(
    "/fanout-answers",
    summary="The answers of one prompt with the fan-out queries each issued",
    description="The counted answers of the prompt `filter[prompt_id]` names (required: "
    "`422` without it; the prompt may be archived or branded), newest first, offset pages of "
    "at most 50. Per answer: the queries issued (`fanout_count`, before the 16 KB bound), the "
    "stored list in the order issued (`truncated` when it is shorter), the retrieved pages "
    "stored for it (0 for an answer ingested before they were kept, which says nothing of "
    "whether it searched) and whether it retrieved and cited your site.",
)
async def fanout_answers(
    project_id: UUID,
    access: ReadData,
    prompts: Prompts,
    scope: AnswerScope,
    page: Annotated[OffsetParams, Depends(answers_page)],
) -> FanoutAnswerPage:
    if scope.prompt_id is None:
        raise RequestValidationError(
            [
                {
                    "loc": ("query", "filter[prompt_id]"),
                    "type": "missing",
                    "msg": "`filter[prompt_id]` is required.",
                }
            ]
        )
    return await prompts.fanout_answers(access, project_id, scope, page=page)
