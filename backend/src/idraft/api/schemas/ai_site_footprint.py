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


class FootprintBrandRef(BaseModel):
    domain: str
    kind: BrandKind


class FootprintPlatformChoice(BaseModel):
    engine: EngineChoice
    in_source: bool = Field(description="False: the data source holds no answers of this engine.")
    reason: str | None = Field(description="Why not, when `in_source` is false.")


class FootprintMarketOut(BaseModel):
    platform: SourcePlatform
    location_code: int
    language_code: str
    note: str = Field(description="What limits this platform's data, in plain words.")
    responses: int | None = Field(
        description="Answers the provider holds for the market; null until a read has stored it."
    )


class FootprintPlatformCount(BaseModel):
    platform: SourcePlatform
    stored: int = Field(description="Answers kept from the last read.")
    total: int = Field(description="Answers the provider counted for the site.")
    volume: int | None = Field(
        description="Modeled demand of the answers; never added across platforms."
    )


class FootprintLastRead(BaseModel):
    id: UUID
    trigger: Literal["monthly", "manual"]
    finished_at: datetime
    cost_usd: Decimal | None = Field(description="Null when the provider reported none.")
    platforms: list[FootprintPlatformCount]


class FootprintFailedRead(BaseModel):
    kind: str = Field(description="`invalid_request`, `auth`, `gate_budget`, and so on.")
    reason: str = Field(description="A sentence for the page, with what the read cost.")
    finished_at: datetime | None
    cost_usd: Decimal | None = Field(description="Null when nothing was charged.")


class FootprintStrip(BaseModel):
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


class FootprintMonthPoint(BaseModel):
    year: int
    month: int
    platform: SourcePlatform
    answers: int
    volume: int | None = Field(description="Null under `all`.")


class FootprintSourceMixOut(BaseModel):
    own: int
    competitor: int
    third: int
    total: int
    shares: list[float] | None = Field(description="Own, competitor, third; null with no links.")


class FootprintSectionOut(BaseModel):
    label: str
    answers: int
    pages: int


class FootprintDemandBandOut(BaseModel):
    platform: SourcePlatform
    counts: list[int] = Field(description="Under 100, 100 to 999, 1,000 to 9,999, 10,000 or more.")


class FootprintLastSeenMonthOut(BaseModel):
    month: str = Field(description="YYYY-MM.")
    series: dict[SourcePlatform, int]


class FootprintCoverageRow(BaseModel):
    engine: str
    sample: str | None = Field(description="What the data source holds; null when nothing.")
    search_console: str | None
    bing: str | None
    tracked: str | None = Field(description="Whether the project's own prompt tracking covers it.")


class FootprintOverview(BaseModel):
    brand: FootprintBrandRef
    state: FootprintState
    state_reason: str | None = Field(description="Plain words for any state but `ready`.")
    platform: EngineChoice
    in_source: bool
    in_source_reason: str | None
    platforms: list[FootprintPlatformChoice] = Field(
        description="All five choices, so the select can show them."
    )
    markets: list[FootprintMarketOut]
    estimate_usd: Decimal = Field(description="The most one read can cost now.")
    last_read: FootprintLastRead | None = Field(description="Null until a read has finished.")
    failed_read: FootprintFailedRead | None = Field(
        description="The brand's newest read when it failed and nothing newer is under way or done."
    )
    strip: FootprintStrip | None = Field(
        description="Null unless `state` is `ready` and the platform is in the source."
    )
    monthly: list[FootprintMonthPoint]
    source_mix: FootprintSourceMixOut | None
    source_mix_by_platform: dict[str, FootprintSourceMixOut] | None = Field(
        description="Under `all` only: the mix per platform, keyed `google` and `chat_gpt`."
    )
    sections: list[FootprintSectionOut]
    demand_bands: list[FootprintDemandBandOut]
    last_seen_months: list[FootprintLastSeenMonthOut]
    known_answers: int | None = Field(
        description="Answers already stored for a tracked competitor from the own site's read; "
        "null when none."
    )
    coverage: list[FootprintCoverageRow]


class FootprintPageRowOut(BaseModel):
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


class FootprintPagesMeta(BaseModel):
    scope: PagesScope
    brand: FootprintBrandRef
    answers: int = Field(description="Answers behind the rows.")
    other_total: int | None = Field(
        default=None,
        description="Pages routes only: rows of the other list (`cited-with` when `scope` is "
        "`own`, and the reverse) for the same platform and brand, ignoring search text.",
    )


class FootprintPageList(BaseModel):
    data: list[FootprintPageRowOut]
    page: OffsetPageInfo
    meta: FootprintPagesMeta


class FootprintSourceOut(BaseModel):
    url: str
    title: str
    domain: str
    owner: Owner


class FootprintPromptRowOut(BaseModel):
    id: UUID
    question: str
    platforms: list[SourcePlatform] = Field(
        description="Always one: a prompt belongs to one platform."
    )
    volume: int | None = Field(
        description="This prompt's own modeled volume under every platform choice, `all` too."
    )
    pages: int = Field(description="Your pages this answer cites.")
    sources: int
    fan_out: list[str] | None = Field(description="Queries the model fanned out to; ChatGPT only.")
    first_seen: date | None
    last_seen: date | None


class FootprintPromptList(BaseModel):
    data: list[FootprintPromptRowOut]
    page: OffsetPageInfo
    meta: FootprintPagesMeta


class FootprintPromptDetail(BaseModel):
    prompt: FootprintPromptRowOut
    excerpt: str
    sources: list[FootprintSourceOut]


class FootprintPageDetail(BaseModel):
    page: FootprintPageRowOut
    prompts: list[FootprintPromptRowOut]


class FootprintCompetitorOut(BaseModel):
    domain: str
    owner: Owner
    answers: int
    volume: int | None


class FootprintDomainOut(BaseModel):
    domain: str
    owner: Owner
    answers: int
    volume: int | None


class FootprintCompetition(BaseModel):
    brand: FootprintBrandRef
    competitors: list[FootprintCompetitorOut] = Field(
        description="Tracked competitors with the answers that cite each in the same market."
    )
    co_domains: list[FootprintDomainOut]


class FootprintFirstPartySource(BaseModel):
    state: FirstPartyState
    detail: str


class FootprintFirstParty(BaseModel):
    brand: FootprintBrandRef
    search_console: FootprintFirstPartySource
    bing: FootprintFirstPartySource


class FootprintBrandRow(BaseModel):
    domain: str
    kind: BrandKind
    state: FootprintState
    last_read_at: datetime | None
    answers: int | None = Field(
        description="Answers the provider counted for the brand; null with no read."
    )


class FootprintBrandList(BaseModel):
    data: list[FootprintBrandRow]
    added: int
    limit: int


class FootprintBrandAdd(Body):
    domain: Annotated[str, StringConstraints(min_length=1, max_length=2048)] = Field(
        description="A domain or a web address; the page normalises it."
    )


class FootprintRefreshEstimate(BaseModel):
    brand: FootprintBrandRef
    estimate_usd: Decimal
    headroom_usd: Decimal | None = Field(description="Null when no budget applies.")
    blocked: str | None = Field(description="The first closed gate, when a read cannot start.")


class FootprintRefreshRequest(Body):
    brand: str | None = Field(default=None, description="Left out, the own site.")
    confirm_estimate_usd: Decimal = Field(
        ge=0, description="The amount shown to the person; a stale one is a 409."
    )


class FootprintRefreshAccepted(BaseModel):
    read_id: UUID
    created: bool = Field(description="False: a read of this brand was already under way.")
