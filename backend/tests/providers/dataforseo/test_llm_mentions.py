"""The LLM Mentions adapter against a stand-in DataForSEO and the fixtures of the WP-78 spike."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date
from decimal import Decimal
from typing import Any

import httpx
import pytest

from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import ProviderCallError
from idraft.providers.dataforseo.client import FAMILY_LIMITS, DataForSeoClient
from idraft.providers.dataforseo.llm_mentions import (
    BASE,
    FAMILY,
    LlmMentions,
    cost_of,
)
from tests.providers.dataforseo.support import (
    LOGIN,
    ORIGIN,
    PASSWORD,
    Api,
    FakeGate,
    envelope,
    fixture,
)

LOCATION, LANGUAGE = 2356, "en"
SEARCH = f"{BASE}/search_mentions/live"


@pytest.fixture
def events() -> list[str]:
    return []


@pytest.fixture
def api(events: list[str]) -> Api:
    return Api(events)


@pytest.fixture
async def mentions(api: Api, events: list[str]) -> AsyncIterator[LlmMentions]:
    async with httpx.AsyncClient(transport=httpx.MockTransport(api)) as http:
        client = DataForSeoClient(
            http, FakeGate(events), login=LOGIN, password=PASSWORD, origin=ORIGIN
        )
        yield LlmMentions(client)


def _answer(api: Api, name: str, path: str) -> None:
    api.answer("POST", path, fixture(f"llm_mentions/{name}"))


def test_footprint_calls_have_their_own_limit() -> None:
    assert FAMILY in FAMILY_LIMITS


async def test_answers_are_parsed_and_a_malformed_row_is_skipped_and_counted(
    api: Api, mentions: LlmMentions
) -> None:
    _answer(api, "search_mentions_google", SEARCH)

    found = await mentions.search_mentions(
        "eventussecurity.com",
        platform="google",
        location_code=LOCATION,
        language_code=LANGUAGE,
        limit=300,
    )

    assert len(found.answers) == 3
    assert found.skipped == 1
    assert found.total_count == 82
    first = found.answers[0]
    assert first.platform == "google"
    assert first.question == "cyber act 2000"
    assert first.ai_search_volume == 33100
    assert (first.first_seen, first.last_seen) == (date(2026, 5, 9), date(2026, 11, 6))
    assert (
        first.sources[4].url
        == "https://eventussecurity.com/cybersecurity/cybersecurity-laws-india/"
    )
    assert found.cost == Decimal("0.104000")
    assert api.posted() == [
        {
            "platform": "google",
            "location_code": LOCATION,
            "language_code": LANGUAGE,
            "target": [
                {
                    "domain": "eventussecurity.com",
                    "search_scope": ["sources"],
                    "include_subdomains": True,
                }
            ],
            "limit": 300,
            "order_by": ["ai_search_volume,desc"],
        }
    ]


async def test_chatgpt_fan_out_queries_are_kept(api: Api, mentions: LlmMentions) -> None:
    body: dict[str, Any] = fixture("llm_mentions/search_mentions_chatgpt")
    body["tasks"][0]["result"][0]["items"][0]["fan_out_queries"] = ["a", "b"]
    api.answer("POST", SEARCH, body)

    found = await mentions.search_mentions(
        "example.com", platform="chat_gpt", location_code=2840, language_code="en", limit=10
    )

    assert found.answers[0].fan_out == ("a", "b")
    assert found.total_count == 12


async def test_a_list_with_items_and_no_total_is_a_schema_mismatch(
    api: Api, mentions: LlmMentions
) -> None:
    body: dict[str, Any] = fixture("llm_mentions/search_mentions_google")
    del body["tasks"][0]["result"][0]["total_count"]
    api.answer("POST", SEARCH, body)

    with pytest.raises(ProviderCallError) as raised:
        await mentions.search_mentions(
            "example.com", platform="google", location_code=1, language_code="en", limit=10
        )
    assert raised.value.error.kind is ProviderErrorKind.SCHEMA_MISMATCH


async def test_a_limit_outside_the_providers_range_is_refused_without_a_call(
    api: Api, mentions: LlmMentions
) -> None:
    with pytest.raises(ValueError, match="limit"):
        await mentions.search_mentions(
            "example.com", platform="google", location_code=1, language_code="en", limit=1001
        )
    assert api.requests == []


async def test_target_metrics_give_the_totals(api: Api, mentions: LlmMentions) -> None:
    _answer(api, "target_metrics_google", f"{BASE}/target_metrics/live")

    totals = await mentions.target_metrics(
        "eventussecurity.com", platform="google", location_code=LOCATION, language_code=LANGUAGE
    )

    assert (totals.mentions, totals.ai_search_volume) == (82, 108930)
    assert totals.cost == Decimal("0.103000")


async def test_history_is_read_in_months_and_a_bad_month_is_skipped(
    api: Api, mentions: LlmMentions
) -> None:
    body: dict[str, Any] = fixture("llm_mentions/historical")
    body["tasks"][0]["result"][0]["items"].append({"year": 2026, "month": 13, "metrics": {}})
    api.answer("POST", f"{BASE}/historical/live", body)

    history = await mentions.historical(
        "eventussecurity.com",
        platform="google",
        location_code=LOCATION,
        language_code=LANGUAGE,
        date_from=date(2025, 8, 1),
        date_to=date(2026, 11, 30),
    )

    assert len(history.points) == 16
    assert history.skipped == 1
    assert (history.points[0].year, history.points[0].month) == (2026, 11)
    assert api.posted()[0]["date_from"] == "2025-08-01"


async def test_competitor_counts_come_from_one_call_with_a_set_per_site(
    api: Api, mentions: LlmMentions
) -> None:
    _answer(api, "multi_target_metrics", f"{BASE}/multi_target_metrics/live")

    result = await mentions.multi_target_metrics(
        ["eventussecurity.com", "cybernx.com", "cybernx.com"],
        platform="google",
        location_code=LOCATION,
        language_code=LANGUAGE,
    )

    assert [(c.domain, c.mentions) for c in result.counts][:2] == [
        ("eventussecurity.com", 82),
        ("cybernx.com", 43),
    ]
    assert [t["key"] for t in api.posted()[0]["targets"]] == ["eventussecurity.com", "cybernx.com"]


async def test_fewer_than_two_sites_make_no_call(api: Api, mentions: LlmMentions) -> None:
    result = await mentions.multi_target_metrics(
        ["eventussecurity.com"], platform="google", location_code=LOCATION, language_code=LANGUAGE
    )
    assert (result.counts, result.cost, api.requests) == ((), None, [])


async def test_the_markets_are_read_from_the_free_locations_call(
    api: Api, mentions: LlmMentions
) -> None:
    api.on(
        "GET",
        f"{BASE}/locations_and_languages",
        lambda _r: httpx.Response(200, json=fixture("llm_mentions/locations_and_languages")),
    )

    markets = await mentions.locations_and_languages()

    assert {(m.location_code, m.language_code, m.platforms) for m in markets} == {
        (2356, "en", ("google",)),
        (2840, "en", ("google", "chat_gpt")),
    }


@pytest.mark.parametrize(
    ("reported", "expected"),
    [
        (0.1034, Decimal("0.103400")),
        (0.1000001, Decimal("0.100001")),
        (Decimal("1.1"), Decimal("1.100000")),
        (0, None),
        (-1, None),
        (None, None),
        ("1", None),
        (True, None),
        (5.01, None),
        (float("nan"), None),
    ],
)
def test_a_cost_is_rounded_up_and_an_absurd_one_is_not_believed(
    reported: object, expected: Decimal | None
) -> None:
    assert cost_of(reported) == expected


async def test_an_absurd_cost_in_an_answer_is_none(api: Api, mentions: LlmMentions) -> None:
    body: dict[str, Any] = fixture("llm_mentions/target_metrics_google")
    body["tasks"][0]["cost"] = 9999
    api.answer("POST", f"{BASE}/target_metrics/live", body)

    totals = await mentions.target_metrics(
        "example.com", platform="google", location_code=1, language_code="en"
    )
    assert totals.cost is None


async def test_a_429_is_rate_limited(api: Api, mentions: LlmMentions) -> None:
    api.answer(
        "POST",
        SEARCH,
        envelope([], status_code=42900, message="Too many requests."),
        status=429,
    )

    with pytest.raises(ProviderCallError) as raised:
        await mentions.search_mentions(
            "example.com", platform="google", location_code=1, language_code="en", limit=10
        )
    assert raised.value.error.kind is ProviderErrorKind.RATE_LIMITED


async def test_a_post_that_may_have_arrived_is_a_timeout(api: Api, mentions: LlmMentions) -> None:
    def hang(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    api.on("POST", SEARCH, hang)

    with pytest.raises(ProviderCallError) as raised:
        await mentions.search_mentions(
            "example.com", platform="google", location_code=1, language_code="en", limit=10
        )
    assert raised.value.error.kind is ProviderErrorKind.TIMEOUT


async def test_an_answer_with_no_task_is_a_timeout_because_it_may_have_been_charged(
    api: Api, mentions: LlmMentions
) -> None:
    api.answer("POST", SEARCH, envelope([]))

    with pytest.raises(ProviderCallError) as raised:
        await mentions.search_mentions(
            "example.com", platform="google", location_code=1, language_code="en", limit=10
        )
    assert raised.value.error.kind is ProviderErrorKind.TIMEOUT
