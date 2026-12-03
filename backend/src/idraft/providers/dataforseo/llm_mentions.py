"""DataForSEO LLM Mentions for the site footprint (WP-78; contract and prices in
docs/spikes/2026-12-03-llm-mentions-contract.md).

Every call is one paid live task: $0.10 plus $0.001 for each row returned. Each takes a turn
under the `llm_mentions` family limit. A call that may have reached the provider and has no
readable answer is a `TIMEOUT` (it may have been charged); the caller never sends it again.
Rows that cannot be read are skipped and counted, never a crash.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_UP, Decimal
from typing import Final, Literal, Protocol

from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import ProviderCallError, ProviderError
from idraft.providers.dataforseo.client import DataForSeoClient, TaskAnswer
from idraft.providers.dataforseo.errors import read_status

FAMILY: Final = "llm_mentions"
BASE: Final = "/v3/ai_optimization/llm_mentions"
# The price list (docs/spikes/2026-12-03-llm-mentions-contract.md); the migration's price book
# rows carry the same two numbers.
REQUEST_PRICE: Final = Decimal("0.1")
ROW_PRICE: Final = Decimal("0.001")
# One call returning the largest answer of every endpoint (1,000 rows) costs about $1.10; a
# larger reported cost is a fault of the answer, not a price.
CALL_COST_MAX: Final = Decimal("5.00")
SEARCH_LIMIT_MAX: Final = 1000
# `multi_target_metrics` takes 2 to 10 sets of targets.
SETS_MIN: Final = 2
SETS_MAX: Final = 10
_COST_STEP: Final = Decimal("0.000001")
Platform = Literal["google", "chat_gpt"]
K = ProviderErrorKind


@dataclass(frozen=True, slots=True)
class SourceLink:
    url: str
    title: str


@dataclass(frozen=True, slots=True)
class MentionAnswer:
    platform: Platform
    question: str
    answer: str
    ai_search_volume: int
    first_seen: date | None
    last_seen: date | None
    sources: tuple[SourceLink, ...]
    fan_out: tuple[str, ...] | None


@dataclass(frozen=True, slots=True)
class SearchResult:
    answers: tuple[MentionAnswer, ...]
    # Rows of the answer that could not be read.
    skipped: int
    # The provider's count of all answers that match, whatever `limit` returned.
    total_count: int
    cost: Decimal | None


@dataclass(frozen=True, slots=True)
class TargetTotals:
    mentions: int
    ai_search_volume: int
    cost: Decimal | None


@dataclass(frozen=True, slots=True)
class MonthPoint:
    year: int
    month: int
    mentions: int
    ai_search_volume: int


@dataclass(frozen=True, slots=True)
class HistoryResult:
    points: tuple[MonthPoint, ...]
    skipped: int
    cost: Decimal | None


@dataclass(frozen=True, slots=True)
class DomainCount:
    domain: str
    mentions: int
    ai_search_volume: int


@dataclass(frozen=True, slots=True)
class CompareResult:
    counts: tuple[DomainCount, ...]
    skipped: int
    cost: Decimal | None


@dataclass(frozen=True, slots=True)
class Market:
    location_code: int
    location_name: str
    language_code: str
    platforms: tuple[Platform, ...]
    responses: int


class LlmMentionsApi(Protocol):
    """What the footprint read calls; `LlmMentions` is the real one, tests use a stand-in."""

    async def search_mentions(
        self,
        domain: str,
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
        limit: int,
    ) -> SearchResult: ...

    async def target_metrics(
        self, domain: str, *, platform: Platform, location_code: int, language_code: str
    ) -> TargetTotals: ...

    async def historical(
        self,
        domain: str,
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
        date_from: date,
        date_to: date,
    ) -> HistoryResult: ...

    async def multi_target_metrics(
        self,
        domains: Sequence[str],
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
    ) -> CompareResult: ...

    async def locations_and_languages(self) -> tuple[Market, ...]: ...


def _mismatch(message: str) -> ProviderCallError:
    return ProviderCallError(ProviderError(kind=K.SCHEMA_MISMATCH, message=message))


def _mapping(value: object) -> Mapping[str, object]:
    return value if isinstance(value, Mapping) else {}


def _count(value: object) -> int | None:
    """A whole number of zero or more, or None (a bool, a float, a negative or text)."""
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return None
    return value


def cost_of(value: object) -> Decimal | None:
    """The cost the answer reports, rounded up to a millionth of a dollar, or None: absent,
    zero, negative or above `CALL_COST_MAX` (the price book estimate is used then)."""
    if isinstance(value, bool) or not isinstance(value, int | float | Decimal):
        return None
    number = Decimal(str(value))
    if not number.is_finite() or not 0 < number <= CALL_COST_MAX:
        return None
    return number.quantize(_COST_STEP, rounding=ROUND_UP)


def _day(value: object) -> date | None:
    """The date of "2026-05-09 00:00:00 +00:00", or None."""
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _entity(domain: str) -> dict[str, object]:
    # `sources`: answers that cite the site, not answers that only name it.
    return {"domain": domain, "search_scope": "sources", "include_subdomains": True}


def _source(raw: object) -> SourceLink | None:
    item = _mapping(raw)
    url = item.get("url")
    if not isinstance(url, str) or not url:
        return None
    title = item.get("title")
    return SourceLink(url=url, title=title if isinstance(title, str) else "")


def _answer(raw: object, platform: Platform) -> MentionAnswer | None:
    item = _mapping(raw)
    question = item.get("question")
    volume = item.get("ai_search_volume")
    if not isinstance(question, str) or not question.strip():
        return None
    sources = item.get("sources")
    if not isinstance(sources, Sequence) or isinstance(sources, str):
        return None
    answer = item.get("answer")
    fan_out = item.get("fan_out_queries")
    return MentionAnswer(
        platform=platform,
        question=question.strip(),
        answer=answer if isinstance(answer, str) else "",
        ai_search_volume=_count(volume) or 0,
        first_seen=_day(item.get("first_response_at")),
        last_seen=_day(item.get("last_response_at")),
        sources=tuple(link for link in map(_source, sources) if link is not None),
        fan_out=(
            tuple(q for q in fan_out if isinstance(q, str))
            if isinstance(fan_out, Sequence) and not isinstance(fan_out, str)
            else None
        ),
    )


class LlmMentions:
    def __init__(self, client: DataForSeoClient) -> None:
        self._client = client

    async def _call(
        self, path: str, body: list[dict[str, object]]
    ) -> tuple[TaskAnswer, Mapping[str, object]]:
        answered = await self._client.call("POST", path, family=FAMILY, sending=True, body=body)
        task = answered.tasks[0] if answered.tasks else None
        if task is None:
            # The call was paid for and the answer names no task: its outcome is unknown.
            raise ProviderCallError(
                ProviderError(kind=K.TIMEOUT, message="the answer names no task")
            )
        outcome = read_status(task.status_code, task.status_message, sending=True)
        if isinstance(outcome, ProviderError):
            raise ProviderCallError(outcome)
        first = task.result[0] if task.result else None
        if first is not None and not isinstance(first, Mapping):
            raise _mismatch("a result that is not an object")
        return task, _mapping(first)

    @staticmethod
    def _base(platform: Platform, location_code: int, language_code: str) -> dict[str, object]:
        return {
            "platform": platform,
            "location_code": location_code,
            "language_code": language_code,
        }

    async def search_mentions(
        self,
        domain: str,
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
        limit: int,
    ) -> SearchResult:
        if not 1 <= limit <= SEARCH_LIMIT_MAX:
            raise ValueError(f"limit must be 1 to {SEARCH_LIMIT_MAX}, got {limit}")
        body = {
            **self._base(platform, location_code, language_code),
            "target": [_entity(domain)],
            "limit": limit,
            "order_by": ["ai_search_volume,desc"],
        }
        task, found = await self._call(f"{BASE}/search_mentions/live", [body])
        items = found.get("items") or []
        if not isinstance(items, Sequence) or isinstance(items, str):
            raise _mismatch("items that are not a list")
        parsed = [_answer(item, platform) for item in items]
        answers = tuple(a for a in parsed if a is not None)
        total = _count(found.get("total_count"))
        if total is None:
            if items:
                # A total guessed from the items would end the read as if it were complete.
                raise _mismatch("a list with no total")
            total = 0
        return SearchResult(
            answers=answers,
            skipped=len(parsed) - len(answers),
            total_count=total,
            cost=cost_of(task.cost),
        )

    async def target_metrics(
        self, domain: str, *, platform: Platform, location_code: int, language_code: str
    ) -> TargetTotals:
        body = {
            **self._base(platform, location_code, language_code),
            "target": [_entity(domain)],
        }
        task, found = await self._call(f"{BASE}/target_metrics/live", [body])
        total = _mapping(_mapping(found.get("aggregated_metrics")).get("total"))
        mentions = _count(total.get("mentions"))
        volume = _count(total.get("ai_search_volume"))
        if mentions is None or volume is None:
            raise _mismatch("totals that cannot be read")
        return TargetTotals(mentions=mentions, ai_search_volume=volume, cost=cost_of(task.cost))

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
        body = {
            **self._base(platform, location_code, language_code),
            "target": [_entity(domain)],
            "date_from": date_from.isoformat(),
            "date_to": date_to.isoformat(),
        }
        task, found = await self._call(f"{BASE}/historical/live", [body])
        items = found.get("items") or []
        if not isinstance(items, Sequence) or isinstance(items, str):
            raise _mismatch("items that are not a list")
        points: list[MonthPoint] = []
        for raw in items:
            item = _mapping(raw)
            metrics = _mapping(item.get("metrics"))
            year, month = _count(item.get("year")), _count(item.get("month"))
            mentions, volume = (
                _count(metrics.get("mentions")),
                _count(metrics.get("ai_search_volume")),
            )
            if None in (year, month, mentions, volume) or not 1 <= (month or 0) <= 12:
                continue
            points.append(MonthPoint(year or 0, month or 0, mentions or 0, volume or 0))
        return HistoryResult(
            points=tuple(points), skipped=len(items) - len(points), cost=cost_of(task.cost)
        )

    async def multi_target_metrics(
        self,
        domains: Sequence[str],
        *,
        platform: Platform,
        location_code: int,
        language_code: str,
    ) -> CompareResult:
        """Answer counts of 2 to 10 sites in one call. Fewer than 2 make no call and cost
        nothing: the provider refuses a comparison of one."""
        unique = list(dict.fromkeys(domains))[:SETS_MAX]
        if len(unique) < SETS_MIN:
            return CompareResult(counts=(), skipped=0, cost=None)
        body = {
            **self._base(platform, location_code, language_code),
            "targets": [{"key": d, "target": [_entity(d)]} for d in unique],
            "limit": SETS_MAX,
        }
        task, found = await self._call(f"{BASE}/multi_target_metrics/live", [body])
        items = found.get("items") or []
        if not isinstance(items, Sequence) or isinstance(items, str):
            raise _mismatch("items that are not a list")
        counts: list[DomainCount] = []
        for raw in items:
            item = _mapping(raw)
            total = _mapping(item.get("total"))
            key = item.get("key")
            mentions, volume = _count(total.get("mentions")), _count(total.get("ai_search_volume"))
            if not isinstance(key, str) or mentions is None or volume is None:
                continue
            counts.append(DomainCount(key, mentions, volume))
        return CompareResult(
            counts=tuple(counts), skipped=len(items) - len(counts), cost=cost_of(task.cost)
        )

    async def locations_and_languages(self) -> tuple[Market, ...]:
        """The markets the dataset covers. Free; a read, so a failure is never a charge."""
        answered = await self._client.call(
            "GET", f"{BASE}/locations_and_languages", family=FAMILY, sending=False
        )
        task = answered.tasks[0] if answered.tasks else None
        if task is None:
            raise ProviderCallError(
                ProviderError(kind=K.PROVIDER_ERROR, message="the answer names no task")
            )
        outcome = read_status(task.status_code, task.status_message, sending=False)
        if isinstance(outcome, ProviderError):
            raise ProviderCallError(outcome)
        markets: list[Market] = []
        for raw in task.result or []:
            place = _mapping(raw)
            code = _count(place.get("location_code"))
            name = place.get("location_name")
            languages = place.get("available_languages")
            if code is None or not isinstance(name, str) or not isinstance(languages, Sequence):
                continue
            for language_raw in languages:
                language = _mapping(language_raw)
                platforms = language.get("available_platforms")
                code_language = language.get("language_code")
                if not isinstance(code_language, str) or not isinstance(platforms, Sequence):
                    continue
                known = tuple(p for p in platforms if p in ("google", "chat_gpt"))
                markets.append(
                    Market(
                        location_code=code,
                        location_name=name,
                        language_code=code_language,
                        platforms=known,  # type: ignore[arg-type]
                        responses=_count(language.get("responses_count")) or 0,
                    )
                )
        return tuple(markets)
