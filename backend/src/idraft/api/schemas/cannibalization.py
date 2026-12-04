"""Cannibalization and Switching: own pages competing for tracked keywords (docs/33)."""

from __future__ import annotations

from datetime import date
from typing import Final, Literal

from pydantic import BaseModel, Field

from idraft.ranks.cannibalization import COMPETE_RANK, JUDGE_RANK, MIN_CHECKS

METHOD_VERSION: Final = 3

DeviceName = Literal["desktop", "mobile"]
PeriodDays = Literal[14, 30, 90]
VerdictName = Literal[
    "likely", "co_ranking", "unstable", "none", "unranked", "insufficient", "too_deep"
]
# `conflicts` is likely, co-ranking and unstable together; `all` is every tracked keyword.
VerdictFilter = Literal[
    "conflicts",
    "all",
    "likely",
    "co_ranking",
    "unstable",
    "none",
    "unranked",
    "insufficient",
    "too_deep",
    "early",
]
SwitchKind = Literal["all", "flip_flop", "improved", "dropped", "left_target"]
StripKindName = Literal["page", "none", "unreadable"]


SearchConsoleState = Literal["ok", "pending", "not_connected", "reauth_required", "no_access"]


class CannSearchConsole(BaseModel):
    state: SearchConsoleState = Field(
        description="`ok` when the numbers are there. `pending` until the first pull has stored "
        "its days; `not_connected` without an active Search Console property."
    )
    date_from: date | None = Field(description="First final day the numbers cover; null unless ok.")
    date_to: date | None


class CannLocation(BaseModel):
    name: str
    country_iso: str = Field(description="ISO 3166-1 alpha-2.")


class CannMeta(BaseModel):
    days: PeriodDays
    device: DeviceName
    method_version: int = METHOD_VERSION
    min_checks: int = MIN_CHECKS
    judge_rank: int = Field(
        default=JUDGE_RANK,
        description="A keyword gets a verdict only when its ranking page's median rank is "
        "within this.",
    )
    compete_rank: int = Field(
        default=COMPETE_RANK,
        description="A page that is not the ranking page counts only within this rank.",
    )
    checks_collected: int = Field(
        description="The most ranked checks any keyword of the scope has in the period: below "
        "`min_checks` no keyword has a verdict yet."
    )
    date_from: date
    date_to: date
    has_previous: bool = Field(
        description="True when at least one keyword has enough checks in the period before."
    )
    total: int = Field(description="Rows matching the filters, before `limit`.")
    search_console: CannSearchConsole = Field(
        description="Where the keyword rows' impressions, clicks and position come from. The "
        "days are the period once the whole history is stored, the latest 28 final days until "
        "then."
    )


class CannPage(BaseModel):
    url_id: str
    url: str
    path: str
    title: str | None
    letter: str = Field(description="A is the page to compare with; B to F follow; + for more.")
    is_primary: bool
    is_target: bool
    is_sub_result: bool = Field(description="Was nested under another own result on some checks.")
    ranked: int
    share: float
    best_count: int
    median: float
    best_ever: int
    last_date: date
    last_rank: int


class CannStripCell(BaseModel):
    date: date
    kind: StripKindName
    url_id: str | None
    rank: int | None
    together: bool


class SwitchEvent(BaseModel):
    date: date
    from_url_id: str
    to_url_id: str
    rank_before: int
    rank_after: int
    held_days: int
    is_flip_flop: bool


class CannKeyword(BaseModel):
    tracked_keyword_id: str
    keyword: str
    group_ids: list[str]
    device: DeviceName
    location: CannLocation = Field(description="Where the keyword is checked.")
    volume: int | None
    impressions: int | None = Field(
        description="Search Console impressions of the keyword in its country on the device, "
        "over all pages. Null unless `meta.search_console.state` is ok; 0 with no rows."
    )
    clicks: int | None
    position: float | None = Field(
        description="Average position by Search Console; null with no impressions."
    )
    verdict: VerdictName
    previous_verdict: VerdictName | None
    checks: int
    unreadable_checks: int
    ranked_checks: int
    pages: list[CannPage]
    rank_gap: float
    switch_rate: float
    together_rate: float
    switches: list[SwitchEvent]
    one_check_changes: int
    flip_flops: int
    longest_hold_days: int
    held_now_days: int
    current_url_id: str | None
    current_rank: int | None
    target_url_id: str | None
    early_sign: bool = Field(
        description="Too early for a verdict, but a second page or a confirmed switch was seen."
    )
    best_median: float | None = Field(description="Median rank of the ranking page.")
    second_page_checks: int = Field(
        description="Ranked checks with a second own page within `compete_rank`."
    )
    on_target: bool | None = Field(
        description="Null when no target page is set or no page ranks now."
    )
    strip: list[CannStripCell]


class CannCount(BaseModel):
    value: int
    before: int | None


class ConflictHeadline(BaseModel):
    ranked_keywords: int
    conflicts: CannCount
    likely: CannCount
    together: CannCount
    unstable: CannCount
    volume_at_risk: int
    volume_keywords: int
    typical_rank_gap: float | None


class VerdictCounts(BaseModel):
    all: int
    conflicts: int
    likely: int
    co_ranking: int
    unstable: int
    none: int
    unranked: int
    insufficient: int
    too_deep: int
    early: int = Field(description="Keywords too early for a verdict that show an early sign.")


class ConflictList(BaseModel):
    meta: CannMeta
    headline: ConflictHeadline
    counts: VerdictCounts
    items: list[CannKeyword]


class ConflictListResponse(BaseModel):
    data: ConflictList


class CannPairPage(BaseModel):
    url_id: str
    url: str
    path: str
    title: str | None


class CannPair(BaseModel):
    a: CannPairPage
    b: CannPairPage
    keywords: int
    likely: int
    volume: int
    a_leads: int
    b_leads: int
    title_overlap: float | None
    tracked_keyword_ids: list[str]


class PairList(BaseModel):
    meta: CannMeta
    items: list[CannPair]


class PairListResponse(BaseModel):
    data: PairList


class SwitchRow(BaseModel):
    tracked_keyword_id: str
    keyword: str
    volume: int | None
    event: SwitchEvent
    rank_change: int = Field(description="Places gained (positive) or lost (negative).")
    left_target: bool
    from_title: str | None
    to_title: str | None
    from_url: str
    to_url: str


class SwitchHeadline(BaseModel):
    ranked_keywords: int
    switches: CannCount
    keywords: int
    flip_flop_keywords: int
    left_target: int
    improved: int
    dropped: int
    one_check_changes: int


class CannWeek(BaseModel):
    starts_on: date
    improved: int
    same: int
    dropped: int


class SwitchList(BaseModel):
    meta: CannMeta
    headline: SwitchHeadline
    weeks: list[CannWeek]
    items: list[SwitchRow]


class SwitchListResponse(BaseModel):
    data: SwitchList


class CannCheckRank(BaseModel):
    url_id: str
    rank: int


class CannCheck(BaseModel):
    date: date
    readable: bool
    ranks: list[CannCheckRank]
    sub_results: list[str]


class CannUrl(BaseModel):
    url_id: str
    url: str
    path: str
    title: str | None


class CannKeywordDetail(BaseModel):
    meta: CannMeta
    keyword: CannKeyword
    urls: list[CannUrl]
    checks: list[CannCheck]
    note_count: int = Field(description="The keyword's notes that are not deleted.")


class CannKeywordDetailResponse(BaseModel):
    data: CannKeywordDetail


class CannPageNumbers(BaseModel):
    url_id: str
    impressions: int
    clicks: int
    position: float | None = Field(description="Null with no impressions.")
    impression_share: float = Field(
        description="This page's impressions over the sum of the keyword's listed pages, 0 to "
        "1. A search that shows two of the pages counts for each, so the sum is not the "
        "keyword's total."
    )
    click_share: float


class CannKeywordSearchConsole(BaseModel):
    search_console: CannSearchConsole
    pages: list[CannPageNumbers] = Field(
        description="One entry per page of the keyword in the period; empty unless ok."
    )


class CannKeywordSearchConsoleResponse(BaseModel):
    data: CannKeywordSearchConsole
