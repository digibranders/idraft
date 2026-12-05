"""The DataForSEO adapter (docs/06-dataforseo-seo-integration.md section 4,
docs/05-provider-integrations.md section 3).

One adapter serves every DataForSEO task endpoint the ledger names; what differs between them
is in their `TaskEndpoint`. Tasks are matched to ours by the tag they were sent with, never by
their position in an answer.

After tasks were sent, nothing the answer says may be lost to an exception: a task the answer
does not name for certain is left out of the result, and its outcome stays unknown for the
ledger to resolve.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import ROUND_UP, Decimal
from types import MappingProxyType
from typing import Final

import structlog

from idraft.domain.retries import ProviderErrorKind
from idraft.providers.contract import (
    AcceptedTask,
    CanonicalRequest,
    FetchResult,
    LiveResult,
    ProviderCallError,
    ProviderError,
    ReadyTask,
    RejectedTask,
    SubmitResult,
    SubmittedTask,
)
from idraft.providers.dataforseo import ai, labs, serp
from idraft.providers.dataforseo.client import Answered, DataForSeoClient, TaskAnswer
from idraft.providers.dataforseo.endpoint import TaskEndpoint
from idraft.providers.dataforseo.errors import MESSAGE_MAX, Answer, read_status
from idraft.providers.dataforseo.tags import INSTALLATION, make_tag, read_tag

K = ProviderErrorKind

CODE: Final = "dataforseo"
# Tasks in one `task_post` (DataForSEO refuses more with 40006).
BATCH_SIZE: Final = 100
ENDPOINTS: Final[Mapping[str, TaskEndpoint]] = MappingProxyType(
    {serp.SERP_ORGANIC: serp.ENDPOINT, serp.SERP_BING_ORGANIC: serp.BING_ENDPOINT, **ai.ENDPOINTS}
)
# Each live SERP endpoint: its path, its body, and the task endpoint its answers are shaped like.
_SERP_LIVE: Final[
    Mapping[str, tuple[str, Callable[[CanonicalRequest], dict[str, object]], TaskEndpoint]]
] = MappingProxyType(
    {
        serp.SERP_ORGANIC_LIVE: (serp.LIVE_PATH, serp.live_body, serp.ENDPOINT),
        serp.SERP_BING_ORGANIC_LIVE: (
            serp.BING_LIVE_PATH,
            serp.bing_live_body,
            serp.BING_ENDPOINT,
        ),
    }
)
# Endpoints answered in the call itself.
LIVE_ENDPOINTS: Final = frozenset({labs.KEYWORD_OVERVIEW, *_SERP_LIVE})
# `id_list` gives up to 1,000 tasks a call. A look at a period makes at most this many calls;
# a period that needs more is refused rather than read in part.
ID_LIST_LIMIT: Final = 1_000
ID_LIST_CALLS: Final = 8
# A task id is used in a path: letters, digits and hyphens only.
_TASK_ID: Final = re.compile(r"[0-9A-Za-z-]{1,64}")
# What `ops.collection_tasks.cost_usd`, numeric(14,6), holds.
_COST_STEP: Final = Decimal("0.000001")
_COST_LIMIT: Final = Decimal(10) ** 8
_DATETIME: Final = "%Y-%m-%d %H:%M:%S %z"
_log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class AccountState:
    """What `user_data` says of the account. None where it did not say."""

    balance_usd: Decimal
    calls_per_minute: int | None
    spent_today_usd: Decimal | None


def _invalid(message: str) -> ProviderCallError:
    return ProviderCallError(ProviderError(kind=K.INVALID_REQUEST, message=message))


def _provider_fault(message: str) -> ProviderCallError:
    return ProviderCallError(ProviderError(kind=K.PROVIDER_ERROR, message=message))


def _number(value: object) -> Decimal | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, Decimal) and value.is_finite():
        return value
    return None


def _cost(value: object) -> Decimal | None:
    """A cost as the ledger can hold it, rounded up so a budget never counts less than was
    spent. None for anything that is not a cost."""
    number = _number(value)
    # Compared before rounding: quantizing a huge number raises, and this runs on answers
    # to calls that may have created paid tasks, where nothing may raise.
    if number is None or number < 0 or number >= _COST_LIMIT:
        return None
    try:
        rounded = number.quantize(_COST_STEP, rounding=ROUND_UP)
    except ArithmeticError:
        return None
    return rounded if rounded < _COST_LIMIT else None


def _at(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.strptime(value, _DATETIME)
    except ValueError:
        return None


def _failed(task_id: str, error: ProviderError) -> LiveResult:
    return LiveResult(task_id=task_id, status="failed", error=error)


def _utc(moment: datetime) -> str:
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise ValueError("a period is given in times with their time zone")
    return moment.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S +00:00")


def _field(value: object, *path: str) -> object:
    for key in path:
        if not isinstance(value, dict):
            return None
        value = value.get(key)
    return value


class DataForSeo:
    """The `Provider` for DataForSEO's task endpoints."""

    code: Final = CODE
    lists_submissions: Final = True

    def __init__(
        self,
        client: DataForSeoClient,
        *,
        installation: str,
        endpoints: Mapping[str, TaskEndpoint] = ENDPOINTS,
    ) -> None:
        if not INSTALLATION.fullmatch(installation):
            raise ValueError("an installation is 1 to 16 lowercase letters and digits")
        self._client = client
        self._installation = installation
        self._endpoints = endpoints

    def _endpoint(self, endpoint: str) -> TaskEndpoint:
        spec = self._endpoints.get(endpoint)
        if spec is None:
            raise ValueError(f"unknown DataForSEO endpoint {endpoint!r}")
        return spec

    def _endpoint_to_call(self, endpoint: str) -> TaskEndpoint:
        """The endpoint, or a refused call: its callers then know nothing was sent."""
        try:
            return self._endpoint(endpoint)
        except ValueError as error:
            raise _invalid(str(error)) from None

    def is_live(self, endpoint: str) -> bool:
        if endpoint in LIVE_ENDPOINTS:
            return True
        self._endpoint(endpoint)
        return False

    def batch_size(self, endpoint: str) -> int:
        if endpoint in _SERP_LIVE:
            return 1  # a live SERP call is one search
        if self.is_live(endpoint):
            return labs.BATCH_SIZE
        return BATCH_SIZE

    def result_lifetime(self, endpoint: str) -> timedelta:
        if endpoint in _SERP_LIVE:
            return labs.RESULT_LIFETIME
        if self.is_live(endpoint):
            return labs.RESULT_LIFETIME
        return self._endpoint(endpoint).result_lifetime

    def payload_slug(self, endpoint: str) -> str:
        if endpoint in _SERP_LIVE:
            # The answer has the shape of `task_get/advanced`, so it is kept as one.
            return _SERP_LIVE[endpoint][2].payload_slug
        if self.is_live(endpoint):
            return labs.PAYLOAD_SLUG
        return self._endpoint(endpoint).payload_slug

    async def _serp_live(
        self, endpoint: str, requests: Sequence[CanonicalRequest]
    ) -> list[LiveResult]:
        """One live search a call. A request that cannot be sent fails on its own; a call that
        fails fails its request, and the others keep theirs."""
        path, build, _ = _SERP_LIVE[endpoint]
        results: list[LiveResult] = []
        seen: set[str] = set()
        for request in requests:
            try:
                if request.task_id in seen:
                    raise ValueError("the task is already in this call")
                body = build(request)
            except (TypeError, ValueError) as error:
                refusal = ProviderError(kind=K.INVALID_REQUEST, message=f"not sent: {error}")
                results.append(_failed(request.task_id, refusal))
                continue
            seen.add(request.task_id)
            try:
                answered = await self._client.call(
                    "POST", path, family=serp.LIVE_FAMILY, sending=True, body=[body]
                )
            except ProviderCallError as error:
                results.append(_failed(request.task_id, error.error))
                continue
            # From here on nothing may raise: the call may have been paid for.
            try:
                results.append(await self._serp_live_answer(answered, request.task_id))
            except Exception as error:
                _log.exception("a live SERP answer could not be read; it is asked for again")
                unread = ProviderError(kind=K.TIMEOUT, message=type(error).__name__)
                results.append(_failed(request.task_id, unread))
        return results

    async def _serp_live_answer(self, answered: Answered, task_id: str) -> LiveResult:
        task = answered.tasks[0] if len(answered.tasks) == 1 else None
        if task is None:
            unreadable = ProviderError(
                kind=K.TIMEOUT, message="the answer did not hold one readable task"
            )
            return _failed(task_id, unreadable)
        outcome = read_status(task.status_code, task.status_message, sending=True)
        if isinstance(outcome, ProviderError):
            await self._client.slow_if_limited(outcome)
            return _failed(task_id, outcome)
        cost = _cost(task.cost)
        if cost is not None and cost > serp.LIVE_CALL_COST_MAX:
            _log.error("a live SERP call's cost is not believed", cost_usd=str(cost))
            cost = None
        return LiveResult(
            task_id=task_id,
            call_id=task.id,
            status="ready",
            body=answered.content,
            content_type=answered.content_type,
            cost_usd=cost,
        )

    async def live(self, endpoint: str, requests: Sequence[CanonicalRequest]) -> list[LiveResult]:
        """One `keyword_overview/live` call per location and language among the requests (the
        dispatcher cuts batches so there is one). A request that cannot be sent fails on its
        own, without being sent: another endpoint's, a task id given twice, or a keyword Labs
        does not take. A call that fails fails its requests; the other calls keep theirs."""
        if endpoint not in LIVE_ENDPOINTS:
            raise _invalid(f"{endpoint!r} is not a live DataForSEO endpoint")
        if endpoint in _SERP_LIVE:
            if len(requests) > 1:
                raise _invalid(f"{len(requests)} searches in one live call; it takes one")
            return await self._serp_live(endpoint, requests)
        if len(requests) > labs.BATCH_SIZE:
            raise _invalid(f"{len(requests)} keywords in one call; Labs takes {labs.BATCH_SIZE}")
        results: list[LiveResult] = []
        calls: dict[tuple[int, str], list[tuple[str, str]]] = {}
        seen: set[str] = set()
        for request in requests:
            try:
                params = labs.params_of(request)
                if request.task_id in seen:
                    raise ValueError("the task is already in this call")
                if not labs.accepts(params.keyword):
                    raise ValueError(
                        f"Labs takes keywords of at most {labs.KEYWORD_MAX} characters"
                    )
            except (TypeError, ValueError) as error:
                refusal = ProviderError(kind=K.INVALID_REQUEST, message=f"not sent: {error}")
                results.append(_failed(request.task_id, refusal))
                continue
            seen.add(request.task_id)
            calls.setdefault((params.location_code, params.language_code), []).append(
                (request.task_id, params.keyword)
            )
        for (location_code, language_code), members in calls.items():
            results += await self._live_call(location_code, language_code, members)
        return results

    async def _live_call(
        self, location_code: int, language_code: str, members: Sequence[tuple[str, str]]
    ) -> list[LiveResult]:
        """One call, for these (task id, keyword) pairs. A keyword two tasks share (in two
        spellings Labs reads as one) is sent once; both tasks get the answer."""
        first_spelling: dict[str, str] = {}
        for _, keyword in members:
            first_spelling.setdefault(labs.match_key(keyword), keyword)
        keywords = list(first_spelling.values())
        body = labs.build(location_code, language_code, keywords)
        try:
            answered = await self._client.call(
                "POST", labs.PATH, family=labs.FAMILY, sending=True, body=[body]
            )
        except ProviderCallError as error:
            return [_failed(task_id, error.error) for task_id, _ in members]
        # From here on nothing may raise: the call may have been paid for.
        try:
            return await self._live_answer(answered, members)
        except Exception as error:
            _log.exception("a live answer could not be read; it is asked for again")
            unread = ProviderError(kind=K.TIMEOUT, message=type(error).__name__)
            return [_failed(task_id, unread) for task_id, _ in members]

    async def _live_answer(
        self, answered: Answered, members: Sequence[tuple[str, str]]
    ) -> list[LiveResult]:
        task = answered.tasks[0] if len(answered.tasks) == 1 else None
        if task is None:
            unreadable = ProviderError(
                kind=K.TIMEOUT, message="the answer did not hold one readable task"
            )
            return [_failed(task_id, unreadable) for task_id, _ in members]
        outcome = read_status(task.status_code, task.status_message, sending=True)
        if isinstance(outcome, ProviderError):
            await self._client.slow_if_limited(outcome)
            return [_failed(task_id, outcome) for task_id, _ in members]
        cost = _cost(task.cost)
        if cost is not None and cost > labs.CALL_COST_MAX:
            _log.error("a live call's cost is not believed", cost_usd=str(cost))
            cost = None
        shares = labs.split_cost(cost, len(members))
        return [
            LiveResult(
                task_id=task_id,
                call_id=task.id,
                status="ready",
                body=answered.content,
                content_type=answered.content_type,
                cost_usd=share,
            )
            for (task_id, _), share in zip(members, shares, strict=True)
        ]

    def _tag(self, request: CanonicalRequest) -> str:
        if request.attempt is None:
            raise ValueError("the request is not bound to an attempt")
        try:
            task_id = int(request.task_id)
        except ValueError:
            raise ValueError("the task id is not a number") from None
        return make_tag(self._installation, task_id, request.attempt, request.run_id)

    async def submit(self, endpoint: str, requests: Sequence[CanonicalRequest]) -> SubmitResult:
        spec = self._endpoint_to_call(endpoint)
        if len(requests) > BATCH_SIZE:
            raise _invalid(f"{len(requests)} tasks in one call; DataForSEO takes {BATCH_SIZE}")
        by_tag: dict[str, str] = {}
        tasks: list[dict[str, object]] = []
        rejected: list[RejectedTask] = []
        for request in requests:
            try:
                tag = self._tag(request)
                if tag in by_tag:
                    raise ValueError("the same attempt at the task is already in this call")
                tasks.append(spec.build(request, tag))
            except Exception as error:
                # Not sent, so certainly not created: refused on its own.
                refusal = ProviderError(kind=K.INVALID_REQUEST, message=f"not sent: {error}")
                rejected.append(RejectedTask(task_id=request.task_id, error=refusal))
                continue
            by_tag[tag] = request.task_id
        if not tasks:
            return SubmitResult(rejected=tuple(rejected))

        answered = await self._client.call(
            "POST", f"{spec.base}/task_post", sending=True, body=tasks
        )
        # From here on nothing may raise: the answer names tasks that may be paid for.
        accepted: list[AcceptedTask] = []
        limited: ProviderError | None = None
        for task in answered.tasks:
            try:
                echoed = _field(task.data, "tag") if task is not None else None
                task_id = by_tag.get(echoed) if isinstance(echoed, str) else None
                if task is None or task_id is None:
                    continue
                outcome = read_status(task.status_code, task.status_message, sending=True)
                if outcome is Answer.OK and task.id is not None:
                    cost = _cost(task.cost)
                    accepted.append(
                        AcceptedTask(task_id=task_id, provider_task_id=task.id, cost_usd=cost)
                    )
                elif isinstance(outcome, ProviderError) and outcome.kind is not K.TIMEOUT:
                    if outcome.kind is K.RATE_LIMITED:
                        limited = outcome
                    rejected.append(RejectedTask(task_id=task_id, error=outcome))
                # Anything else leaves the task's outcome unknown: it may have been created.
            except Exception:
                _log.exception("a task of the answer could not be read; its outcome is unknown")
        if limited is not None:
            await self._client.slow_if_limited(limited)
        return SubmitResult(accepted=tuple(accepted), rejected=tuple(rejected))

    async def _only_task(self, answered: Answered) -> TaskAnswer:
        """The one task of an answer about one thing, which must itself have worked."""
        if len(answered.tasks) != 1 or answered.tasks[0] is None:
            raise _provider_fault("the answer did not hold one readable task")
        task = answered.tasks[0]
        outcome = read_status(task.status_code, task.status_message, sending=False)
        if isinstance(outcome, ProviderError):
            await self._client.slow_if_limited(outcome)
            raise ProviderCallError(outcome)
        return task

    async def list_ready(self, endpoint: str) -> Sequence[ReadyTask]:
        spec = self._endpoint_to_call(endpoint)
        answered = await self._client.call("GET", f"{spec.base}/tasks_ready", family="tasks_ready")
        task = await self._only_task(answered)
        ready: list[ReadyTask] = []
        for item in task.result or ():
            provider_task_id = _field(item, "id")
            # One entry that cannot be read is left for the id sweeper to find.
            if isinstance(provider_task_id, str) and _TASK_ID.fullmatch(provider_task_id):
                echo = read_tag(_field(item, "tag"), self._installation)
                ready.append(ReadyTask(provider_task_id=provider_task_id, echo=echo))
        return ready

    async def fetch(self, endpoint: str, provider_task_id: str) -> FetchResult:
        spec = self._endpoint_to_call(endpoint)
        if not _TASK_ID.fullmatch(provider_task_id):
            raise _invalid("not a DataForSEO task id")
        answered = await self._client.call("GET", f"{spec.base}/{spec.result}/{provider_task_id}")
        task = answered.tasks[0] if len(answered.tasks) == 1 else None
        if task is None or task.id != provider_task_id:
            raise _provider_fault("the answer was not about the task asked for")
        outcome = read_status(task.status_code, task.status_message, sending=False)
        if outcome is Answer.NOT_READY:
            return FetchResult(provider_task_id=provider_task_id, status="pending")
        if isinstance(outcome, ProviderError):
            await self._client.slow_if_limited(outcome)
            expired = outcome.kind is K.NOT_FOUND_EXPIRED
            return FetchResult(
                provider_task_id=provider_task_id,
                status="expired" if expired else "failed",
                error=outcome,
            )
        if outcome is Answer.NO_RESULTS and endpoint == serp.SERP_BING_ORGANIC:
            # Bing answers 40102 now and then for a search that has results (phase 0: 4 of 6
            # standard tasks). The task was charged at posting; this try failed and is sent again.
            return FetchResult(
                provider_task_id=provider_task_id,
                status="failed",
                error=ProviderError(
                    kind=K.NO_SEARCH_RESULTS,
                    message=(task.status_message or "No Search Results.")[:MESSAGE_MAX],
                    provider_status=task.status_code,
                ),
            )
        # A search with no results is a result too, and is kept like any other.
        return FetchResult(
            provider_task_id=provider_task_id,
            status="ready",
            body=answered.content,
            content_type=answered.content_type,
            cost_usd=_cost(task.cost),
        )

    async def find_submitted(
        self, endpoint: str, since: datetime, until: datetime
    ) -> Sequence[SubmittedTask]:
        """Every task posted in the period, from any endpoint: the tag says which is ours.

        A task left out would be taken for one the provider never received, and sent again.
        So the list is complete or refused: a period with a full page is split in two and each
        half asked for, rather than paged by offset (tasks posted in the same second have no
        order that holds from one call to the next). Tasks listed twice at the halves' shared
        second are kept once.
        """
        spec = self._endpoint_to_call(endpoint)
        _utc(since)
        _utc(until)
        if since >= until:
            raise ValueError("a period starts before it ends")
        found: dict[str, SubmittedTask] = {}
        periods = [(since, until)]
        calls = 0
        while periods:
            start, end = periods.pop()
            if calls == ID_LIST_CALLS:
                raise _provider_fault("more tasks were posted in the period than one look reads")
            calls += 1
            items = await self._posted_in(spec.id_list, start, end)
            if len(items) < ID_LIST_LIMIT:
                for item in items:
                    task = self._submitted(item)
                    found[task.provider_task_id] = task
                continue
            middle = (start + (end - start) / 2).replace(microsecond=0)
            if not start < middle < end:
                raise _provider_fault("more tasks were posted in one second than one call lists")
            periods += [(middle, end), (start, middle)]
        return list(found.values())

    async def _posted_in(self, path: str, start: datetime, end: datetime) -> list[object]:
        body: dict[str, object] = {
            "datetime_from": _utc(start),
            "datetime_to": _utc(end),
            "limit": ID_LIST_LIMIT,
            "offset": 0,
            "sort": "asc",
            "include_metadata": True,
        }
        answered = await self._client.call("POST", path, family="id_list", body=[body])
        task = await self._only_task(answered)
        items = task.result if task.result is not None else []
        # A list that does not hold what it says it counted is not taken for the whole.
        if task.result_count != len(items):
            raise _provider_fault("the list of posted tasks did not hold what it counted")
        return items

    def _submitted(self, item: object) -> SubmittedTask:
        provider_task_id = _field(item, "id")
        if not isinstance(provider_task_id, str) or not provider_task_id:
            # Not knowing a task is not knowing that it is absent.
            raise _provider_fault("a listed task could not be read")
        tag = _field(item, "metadata", "tag")
        return SubmittedTask(
            provider_task_id=provider_task_id,
            tagged=isinstance(tag, str) and bool(tag),
            echo=read_tag(tag, self._installation),
            posted_at=_at(_field(item, "datetime_posted")),
            cost_usd=_cost(_field(item, "cost")),
        )

    async def account_state(self) -> AccountState:
        answered = await self._client.call("GET", "/v3/appendix/user_data", family="user_data")
        result = (await self._only_task(answered)).result or [None]
        account = result[0]
        balance = _number(_field(account, "money", "balance"))
        if balance is None:
            raise _provider_fault("the account state had no balance")
        calls = _field(account, "rates", "limits", "minute", "total")
        return AccountState(
            balance_usd=balance,
            calls_per_minute=calls
            if isinstance(calls, int) and not isinstance(calls, bool)
            else None,
            spent_today_usd=_number(_field(account, "money", "statistics", "day", "total")),
        )
