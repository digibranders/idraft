"""Helpers for the site footprint tests: a project with the footprint on, and a stand-in for
the LLM Mentions API that records every call and can fail on a chosen one."""

from __future__ import annotations

import json
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import ProviderCallError, ProviderError
from idraft.providers.dataforseo.llm_mentions import (
    CompareResult,
    DomainCount,
    HistoryResult,
    Market,
    MentionAnswer,
    MonthPoint,
    Platform,
    SearchResult,
    SourceLink,
    TargetTotals,
)
from tests.api.auth.support import Workspace, execute
from tests.collectors.crawl_support import site_project
from tests.collectors.rank_support import _entity
from tests.collectors.support import Project
from tests.conftest import PostgresServer

US_EN = Market(2840, "United States", "en", ("google", "chat_gpt"), 1_000)
PREVIEW = Path(__file__).parents[3] / "apps/web/design-preview"


async def open_project(pg: PostgresServer) -> tuple[Workspace, uuid.UUID]:
    """A project with a site, a market the provider has (US, English) and the setting on."""
    workspace, project = await site_project(pg)
    await execute(
        pg,
        "UPDATE core.projects SET settings = jsonb_set(settings, '{site_footprint}', "
        "'{\"enabled\": true}') WHERE id = $1",
        project,
    )
    # A tracked competitor, so the comparison call has two sites to compare.
    await _entity(pg, Project(workspace.id, project), "Rival", "rival.com", "competitor")
    return workspace, project


def provider_error(kind: ProviderErrorKind) -> ProviderCallError:
    return ProviderCallError(ProviderError(kind=kind, message=kind.value))


def answer(platform: Platform, number: int, volume: int = 10) -> MentionAnswer:
    return MentionAnswer(
        platform=platform,
        question=f"question {platform} {number}",
        answer="an answer",
        ai_search_volume=volume,
        first_seen=date(2026, 1, 1),
        last_seen=date(2026, 11, 1),
        sources=(SourceLink("https://example.com/a", "A"), SourceLink("https://other.org/b", "B")),
        fan_out=("a fan out",) if platform == "chat_gpt" else None,
    )


class ReadApi:
    """Answers every call with a small result and records it. `fail` maps the 1-based number of
    a paid call to the error it raises; `cost` is the cost every paid call reports."""

    def __init__(
        self,
        *,
        markets: tuple[Market, ...] = (US_EN,),
        fail: dict[int, ProviderCallError] | None = None,
        cost: Decimal | None = Decimal("0.104"),
        answers: int = 2,
    ) -> None:
        self.markets = markets
        self.fail = fail or {}
        self.cost = cost
        self.answers = answers
        self.calls: list[tuple[str, str, str]] = []
        self.free = 0

    @property
    def paid(self) -> int:
        return len(self.calls)

    def _call(self, name: str, platform: str, domain: str) -> None:
        self.calls.append((name, platform, domain))
        failure = self.fail.get(len(self.calls))
        if failure is not None:
            raise failure

    async def locations_and_languages(self) -> tuple[Market, ...]:
        self.free += 1
        return self.markets

    async def search_mentions(
        self, domain: str, *, platform: Platform, location_code: int, language_code: str, limit: int
    ) -> SearchResult:
        self._call("search_mentions", platform, domain)
        found = tuple(answer(platform, n) for n in range(self.answers))
        return SearchResult(found, 0, self.answers, self.cost)

    async def target_metrics(
        self, domain: str, *, platform: Platform, location_code: int, language_code: str
    ) -> TargetTotals:
        self._call("target_metrics", platform, domain)
        return TargetTotals(self.answers, 10 * self.answers, self.cost)

    async def historical(
        self,
        domain: str,
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
        date_from: date,
        date_to: date,
    ) -> HistoryResult:
        self._call("historical", platform, domain)
        return HistoryResult((MonthPoint(2026, 11, 2, 20),), 0, self.cost)

    async def multi_target_metrics(
        self, domains: Any, *, platform: Platform, location_code: int, language_code: str
    ) -> CompareResult:
        self._call("multi_target_metrics", platform, ",".join(domains))
        return CompareResult(tuple(DomainCount(d, 1, 1) for d in domains), 0, self.cost)


def captured(name: str = "fp-raw.js") -> dict[str, Any]:
    """A real read the design preview was built from: fp-raw.js (eventussecurity.com,
    2026-12-02) or fp-raw-cleanstart.js (cleanstart.com)."""
    text = (PREVIEW / name).read_text()
    loaded: dict[str, Any] = json.loads(
        text[text.index("export const RAW = ") + 19 :].rstrip().rstrip(";")
    )
    return loaded
