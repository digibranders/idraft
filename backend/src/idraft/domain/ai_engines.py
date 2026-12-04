"""The AI engines of prompt tracking, slice 1, and the base plan (docs/07-dataforseo-ai-
integration.md sections 1, 3 and 7; spec 2026-11-11 sections 2 to 5).

Pure values. The API checks prompts against them, migration 0018 seeded `ai.engines` and the
price book with the same values (tests/db/test_ai_schema.py keeps the two equal), and the AI
workload reads the endpoints, the length limits and the plan.

Billing does not exist yet, so the base plan is configuration (owner, 2026-11-11). It is enforced
where such limits already live: the prompt limit through
`core.workspace_quotas.max_active_prompts` (default 150 since migration 0018), the runs per week
through the project's schedules (`idraft.ai.schedule`), and the answers per engine through
`ai.project_engines.replicates`.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum
from types import MappingProxyType
from typing import Final, Literal

# Every slice 1 engine is collected through DataForSEO.
PROVIDER_CODE: Final = "dataforseo"
# `core.locations.location_type` of a country.
COUNTRY: Final = "Country"


class EngineCode(StrEnum):
    CHATGPT_WEB = "chatgpt_web"
    GEMINI_WEB = "gemini_web"
    GOOGLE_AI_MODE = "google_ai_mode"
    GOOGLE_AI_OVERVIEW = "google_ai_overview"


class ObservationClass(StrEnum):
    """`ai.engines.observation_class` and `ai.observations.observation_class` (doc 04 8.1)."""

    CONSUMER_UI = "consumer_ui"
    OFFICIAL_API = "official_api"
    SERP_AI = "serp_ai"


@dataclass(frozen=True, slots=True)
class Engine:
    code: EngineCode
    label: str
    observation_class: ObservationClass
    vendor: str
    exposes_citations: bool
    exposes_fanout: bool
    # The `provider_endpoint` of a task in the ledger and the `endpoint` of its price.
    endpoint: str
    # The longest prompt the endpoint takes (doc 07 sections 3.1 to 3.3). A longer prompt is
    # saved and skipped for this engine.
    max_prompt_chars: int
    # Where the engine runs. Countries only in slice 1: the ChatGPT scraper takes no city (doc 07
    # section 3.1), and the other two follow so that a prompt stands for one market everywhere.
    location_types: frozenset[str]
    # The engine asks from a desktop or a mobile device, a project setting (WP-31). AI Mode only.
    supports_device: bool = False
    # Read from the rank checks of a prompt's linked keyword, never asked per prompt: no task, no
    # endpoint, no price, no schedule. Its `endpoint` is empty and `max_prompt_chars` is 0.
    keyword_level: bool = False

    def fits(self, text: str) -> bool:
        return len(text) <= self.max_prompt_chars

    def runs_at(self, location_type: str) -> bool:
        return location_type in self.location_types


_COUNTRIES_ONLY: Final = frozenset({COUNTRY})

ENGINES: Final[Mapping[EngineCode, Engine]] = MappingProxyType(
    {
        EngineCode.CHATGPT_WEB: Engine(
            code=EngineCode.CHATGPT_WEB,
            label="ChatGPT",
            observation_class=ObservationClass.CONSUMER_UI,
            vendor="openai",
            exposes_citations=True,
            exposes_fanout=True,
            endpoint="ai_optimization/chat_gpt/llm_scraper",
            max_prompt_chars=2000,
            location_types=_COUNTRIES_ONLY,
        ),
        EngineCode.GEMINI_WEB: Engine(
            code=EngineCode.GEMINI_WEB,
            label="Gemini",
            observation_class=ObservationClass.CONSUMER_UI,
            vendor="google",
            exposes_citations=True,
            exposes_fanout=False,
            endpoint="ai_optimization/gemini/llm_scraper",
            # Doc 07 section 3.2: the same request shape as the ChatGPT scraper.
            max_prompt_chars=2000,
            location_types=_COUNTRIES_ONLY,
        ),
        EngineCode.GOOGLE_AI_MODE: Engine(
            code=EngineCode.GOOGLE_AI_MODE,
            label="Google AI Mode",
            observation_class=ObservationClass.SERP_AI,
            vendor="google",
            exposes_citations=True,
            exposes_fanout=False,
            endpoint="serp/google/ai_mode",
            max_prompt_chars=700,
            location_types=_COUNTRIES_ONLY,
            supports_device=True,
        ),
        EngineCode.GOOGLE_AI_OVERVIEW: Engine(
            code=EngineCode.GOOGLE_AI_OVERVIEW,
            label="Google AI Overview",
            observation_class=ObservationClass.SERP_AI,
            vendor="google",
            exposes_citations=True,
            exposes_fanout=False,
            endpoint="",
            max_prompt_chars=0,
            location_types=_COUNTRIES_ONLY,
            keyword_level=True,
        ),
    }
)

# The engines a prompt is asked on: the planner, the price book, the schedules, run-now and the
# prompt cost estimates read these and never `ENGINES`.
PROMPT_ENGINES: Final[Mapping[EngineCode, Engine]] = MappingProxyType(
    {code: engine for code, engine in ENGINES.items() if not engine.keyword_level}
)

# The longest prompt that can be saved: the longest any prompt engine takes.
PROMPT_TEXT_MAX: Final = max(engine.max_prompt_chars for engine in PROMPT_ENGINES.values())

EngineDevice = Literal["desktop", "mobile"]
DEFAULT_DEVICE: Final[EngineDevice] = "desktop"


def device_of(params: object) -> EngineDevice:
    """The device saved in a project engine's `provider_params`; the default when the params hold
    none, hold anything but `desktop` or `mobile`, or are not an object."""
    device = params.get("device") if isinstance(params, Mapping) else None
    return "mobile" if device == "mobile" else DEFAULT_DEVICE


type Queue = Literal["standard", "priority"]


@dataclass(frozen=True, slots=True)
class BasePlan:
    """What a workspace gets until billing exists."""

    max_prompts: int
    # Every active prompt is asked once every this many days.
    run_every_days: int
    queue: Queue
    answers_per_engine: int

    @property
    def provider_mode(self) -> str:
        """The plan's queue as `ops.schedules.provider_mode` names it."""
        return f"{self.queue}_queue"


BASE_PLAN: Final = BasePlan(
    max_prompts=150, run_every_days=2, queue="standard", answers_per_engine=1
)

_DAYS_PER_YEAR: Final = 365
_CENT: Final = Decimal("0.01")


def monthly_cost(prompts: int, unit_price: Decimal, plan: BasePlan = BASE_PLAN) -> Decimal:
    """What one engine costs for this many prompts in an average month (365 days over 12, a run
    every `run_every_days`), to the cent: doc 07 section 7.2 with the plan's runs and answers."""
    per_run = Decimal(prompts * plan.answers_per_engine) * unit_price
    return (per_run * _DAYS_PER_YEAR / (plan.run_every_days * 12)).quantize(
        _CENT, rounding=ROUND_HALF_UP
    )
