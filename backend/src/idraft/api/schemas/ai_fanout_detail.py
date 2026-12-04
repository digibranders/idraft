"""The detail of one fan-out query (`GET .../ai/fanout-queries/detail`)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Final, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from idraft.api.schemas.ai_sources import DomainRole, FanoutMeta
from idraft.domain.ai_engines import EngineCode

# Each list names this many rows at most, the most answers first.
PROMPTS_MAX: Final = 50
CO_ISSUED_MAX: Final = 10
PAGES_MAX: Final = 20


class FanoutDetailPrompt(BaseModel):
    prompt_id: UUID
    text: str
    observations: int = Field(description="Answers of the prompt that issued the query.")


class FanoutCoIssued(BaseModel):
    query_text: str
    normalized_text: str
    observations: int = Field(description="Answers that issued both queries.")


class FanoutDetailPage(BaseModel):
    url_id: int
    url: str
    registrable_domain: str
    domain_role: DomainRole
    retrieved: int = Field(description="Answers that issued the query and retrieved the page.")
    cited: int = Field(description="Of those, the answers that cited it.")


class FanoutOwn(BaseModel):
    answers: int = Field(description="Answers that issued the query.")
    retrieved: int = Field(
        description="Of those, the answers that retrieved or cited a page of your site."
    )
    cited: int = Field(description="Of those, the answers that cited a page of your site.")
    answers_with_retrieval: int = Field(
        description="Of those, the answers whose retrieved pages are stored or that cited your "
        "site: the denominator of `retrieved`. An answer ingested before pages were stored says "
        "nothing about whether it retrieved your site."
    )


class FanoutBrand(BaseModel):
    entity_id: UUID
    name: str
    role: Literal["own", "competitor"]


class FanoutWeek(BaseModel):
    week_start: date
    observations: int = Field(description="Answers that issued the query that week.")
    answers: int = Field(description="Answers in scope that week.")


class FanoutQueryDetail(BaseModel):
    query_text: str = Field(description="The most common spelling of the query.")
    normalized_text: str
    engine_code: EngineCode
    observations: int = Field(description="Answers that issued the query.")
    first_seen_at: datetime
    last_seen_at: datetime
    prompts: list[FanoutDetailPrompt] = Field(
        description="The prompts whose answers issued it, most answers first, at most "
        f"{PROMPTS_MAX}."
    )
    co_issued: list[FanoutCoIssued] = Field(
        description="The other queries those answers issued, most answers first, at most "
        f"{CO_ISSUED_MAX}."
    )
    pages: list[FanoutDetailPage] = Field(
        description=f"The pages those answers retrieved, most first, at most {PAGES_MAX}."
    )
    own: FanoutOwn
    weeks: list[FanoutWeek] = Field(description="Every week of the window, quiet ones as 0.")
    added_words: list[str] = Field(
        description="The words of the query that none of its prompts contain."
    )
    brands: list[FanoutBrand] = Field(
        description="The project's brand and competitors the query names."
    )


class FanoutQueryDetailResponse(BaseModel):
    data: FanoutQueryDetail
    meta: FanoutMeta
