"""What a SERP task asks DataForSEO for (docs/06-dataforseo-seo-integration.md section 3.1)."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from idraft.providers.contract import CanonicalRequest, Contract
from idraft.providers.dataforseo.serp import (
    BING_ENDPOINT,
    BING_LANGUAGES,
    SERP_BING_ORGANIC,
    SERP_BING_ORGANIC_LIVE,
    SERP_ORGANIC,
    SERP_ORGANIC_LIVE,
    SerpOrganicParams,
    bing_live_body,
    bing_task_body,
    engine_of,
    live_body,
    task_body,
)

RUN = uuid.UUID("0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11")
TAG = "i:test:t:z:a:1:r:0192f0a13c447e108a512b7d9c0e4f11"


def _params(**changes: Any) -> SerpOrganicParams:
    fields: dict[str, Any] = {
        "keyword": "best crm for startups",
        "location_code": 2840,
        "language_code": "en",
        "device": "desktop",
        "depth": 20,
    }
    fields.update(changes)
    return SerpOrganicParams(**fields)


def _request(params: Contract, priority: str = "standard") -> CanonicalRequest:
    return CanonicalRequest.model_validate(
        {"task_id": "35", "run_id": RUN, "attempt": 1, "priority": priority, "params": params}
    )


def test_a_task_asks_for_what_the_rules_say() -> None:
    body = task_body(_request(_params()), TAG)

    assert body == {
        "keyword": "best crm for startups",
        "location_code": 2840,
        "language_code": "en",
        "device": "desktop",
        "depth": 20,
        "priority": 1,
        "group_organic_results": True,
        "calculate_rectangles": False,
        "resolve_poisoned_results": True,
        "tag": TAG,
    }


def test_a_rank_task_does_not_ask_for_the_ai_overview() -> None:
    assert "load_async_ai_overview" not in task_body(_request(_params()), TAG)


def test_an_ai_overview_task_loads_it_and_skips_the_resolving_pass() -> None:
    body = task_body(_request(_params(depth=10, ai_overview=True, resolve_poisoned=False)), TAG)

    assert body["load_async_ai_overview"] is True
    assert body["depth"] == 10
    assert "resolve_poisoned_results" not in body


@pytest.mark.parametrize(
    ("keyword", "sent"),
    [
        ("c++ tutorial", "c%2B%2B tutorial"),
        ("100% cotton", "100%25 cotton"),
        # Escaped once, in order: a keyword that already looks escaped is searched as typed.
        ("%2B means plus", "%252B means plus"),
    ],
)
def test_a_keyword_is_sent_so_it_is_searched_as_entered(keyword: str, sent: str) -> None:
    assert task_body(_request(_params(keyword=keyword)), TAG)["keyword"] == sent


def test_no_callback_is_asked_for() -> None:
    body = task_body(_request(_params()), TAG)

    assert not {"pingback_url", "postback_url", "postback_data"} & body.keys()


@pytest.mark.parametrize("queue", ["standard", "priority"])
def test_a_queued_task_resolves_poisoned_results_on_either_queue(queue: str) -> None:
    body = task_body(_request(_params(queue=queue)), TAG)

    assert body["resolve_poisoned_results"] is True


def test_a_live_call_does_not_pay_for_the_resolving_pass() -> None:
    # A live answer is kept as a diagnostic and never becomes a rank
    # (collectors/seo_rank_ingest.py), so the extra unit would buy nothing.
    assert "resolve_poisoned_results" not in live_body(_request(_params(queue="live")))


def test_the_priority_queue_is_the_workloads_choice_not_the_dispatchers() -> None:
    """A manual run is dispatched first; it is not sent to the queue that costs twice."""
    assert task_body(_request(_params(), priority="high"), TAG)["priority"] == 1
    assert task_body(_request(_params(queue="priority")), TAG)["priority"] == 2


def test_optional_fields_are_sent_only_when_set() -> None:
    body = task_body(
        _request(
            _params(
                device="mobile", os="ios", se_domain="google.co.uk", people_also_ask_click_depth=1
            )
        ),
        TAG,
    )

    assert body["device"] == "mobile"
    assert body["os"] == "ios"
    assert body["se_domain"] == "google.co.uk"
    assert body["people_also_ask_click_depth"] == 1


def test_a_task_of_another_workload_is_not_built() -> None:
    class Other(Contract):
        prompt: str

    with pytest.raises(TypeError, match="SERP"):
        task_body(_request(Other(prompt="hello")), TAG)


@pytest.mark.parametrize(
    "changes",
    [
        {"keyword": ""},
        {"keyword": " padded"},
        {"keyword": "padded "},
        {"keyword": "two\nlines"},
        {"keyword": "x" * 701},
        {"location_code": 0},
        {"language_code": "english"},
        {"language_code": "EN"},
        {"device": "tablet"},
        {"os": "linux"},
        {"se_domain": "bing.com"},
        {"se_domain": "google.com/search"},
        {"depth": 0},
        {"depth": 701},
        {"people_also_ask_click_depth": 5},
        {"queue": "slow"},
        {"device": "desktop", "os": "ios"},
        {"device": "mobile", "os": "windows"},
        {"pingback_url": "https://example.com/"},
    ],
)
def test_a_request_the_provider_would_refuse_is_not_made(changes: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        _params(**changes)


@pytest.mark.parametrize("language", ["en", "pt", "zh-TW", "sr-Latn"])
def test_documented_language_codes_are_taken(language: str) -> None:
    assert _params(language_code=language).language_code == language


BING = Path(__file__).parents[2] / "fixtures" / "dataforseo" / "bing"


def _bing(**changes: Any) -> CanonicalRequest:
    fields: dict[str, Any] = {
        "keyword": "best crm",
        "location_code": 2840,
        "language_code": "en",
        "device": "mobile",
        "os": "ios",
        "depth": 100,
    }
    fields.update(changes)
    params = SerpOrganicParams(**fields)
    return CanonicalRequest(task_id="1", run_id=uuid.uuid4(), priority="standard", params=params)


def test_a_bing_task_sends_only_the_fields_bing_takes() -> None:
    body = bing_task_body(_bing(queue="priority"), "tag-1")
    assert body == {
        "keyword": "best crm",
        "location_code": 2840,
        "language_code": "en",
        "device": "mobile",
        "os": "ios",
        "depth": 100,
        "priority": 2,
        "tag": "tag-1",
    }
    assert set(bing_task_body(_bing(os=None), "t")) == {
        "keyword",
        "location_code",
        "language_code",
        "device",
        "depth",
        "priority",
        "tag",
    }


def test_a_google_only_option_is_refused_for_bing() -> None:
    with pytest.raises(ValueError, match="Bing"):
        bing_task_body(_bing(se_domain="google.com"), "t")
    with pytest.raises(ValueError, match="Bing"):
        bing_task_body(_bing(people_also_ask_click_depth=1), "t")


def test_a_live_bing_call_has_no_queue_or_tag_and_looks_200_deep_at_most() -> None:
    assert set(bing_live_body(_bing())) == {
        "keyword",
        "location_code",
        "language_code",
        "device",
        "os",
        "depth",
    }
    with pytest.raises(ValueError, match="200"):
        bing_live_body(_bing(depth=300))


def test_the_bing_endpoint_and_the_engine_of_each_endpoint() -> None:
    assert BING_ENDPOINT.base == "/v3/serp/bing/organic"
    assert BING_ENDPOINT.payload_slug == "serp_bing_organic_advanced"
    assert [engine_of(e) for e in (SERP_ORGANIC, SERP_ORGANIC_LIVE)] == ["google", "google"]
    assert [engine_of(e) for e in (SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE)] == ["bing", "bing"]


def test_bing_languages_are_the_two_letter_codes_of_the_captured_list() -> None:
    listed = json.loads((BING / "serp_languages.json").read_text())["tasks"][0]["result"]
    codes = {entry["language_code"] for entry in listed}
    assert len(codes) == 49
    assert {code for code in codes if "-" not in code} == BING_LANGUAGES
    assert "pt" not in BING_LANGUAGES
    assert "zh" not in BING_LANGUAGES
