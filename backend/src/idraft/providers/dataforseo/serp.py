"""Organic SERP tasks of Google and Bing (docs/06-dataforseo-seo-integration.md sections 1 and 3.1).

The workload says what to search; this module turns that into a `task_post` task under the
rules of doc 06 section 3.1. The fields every task sends the same way are fixed here, not
chosen per request: the asynchronous AI Overview is always loaded, results are grouped, no
rectangles are computed, and no callback URL is sent.

Bing takes eight fields only (DataForSEO support, 2026-12-05): no se_domain, grouping, People
also ask clicks, asynchronous AI Overview or poisoned-results pass.
"""

from __future__ import annotations

import re
from datetime import timedelta
from decimal import Decimal
from typing import Final, Literal, Self

from pydantic import Field, field_validator, model_validator

from idraft.providers.contract import CanonicalRequest, Contract
from idraft.providers.dataforseo.endpoint import TaskEndpoint

# The ledger's name for the endpoint.
SERP_ORGANIC: Final = "serp/google/organic"
# The same search asked and answered in one call (check now, docs/06 section 3.3).
SERP_ORGANIC_LIVE: Final = "serp/google/organic/live"
LIVE_PATH: Final = "/v3/serp/google/organic/live/advanced"
# The call gate's family for live SERP calls.
LIVE_FAMILY: Final = "serp_live"
# What one live call can cost: $0.002 a page up to 100 results, with room for a price rise.
LIVE_CALL_COST_MAX: Final = Decimal("1.00")
# Control characters, C0 and C1: a keyword is one line of text (Labs checks the same).
CONTROL: Final = re.compile(r"[\x00-\x1f\x7f-\x9f]")
# The operating systems DataForSEO offers for each device.
_SYSTEMS: Final = {"desktop": ("windows", "macos"), "mobile": ("android", "ios")}


class SerpOrganicParams(Contract):
    keyword: str = Field(min_length=1, max_length=700)
    location_code: int = Field(ge=1)
    # ISO 639-1, with a region or script where DataForSEO has one ("zh-TW", "sr-Latn").
    language_code: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")
    device: Literal["desktop", "mobile"] = "desktop"
    # None: the provider's default for the device.
    os: Literal["windows", "macos", "android", "ios"] | None = None
    se_domain: str | None = Field(default=None, pattern=r"^google(\.[a-z]{2,3}){1,2}$")
    depth: int = Field(ge=1, le=700)
    # The priority queue costs twice as much; only a schedule that chose it uses it.
    queue: Literal["standard", "priority", "live"] = "standard"
    # 0: no clicks, and the field is not sent (DataForSEO documents 1 to 4).
    people_also_ask_click_depth: int = Field(default=0, ge=0, le=4)
    # Ask for the AI Overview to be loaded (one more unit a task). Only the AI Overview check
    # does: a rank check does not, so a rank is never read from it.
    ai_overview: bool = False
    # Cross-check against Google Web mode and swap poisoned results (one more unit a task). A
    # rank check does; the AI Overview check reads no ranks and does not.
    resolve_poisoned: bool = True

    @field_validator("keyword")
    @classmethod
    def _as_entered(cls, keyword: str) -> str:
        if keyword != keyword.strip() or CONTROL.search(keyword):
            raise ValueError("a keyword is one trimmed line")
        return keyword

    @model_validator(mode="after")
    def _os_of_the_device(self) -> Self:
        if self.os is not None and self.os not in _SYSTEMS[self.device]:
            raise ValueError(f"{self.os} is not a {self.device} system")
        return self


def as_sent(keyword: str) -> str:
    """DataForSEO decodes `%` followed by two characters in a keyword, and reads `+` as a
    space; each is sent escaped so the keyword is searched as entered."""
    return keyword.replace("%", "%25").replace("+", "%2B")


def task_body(request: CanonicalRequest, tag: str) -> dict[str, object]:
    params = request.params
    if not isinstance(params, SerpOrganicParams):
        raise TypeError(f"not a SERP request: {type(params).__name__}")
    body: dict[str, object] = {
        "keyword": as_sent(params.keyword),
        "location_code": params.location_code,
        "language_code": params.language_code,
        "device": params.device,
        "depth": params.depth,
        "priority": 2 if params.queue == "priority" else 1,
        "group_organic_results": True,
        "calculate_rectangles": False,
        "tag": tag,
    }
    if params.ai_overview:
        body["load_async_ai_overview"] = True
    if params.resolve_poisoned:
        # Google serves automated requests other organic results than people see; this
        # cross-checks them against Google Web mode and swaps the poisoned ones. One extra
        # SERP unit a task at any depth. Measured 2026-11-23: the site found on page one in 28
        # of 30 runs against 10 of 30 without it.
        body["resolve_poisoned_results"] = True
    if params.people_also_ask_click_depth:
        body["people_also_ask_click_depth"] = params.people_also_ask_click_depth
    if params.os is not None:
        body["os"] = params.os
    if params.se_domain is not None:
        body["se_domain"] = params.se_domain
    return body


def live_body(request: CanonicalRequest) -> dict[str, object]:
    """The body of a live call: a task body without the queue, the tag and the resolving pass.
    The first two only `task_post` takes; the last would cost a live page more for an answer
    that is kept as a diagnostic and never becomes a rank."""
    body = task_body(request, tag="")
    del body["tag"], body["priority"]
    body.pop("resolve_poisoned_results", None)
    return body


ENDPOINT: Final = TaskEndpoint(
    base="/v3/serp/google/organic",
    result="task_get/advanced",
    build=task_body,
    # A standard task is done within hours; one with no result after 72 hours is given up
    # (doc 06 section 4.2). Results themselves can be fetched for 30 days.
    result_lifetime=timedelta(hours=72),
    payload_slug="serp_google_organic_advanced",
    id_list="/v3/serp/id_list",
)


SERP_BING_ORGANIC: Final = "serp/bing/organic"
SERP_BING_ORGANIC_LIVE: Final = "serp/bing/organic/live"
BING_LIVE_PATH: Final = "/v3/serp/bing/organic/live/advanced"
# Bing's live method looks 200 results deep at most; its standard queue 700, as Google's.
BING_LIVE_DEPTH_MAX: Final = 200
BING_ENDPOINTS: Final = frozenset({SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE})
# The live SERP endpoints: their answers are diagnostics, never a rank (docs/06 section 3.3).
SERP_LIVE_ENDPOINTS: Final = frozenset({SERP_ORGANIC_LIVE, SERP_BING_ORGANIC_LIVE})
# The two-letter codes of `GET /v3/serp/bing/languages` (49 entries, captured 2026-12-05 in
# tests/fixtures/dataforseo/bing/serp_languages.json, which a test compares). Bing has no plain
# `pt` or `zh`, only regional forms, which a tracked keyword's two-letter code cannot name.
BING_LANGUAGES: Final = frozenset(
    {
        "ar",
        "bg",
        "ca",
        "cs",
        "da",
        "de",
        "el",
        "en",
        "es",
        "et",
        "eu",
        "fi",
        "fr",
        "gl",
        "gu",
        "he",
        "hi",
        "hr",
        "hu",
        "is",
        "it",
        "ja",
        "kn",
        "ko",
        "lt",
        "lv",
        "mr",
        "ms",
        "nb",
        "nl",
        "no",
        "pa",
        "pl",
        "ro",
        "ru",
        "sk",
        "sl",
        "sv",
        "ta",
        "te",
        "th",
        "tr",
        "uk",
        "vi",
    }
)


def engine_of(endpoint: str) -> Literal["google", "bing"]:
    """The search engine a SERP endpoint asks."""
    return "bing" if endpoint in BING_ENDPOINTS else "google"


def bing_task_body(request: CanonicalRequest, tag: str) -> dict[str, object]:
    params = request.params
    if not isinstance(params, SerpOrganicParams):
        raise TypeError(f"not a SERP request: {type(params).__name__}")
    if params.se_domain is not None or params.people_also_ask_click_depth:
        raise ValueError("Bing takes no se_domain and no People also ask clicks")
    body: dict[str, object] = {
        "keyword": as_sent(params.keyword),
        "location_code": params.location_code,
        "language_code": params.language_code,
        "device": params.device,
        "depth": params.depth,
        "priority": 2 if params.queue == "priority" else 1,
        "tag": tag,
    }
    if params.os is not None:
        body["os"] = params.os
    return body


def bing_live_body(request: CanonicalRequest) -> dict[str, object]:
    """A Bing task body without the queue and the tag, which only `task_post` takes."""
    body = bing_task_body(request, tag="")
    del body["tag"], body["priority"]
    depth = body["depth"]
    if isinstance(depth, int) and depth > BING_LIVE_DEPTH_MAX:
        raise ValueError(f"a live Bing call looks {BING_LIVE_DEPTH_MAX} results deep at most")
    return body


BING_ENDPOINT: Final = TaskEndpoint(
    base="/v3/serp/bing/organic",
    result="task_get/advanced",
    build=bing_task_body,
    result_lifetime=timedelta(hours=72),
    payload_slug="serp_bing_organic_advanced",
    id_list="/v3/serp/id_list",
)
