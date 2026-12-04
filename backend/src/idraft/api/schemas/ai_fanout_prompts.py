"""Response models of the Fan-out queries page's reads by prompt and by answer."""

from __future__ import annotations

from datetime import datetime
from typing import Final, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from idraft.api.pagination import OffsetPageInfo
from idraft.api.schemas.ai_sources import FanoutMeta
from idraft.domain.ai_engines import EngineCode

FanoutPromptSort = Literal[
    "-answers_with_fanout",
    "answers_with_fanout",
    "-distinct_queries",
    "distinct_queries",
    "-fanout_mean",
    "fanout_mean",
    "text",
    "-text",
]

# The most answers of one prompt a page lists.
ANSWERS_LIMIT_MAX: Final = 50


class FanoutPromptRow(BaseModel):
    prompt_id: UUID
    text: str
    answers: int = Field(description="Valid answers of the prompt in scope.")
    answers_with_fanout: int = Field(description="Of those, the answers that issued a query (F1).")
    fanout_mean: float | None = Field(
        description="Mean queries issued over the answers that issued any (F2); null when none."
    )
    distinct_queries: int = Field(
        description="Different normalized query texts the answers stored (a cut list keeps its "
        "first queries only)."
    )
    stable_queries: int | None = Field(
        description="Queries stored by every answer that issued one; null when fewer than 2 "
        "answers issued one."
    )
    top_query: str | None = Field(description="The most common spelling of the most issued query.")
    top_query_observations: int | None = Field(description="Answers that issued `top_query`.")
    own_retrieved: int = Field(
        description="Answers that issued a query and retrieved your site (a cited page was read)."
    )
    own_cited: int = Field(description="Answers that issued a query and cited your site.")


class FanoutPromptPage(BaseModel):
    data: list[FanoutPromptRow]
    page: OffsetPageInfo
    meta: FanoutMeta


class FanoutAnswerRow(BaseModel):
    observation_id: str = Field(description="The answer's 64-bit id, as a string.")
    observed_at: datetime
    engine_code: EngineCode
    fanout_count: int = Field(description="Queries issued, before the 16 KB bound.")
    queries: list[str] = Field(description="The stored list, in the order issued.")
    truncated: bool = Field(description="The stored list is shorter than `fanout_count`.")
    retrieved: int = Field(description="Stored retrieved pages.")
    own_retrieved: bool
    own_cited: bool


class FanoutAnswerPage(BaseModel):
    data: list[FanoutAnswerRow]
    page: OffsetPageInfo
    meta: FanoutMeta
