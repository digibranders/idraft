"""The AI engines and the base plan (docs/07 sections 1, 3 and 7; owner, 2026-11-11)."""

from decimal import Decimal

import pytest

from idraft.domain.ai_engines import (
    BASE_PLAN,
    DEFAULT_DEVICE,
    ENGINES,
    PROMPT_ENGINES,
    PROMPT_TEXT_MAX,
    BasePlan,
    EngineCode,
    ObservationClass,
    device_of,
    monthly_cost,
)


def test_three_engines_are_asked_per_prompt_through_their_own_endpoints() -> None:
    assert {code: engine.endpoint for code, engine in PROMPT_ENGINES.items()} == {
        EngineCode.CHATGPT_WEB: "ai_optimization/chat_gpt/llm_scraper",
        EngineCode.GEMINI_WEB: "ai_optimization/gemini/llm_scraper",
        EngineCode.GOOGLE_AI_MODE: "serp/google/ai_mode",
    }
    assert all(engine.code is code for code, engine in ENGINES.items())
    assert {code: engine.observation_class for code, engine in ENGINES.items()} == {
        EngineCode.CHATGPT_WEB: ObservationClass.CONSUMER_UI,
        EngineCode.GEMINI_WEB: ObservationClass.CONSUMER_UI,
        EngineCode.GOOGLE_AI_MODE: ObservationClass.SERP_AI,
        EngineCode.GOOGLE_AI_OVERVIEW: ObservationClass.SERP_AI,
    }


def test_google_ai_overview_is_read_from_rank_checks_never_asked_per_prompt() -> None:
    engine = ENGINES[EngineCode.GOOGLE_AI_OVERVIEW]
    assert (engine.label, engine.vendor) == ("Google AI Overview", "google")
    assert engine.exposes_citations
    assert not engine.exposes_fanout
    assert engine.keyword_level
    assert engine.runs_at("Country")
    assert not engine.runs_at("City")
    assert set(PROMPT_ENGINES) == set(EngineCode) - {EngineCode.GOOGLE_AI_OVERVIEW}
    assert not any(engine.keyword_level for engine in PROMPT_ENGINES.values())


@pytest.mark.parametrize(
    ("code", "limit"),
    [
        (EngineCode.CHATGPT_WEB, 2000),
        (EngineCode.GEMINI_WEB, 2000),
        (EngineCode.GOOGLE_AI_MODE, 700),
    ],
)
def test_a_prompt_fits_an_engine_up_to_its_limit(code: EngineCode, limit: int) -> None:
    engine = ENGINES[code]
    assert engine.fits("x" * limit)
    assert not engine.fits("x" * (limit + 1))


def test_the_longest_prompt_any_engine_takes_is_the_text_limit() -> None:
    assert PROMPT_TEXT_MAX == 2000


def test_every_engine_runs_in_countries_only() -> None:
    for engine in ENGINES.values():
        assert engine.runs_at("Country")
        assert not engine.runs_at("City")


def test_the_base_plan_is_150_prompts_every_second_day_on_the_standard_queue() -> None:
    assert (
        BasePlan(max_prompts=150, run_every_days=2, queue="standard", answers_per_engine=1)
        == BASE_PLAN
    )
    assert BASE_PLAN.provider_mode == "standard_queue"


def test_a_full_base_plan_costs_about_8_22_a_month_on_three_engines() -> None:
    per_engine = monthly_cost(BASE_PLAN.max_prompts, Decimal("0.0012"))
    # 150 prompts x a run every 2 days, 365 / 24 runs a month, x $0.0012 a task.
    assert per_engine == Decimal("2.74")
    assert per_engine * len(PROMPT_ENGINES) == Decimal("8.22")


def test_the_cost_grows_with_runs_and_answers() -> None:
    plan = BasePlan(max_prompts=10, run_every_days=7, queue="priority", answers_per_engine=3)
    # 10 x 3 x $0.0024 a run, 365 / 84 runs a month = $0.313.
    assert monthly_cost(10, Decimal("0.0024"), plan) == Decimal("0.31")
    assert monthly_cost(0, Decimal("0.0012")) == Decimal("0.00")


def test_only_ai_mode_takes_a_device() -> None:
    assert {code: engine.supports_device for code, engine in ENGINES.items()} == {
        EngineCode.CHATGPT_WEB: False,
        EngineCode.GEMINI_WEB: False,
        EngineCode.GOOGLE_AI_MODE: True,
        EngineCode.GOOGLE_AI_OVERVIEW: False,
    }
    assert DEFAULT_DEVICE == "desktop"


@pytest.mark.parametrize(
    ("params", "device"),
    [
        ({"device": "mobile"}, "mobile"),
        ({"device": "desktop"}, "desktop"),
        ({}, "desktop"),
        ({"device": "tablet"}, "desktop"),
        ({"device": 3}, "desktop"),
        ({"device": None}, "desktop"),
        ({"other": "mobile"}, "desktop"),
        (None, "desktop"),
        ([], "desktop"),
        ("mobile", "desktop"),
    ],
)
def test_the_device_of_saved_params_is_desktop_unless_it_says_mobile_or_desktop(
    params: object, device: str
) -> None:
    assert device_of(params) == device
