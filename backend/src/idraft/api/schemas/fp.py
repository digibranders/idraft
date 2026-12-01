"""Response models of the first-party routes (docs/19-api-specification.md section 3.10; contract
note docs/ai-visibility/contracts/fp-ai-referrals.md)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from idraft.api.schemas.metrics import MetricWindow

ReferralClassifier = Literal["both", "ga4_ai_assistant_channel", "own_rules"]
ReferralGroupBy = Literal["assistant", "origin", "landing_page"]


class AiReferralCounts(BaseModel):
    """The three numbers of one classifier and key over one window."""

    sessions: int | None = Field(
        description="Sum over the window; null when the rows of the key hold no count."
    )
    engaged_sessions: int | None = Field(
        description="Sum over the window; null when the rows of the key hold no count."
    )
    key_events: str | None = Field(
        description="The sum of GA4 key events as a decimal string with two decimals; null when "
        "GA4 gave none."
    )


class AiReferralValue(AiReferralCounts):
    previous: AiReferralCounts | None = Field(
        description="The same numbers over the compared window. Null when nothing is compared, "
        "when the compared window is not fully collected, or when the key has no row in it."
    )


class AiReferralRow(BaseModel):
    key: str = Field(description="The assistant code, or the origin with `group_by=origin`.")
    ga4_ai_assistant_channel: AiReferralValue | None = Field(
        description="Sessions GA4's own `AI Assistant` channel group counts. Null when the "
        "classifier was not asked for or has no row for the key in the window."
    )
    own_rules: AiReferralValue | None = Field(
        description="Sessions our referrer rules count. Null when the classifier was not asked "
        "for or has no row for the key in the window."
    )
    difference: int | None = Field(
        description="`own_rules` sessions minus `ga4_ai_assistant_channel` sessions; null when "
        "either is null."
    )


class AiReferralsMeta(BaseModel):
    connected: bool = Field(
        description="The project has a ga4 integration whose status is not `disabled`."
    )
    collected_through: date | None = Field(
        description="The last day a finished sync run stored; null when the sync never finished "
        "or nothing is connected."
    )
    collected_since: date | None = Field(
        description="The first day the first finished sync run stored; null when the sync never "
        "finished, or when the state predates this field."
    )
    window_collected: bool = Field(
        description="True when `collected_since` is at or before the first day of the window and "
        "`collected_through` covers its last day (a window that ends today needs yesterday). "
        "Empty `data` with true is zero AI sessions; with false it is not (fully) collected."
    )
    last_success_at: datetime | None
    window: MetricWindow
    compare_window: MetricWindow | None
    rules_version: int | None = Field(
        description="The rule set version of the `own_rules` rows in the window; null when there "
        "are none."
    )
    lower_bound: bool = Field(description="Always true: the figures are a lower bound.")
    notes: list[str] = Field(
        description="Fixed English sentences the web shows (lower bound, Google AI Mode and AI "
        "Overview not counted, the two classifiers, and what is not collected).",
        max_length=8,
    )


class AiReferralsResponse(BaseModel):
    data: list[AiReferralRow] = Field(
        description="One row per assistant (or origin) with a row in the window. An absent key "
        "is no row, and is read as zero only when `meta.window_collected` is true."
    )
    meta: AiReferralsMeta


TrafficGroupBy = Literal["channel", "source", "landing_page"]


class TrafficCounts(BaseModel):
    """The four numbers of one key over one period. Counts are whole numbers; key events and
    revenue are decimal strings with two decimals. Revenue is in the property's currency."""

    sessions: int
    engaged_sessions: int
    key_events: str
    revenue: str


class TrafficValue(TrafficCounts):
    previous: TrafficCounts | None = Field(
        description="The same numbers over the compared period. Null when nothing is compared, "
        "when the compared period is not fully collected, or when the key has no row in it."
    )


class TrafficGroup(TrafficValue):
    key: str = Field(
        description="The channel, `source / medium`, or the page's `core.urls` id as text."
    )
    channel_group: str | None = Field(description="Set with `group_by=channel`.")
    source: str | None = Field(description="Set with `group_by=source`.")
    medium: str | None = Field(description="Set with `group_by=source`.")
    url_id: int | None = Field(description="Set with `group_by=landing_page`.")
    url: str | None = Field(
        description="The page's canonical URL; set with `group_by=landing_page`."
    )


class TrafficDay(BaseModel):
    day: date
    channel_group: str
    sessions: int
    partial: bool = Field(
        description="True for the property's current day, which GA4 may still change."
    )


class TrafficData(BaseModel):
    totals: TrafficValue | None = Field(
        description="Final days of `meta.totals_window`, all pages. Null when no final day of "
        "the window is collected."
    )
    series: list[TrafficDay] = Field(
        description="Visits per day and channel over the whole window, the partial day included."
    )
    rows: list[TrafficGroup] = Field(
        description="The `limit` largest groups by visits over `meta.totals_window`, final days."
    )


class TrafficMeta(BaseModel):
    connected: bool = Field(
        description="The project has a ga4 integration whose status is not `disabled`."
    )
    last_success_at: datetime | None
    data_through: date | None = Field(
        description="The last final day a finished run stored; null when none did."
    )
    traffic_since: date | None = Field(
        description="The first day of stored traffic; null when no run stored traffic yet."
    )
    landing_pages_through: date | None = Field(
        description="The last final day whose landing page rows are stored; null when none are."
    )
    partial_date: date | None = Field(
        description="The property's current day when `series` holds it as partial; else null."
    )
    window: MetricWindow
    totals_window: MetricWindow | None = Field(
        description="`window` cut at the last final day; null when it has no final day."
    )
    compare_window: MetricWindow | None = Field(
        description="As many days as `totals_window`, just before it; null when not compared."
    )
    window_collected: bool = Field(
        description="`traffic_since` is at or before the first day of `totals_window`."
    )
    groups_total: int = Field(
        description="Groups with a row in `totals_window`, of which `rows` holds `limit`."
    )
    time_zone: str | None = Field(
        description="The property's time zone as read from Google; null while unknown, when the "
        "dates are taken as Pacific Time."
    )
    notes: list[str] = Field(
        description="Fixed English sentences the web shows (what is not collected).", max_length=8
    )


class TrafficResponse(BaseModel):
    data: TrafficData
    meta: TrafficMeta
