"""Reads of the Site footprint page (WP-78): where AI answers cite the whole site, not only the
tracked prompts. The data is DataForSEO's own database of AI answers (LLM Mentions): a modeled
sample, never our observation, and never part of Mention Rate, Citation Rate or any trend of the
tracked-prompt pages.

An optional field says in its description why it can be absent: a number that does not exist is
null with a reason, never a zero (rule R6)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from idraft.api.pagination import OffsetPageInfo
from idraft.api.schemas.common import Body

# The platform select of the other AI pages, plus `all`.
EngineChoice = Literal["all", "chatgpt_web", "google_ai_overview", "gemini_web", "google_ai_mode"]
SourcePlatform = Literal["google", "chat_gpt"]
BrandKind = Literal["own", "competitor", "added"]
Owner = Literal["own", "competitor", "third"]
FootprintState = Literal[
    "disabled", "no_market", "market_unavailable", "no_read", "reading", "ready"
]
PagesScope = Literal["own", "cited-with"]
PageSort = Literal[
    "-answers", "answers", "-volume", "volume", "-last_seen", "last_seen", "page", "-page"
]
PromptSort = Literal[
    "-volume", "volume", "-last_seen", "last_seen", "-pages", "pages", "prompt", "-prompt"
]
FirstPartyState = Literal["not_available_through_api", "unknown", "own_site_only"]
BrandDomain = Annotated[str, StringConstraints(min_length=3, max_length=255)]


class BrandRef(BaseModel):
    domain: str
    kind: BrandKind


class PlatformChoice(BaseModel):
    engine: EngineChoice
    in_source: bool = Field(description="False: the data source holds no answers of this engine.")
    reason: str | None = Field(description="Why not, when `in_source` is false.")


class MarketOut(BaseModel):
    platform: SourcePlatform
    location_code: int
    language_code: str
    note: str = Field(description="What limits this platform's data, in plain words.")
    responses: int | None = Field(
        description="Answers the provider holds for the market; null until a read has stored it."
    )


class PlatformCount(BaseModel):
    platform: SourcePlatform
    stored: int = Field(description="Answers kept from the last read.")
    total: int = Field(description="Answers the provider counted for the site.")
    volume: int | None = Field(
        description="Modeled demand of the answers; never added across platforms."
    )


class LastRead(BaseModel):
    id: UUID
    trigger: Literal["monthly", "manual"]
    finished_at: datetime
    cost_usd: Decimal | None = Field(description="Null when the provider reported none.")
    platforms: list[PlatformCount]


class Strip(BaseModel):
    answers: int
    volume: int | None = Field(description="Null under `all` (two algorithms) and with no answers.")
    volume_by_platform: dict[SourcePlatform, int]
    answers_by_platform: dict[SourcePlatform, int]
    pages: int
    top_share: float | None = Field(
        description="Share of answers citing the two most cited pages; null with no answers."
    )
    other_domains: int
    seen_recently: int = Field(
        description="Answers the sample saw again in the 30 days before the read."
    )


class MonthPoint(BaseModel):
    year: int
    month: int
    platform: SourcePlatform
    answers: int
    volume: int | None = Field(description="Null under `all`.")


class SourceMixOut(BaseModel):
    own: int
    competitor: int
    third: int
    total: int
    shares: list[float] | None = Field(description="Own, competitor, third; null with no links.")


class SectionOut(BaseModel):
    label: str
    answers: int
    pages: int


class DemandBandOut(BaseModel):
    platform: SourcePlatform
    counts: list[int] = Field(description="Under 100, 100 to 999, 1,000 to 9,999, 10,000 or more.")


class LastSeenMonthOut(BaseModel):
    month: str = Field(description="YYYY-MM.")
    series: dict[SourcePlatform, int]


class CoverageRow(BaseModel):
    engine: str
    sample: str | None = Field(description="What the data source holds; null when nothing.")
    search_console: str | None
    bing: str | None
    tracked: str | None = Field(description="Whether the project's own prompt tracking covers it.")


class FootprintOverview(BaseModel):
    brand: BrandRef
    state: FootprintState
    state_reason: str | None = Field(description="Plain words for any state but `ready`.")
    platform: EngineChoice
    in_source: bool
    in_source_reason: str | None
    platforms: list[PlatformChoice] = Field(
        description="All five choices, so the select can show them."
    )
    markets: list[MarketOut]
    estimate_usd: Decimal = Field(description="The most one read can cost now.")
    last_read: LastRead | None = Field(description="Null until a read has finished.")
    strip: Strip | None = Field(
        description="Null unless `state` is `ready` and the platform is in the source."
    )
    monthly: list[MonthPoint]
    source_mix: SourceMixOut | None
    sections: list[SectionOut]
    demand_bands: list[DemandBandOut]
    last_seen_months: list[LastSeenMonthOut]
    known_answers: int | None = Field(
        description="Answers already stored for a tracked competitor from the own site's read; "
        "null when none."
    )
    coverage: list[CoverageRow]


class PageRowOut(BaseModel):
    id: str
    url: str
    path: str
    title: str
    domain: str
    owner: Owner
    answers: int
    volume: int | None = Field(description="Null under `all`.")
    first_seen: date | None
    last_seen: date | None
    platforms: list[SourcePlatform]


class PagesMeta(BaseModel):
    scope: PagesScope
    brand: BrandRef
    answers: int = Field(description="Answers behind the rows.")


class PageList(BaseModel):
    data: list[PageRowOut]
    page: OffsetPageInfo
    meta: PagesMeta


class SourceOut(BaseModel):
    url: str
    title: str
    domain: str
    owner: Owner


class PromptRowOut(BaseModel):
    id: UUID
    question: str
    platforms: list[SourcePlatform]
    volume: int | None = Field(description="Null under `all`.")
    pages: int = Field(description="Your pages this answer cites.")
    sources: int
    fan_out: list[str] | None = Field(description="Queries the model fanned out to; ChatGPT only.")
    first_seen: date | None
    last_seen: date | None


class PromptList(BaseModel):
    data: list[PromptRowOut]
    page: OffsetPageInfo
    meta: PagesMeta


class PromptDetail(BaseModel):
    prompt: PromptRowOut
    excerpt: str
    sources: list[SourceOut]


class PageDetail(BaseModel):
    page: PageRowOut
    prompts: list[PromptRowOut]


class CompetitorOut(BaseModel):
    domain: str
    owner: Owner
    answers: int
    volume: int | None


class DomainOut(BaseModel):
    domain: str
    owner: Owner
    answers: int
    volume: int | None


class Competition(BaseModel):
    brand: BrandRef
    competitors: list[CompetitorOut] = Field(
        description="Tracked competitors with the answers that cite each in the same market."
    )
    co_domains: list[DomainOut]


class FirstPartySource(BaseModel):
    state: FirstPartyState
    detail: str


class FirstParty(BaseModel):
    brand: BrandRef
    search_console: FirstPartySource
    bing: FirstPartySource


class BrandRow(BaseModel):
    domain: str
    kind: BrandKind
    state: FootprintState
    last_read_at: datetime | None
    answers: int | None = Field(
        description="Answers the provider counted for the brand; null with no read."
    )


class BrandList(BaseModel):
    data: list[BrandRow]
    added: int
    limit: int


class BrandAdd(Body):
    domain: Annotated[str, StringConstraints(min_length=1, max_length=2048)] = Field(
        description="A domain or a web address; the page normalises it."
    )


class RefreshEstimate(BaseModel):
    brand: BrandRef
    estimate_usd: Decimal
    headroom_usd: Decimal | None = Field(description="Null when no budget applies.")
    blocked: str | None = Field(description="The first closed gate, when a read cannot start.")


class RefreshRequest(Body):
    brand: str | None = Field(default=None, description="Left out, the own site.")
    confirm_estimate_usd: Decimal = Field(
        ge=0, description="The amount shown to the person; a stale one is a 409."
    )


class RefreshAccepted(BaseModel):
    read_id: UUID
    created: bool = Field(description="False: a read of this brand was already under way.")
