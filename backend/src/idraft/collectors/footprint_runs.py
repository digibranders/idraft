"""Site footprint reads in the worker (WP-78): what one read costs at most, and the gates that
stand in front of every paid call.

A read of one brand of one project is a handful of LLM Mentions calls (docs/spikes/
2026-12-03-llm-mentions-contract.md). Nothing is spent unless five gates are open, judged in a
fixed order so the first closed one is the reason given: the global flag, the project setting,
the brand, the market, and the budget. While any is closed no paid call is made.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from enum import StrEnum
from functools import partial
from typing import Any, Final, Literal, Protocol
from uuid import UUID

import structlog
from sqlalchemy import Row, and_, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as upsert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors import budget
from idraft.collectors.footprint_ingest import PlatformRead, store_read
from idraft.collectors.footprint_schedule import due
from idraft.db.tables import (
    domains,
    entity_domains,
    footprint_brands,
    footprint_reads,
    project_entities,
    projects,
    provider_cost_events,
    workspaces,
)
from idraft.domain.retries import ProviderErrorKind
from idraft.domain.workloads import CostWorkload, cost_channel
from idraft.providers.contract import ProviderCallError
from idraft.providers.dataforseo.llm_mentions import (
    REQUEST_PRICE,
    ROW_PRICE,
    CompareResult,
    HistoryResult,
    LlmMentionsApi,
    Market,
    Platform,
    SearchResult,
    TargetTotals,
)

_log = structlog.get_logger(__name__)
K = ProviderErrorKind

# The platforms a read covers: Google AI Overview in the project's market, ChatGPT in the one
# market the source has it for (D-2).
PLATFORM_COUNT: Final = 2
# Paid calls per platform: search_mentions, target_metrics, historical, multi_target_metrics.
CALLS_PER_PLATFORM: Final = 4
# `target_metrics` returns at most 7 groups of `internal_list_limit` (10) entries.
TARGET_METRICS_ROWS_MAX: Final = 70
# Monthly points the history call may return: the data starts 2025-08 and a read asks for the
# months since; three years is the cap the estimate allows for.
HISTORY_ROWS_MAX: Final = 36
COMPARE_ROWS_MAX: Final = 10
CHATGPT_LOCATION: Final = 2840
CHATGPT_LANGUAGE: Final = "en"


@dataclass(frozen=True, slots=True)
class FootprintSettings:
    """The caps one read is bounded by (D-4, D-5). The estimate and the calls both read them."""

    rows_per_platform: int = 300


@dataclass(frozen=True, slots=True)
class ProjectFootprint:
    """The project's `site_footprint` setting with its defaults."""

    enabled: bool


def footprint_settings(stored: Mapping[str, Any] | None) -> ProjectFootprint:
    part = (stored or {}).get("site_footprint") or {}
    return ProjectFootprint(enabled=part.get("enabled") is True)


def estimate(settings: FootprintSettings) -> Decimal:
    """The most one read can cost: every call at its request price and every row its caps allow
    at the row price, for both platforms (D-4). Never a typical size: a budget that assumed a
    small site would let a large one overspend."""
    rows = (
        settings.rows_per_platform + TARGET_METRICS_ROWS_MAX + HISTORY_ROWS_MAX + COMPARE_ROWS_MAX
    )
    per_platform = CALLS_PER_PLATFORM * REQUEST_PRICE + rows * ROW_PRICE
    return PLATFORM_COUNT * per_platform


class GateReason(StrEnum):
    """Why a read may not go ahead, in the order the gates are judged."""

    FLAG_OFF = "flag_off"
    PROJECT_OFF = "project_off"
    NO_DOMAIN = "no_domain"
    BRAND_NOT_ALLOWED = "brand_not_allowed"
    NO_MARKET = "no_market"
    MARKET_UNAVAILABLE = "market_unavailable"
    BUDGET = "budget"


@dataclass(frozen=True, slots=True)
class GateVerdict:
    reason: GateReason | None
    # The budget that stopped the read, when the reason is `budget`.
    budget_id: UUID | None = None

    @property
    def open(self) -> bool:
        return self.reason is None


_OPEN: Final = GateVerdict(None)


@dataclass(frozen=True, slots=True)
class ProjectFacts:
    enabled: bool
    own_domain: str | None
    location_code: int | None
    language_code: str | None


async def project_facts(
    db: AsyncSession, workspace_id: UUID, project_id: UUID
) -> ProjectFacts | None:
    row = (
        await db.execute(
            select(
                projects.c.settings,
                domains.c.host,
                projects.c.default_location_id,
                projects.c.default_language_code,
            )
            .select_from(projects.outerjoin(domains, domains.c.id == projects.c.primary_domain_id))
            .where(
                projects.c.workspace_id == workspace_id,
                projects.c.id == project_id,
                projects.c.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        return None
    return ProjectFacts(
        enabled=footprint_settings(row.settings).enabled,
        own_domain=None if row.host is None else row.host.removeprefix("www."),
        location_code=row.default_location_id,
        language_code=row.default_language_code,
    )


@dataclass(frozen=True, slots=True)
class BrandSets:
    """The brands of a project by kind: the own site, the tracked competitors, the live added."""

    own: str | None
    competitors: frozenset[str]
    added: frozenset[str]

    def all(self) -> frozenset[str]:
        return self.competitors | self.added | ({self.own} if self.own else frozenset())


async def brand_sets(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, own_domain: str | None
) -> BrandSets:
    tracked = (
        select(domains.c.host)
        .select_from(
            project_entities.join(
                entity_domains,
                and_(
                    entity_domains.c.entity_id == project_entities.c.entity_id,
                    entity_domains.c.workspace_id == project_entities.c.workspace_id,
                ),
            ).join(domains, domains.c.id == entity_domains.c.domain_id)
        )
        .where(
            project_entities.c.workspace_id == workspace_id,
            project_entities.c.project_id == project_id,
            project_entities.c.role == "competitor",
            project_entities.c.removed_at.is_(None),
        )
    )
    live = select(footprint_brands.c.domain).where(
        footprint_brands.c.workspace_id == workspace_id,
        footprint_brands.c.project_id == project_id,
        footprint_brands.c.removed_at.is_(None),
    )
    competitors: list[str] = list((await db.execute(tracked)).scalars())
    added: list[str] = list((await db.execute(live)).scalars())
    return BrandSets(
        own=own_domain,
        competitors=frozenset(host.removeprefix("www.") for host in competitors),
        added=frozenset(added),
    )


async def brands_of(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, own_domain: str | None
) -> frozenset[str]:
    """The domains a read may be made for: the own site, the competitors the project tracks and
    the live brands added on the page."""
    return (await brand_sets(db, workspace_id, project_id, own_domain)).all()


async def gates(
    db: AsyncSession,
    api: LlmMentionsApi,
    *,
    workspace_id: UUID,
    project_id: UUID,
    brand: str,
    flag: bool,
    now: datetime,
    settings: FootprintSettings = FootprintSettings(),  # noqa: B008
) -> GateVerdict:
    """The first closed gate for a read of `brand`, or an open verdict. Each gate is judged only
    when the ones before it are open, so a closed gate before the market makes no call at all;
    the market gate makes the one free call (`locations_and_languages`), never a paid one."""
    if not flag:
        return GateVerdict(GateReason.FLAG_OFF)
    project = await project_facts(db, workspace_id, project_id)
    if project is None or not project.enabled:
        return GateVerdict(GateReason.PROJECT_OFF)
    if project.own_domain is None:
        return GateVerdict(GateReason.NO_DOMAIN)
    if brand not in await brands_of(db, workspace_id, project_id, project.own_domain):
        return GateVerdict(GateReason.BRAND_NOT_ALLOWED)
    if project.location_code is None or project.language_code is None:
        return GateVerdict(GateReason.NO_MARKET)
    markets = await api.locations_and_languages()
    if not any(
        m.location_code == project.location_code
        and m.language_code == project.language_code
        and "google" in m.platforms
        for m in markets
    ):
        return GateVerdict(GateReason.MARKET_UNAVAILABLE)
    verdict = await budget.check(
        db,
        workspace_id=workspace_id,
        project_id=project_id,
        workload=CostWorkload.LLM_MENTIONS,
        now=now,
        estimate=estimate(settings),
    )
    if not verdict.allowed:
        return GateVerdict(GateReason.BUDGET, verdict.blocked_by)
    return _OPEN


Trigger = Literal["monthly", "manual"]
# A read begun and not finished this long ago was cut short; it may have been charged.
POST_GRACE: Final = timedelta(minutes=10)
# The dataset starts in August 2025.
HISTORY_FROM: Final = date(2025, 8, 1)
_NOT_SENT: Final = frozenset({K.NOT_SENT, K.RATE_LIMITED})
_ENDPOINT: Final = "llm_mentions/"


class GateClosedError(Exception):
    def __init__(self, reason: GateReason) -> None:
        super().__init__(reason.value)
        self.reason = reason


@dataclass(frozen=True, slots=True)
class QueuedRead:
    id: UUID
    # False: a read of this brand was already under way and nothing was queued or billed.
    created: bool


async def queue_run(
    db: AsyncSession,
    api: LlmMentionsApi,
    *,
    workspace_id: UUID,
    project_id: UUID,
    brand: str,
    trigger: Trigger,
    requested_by: UUID | None,
    flag: bool,
    now: datetime,
    settings: FootprintSettings = FootprintSettings(),  # noqa: B008
) -> QueuedRead:
    """Queue a read of `brand`, or return the one already under way. Raises `GateClosedError`
    with the first closed gate; the partial unique index is the in-flight guard, so two clicks
    queue one read and bill once."""
    verdict = await gates(
        db,
        api,
        workspace_id=workspace_id,
        project_id=project_id,
        brand=brand,
        flag=flag,
        now=now,
        settings=settings,
    )
    if verdict.reason is not None:
        raise GateClosedError(verdict.reason)
    project = await project_facts(db, workspace_id, project_id)
    if project is None or project.location_code is None or project.language_code is None:
        raise GateClosedError(GateReason.NO_MARKET)
    queued: UUID | None = (
        await db.execute(
            upsert(footprint_reads)
            .values(
                workspace_id=workspace_id,
                project_id=project_id,
                trigger=trigger,
                site_domain=brand,
                location_code=project.location_code,
                language_code=project.language_code,
                requested_by=requested_by,
                estimate_usd=estimate(settings),
            )
            .on_conflict_do_nothing(
                index_elements=[footprint_reads.c.project_id, footprint_reads.c.site_domain],
                index_where=footprint_reads.c.state.in_(("queued", "posted")),
            )
            .returning(footprint_reads.c.id)
        )
    ).scalar_one_or_none()
    if queued is not None:
        return QueuedRead(queued, True)
    active: UUID = (
        await db.execute(
            select(footprint_reads.c.id).where(
                footprint_reads.c.project_id == project_id,
                footprint_reads.c.workspace_id == workspace_id,
                footprint_reads.c.site_domain == brand,
                footprint_reads.c.state.in_(("queued", "posted")),
            )
        )
    ).scalar_one()
    return QueuedRead(active, False)


@dataclass(frozen=True, slots=True)
class FootprintTickReport:
    queued: int = 0
    posted: int = 0
    failed: int = 0
    waiting: int = 0
    inflight: int = 0
    retired: int = 0


PostOutcome = Literal["none", "posted", "failed", "waiting", "inflight"]


class _RequeueError(Exception):
    """Nothing was charged and the provider could not take the call now: try next tick."""


class _StopError(Exception):
    def __init__(self, kind: str) -> None:
        super().__init__(kind)
        self.kind = kind


class _Spend:
    """What a read has cost so far."""

    def __init__(self) -> None:
        self.paid = Decimal(0)
        self.calls = 0


async def _fail(
    sessions: async_sessionmaker[AsyncSession],
    run: Row[Any],
    kind: str,
    *,
    now: datetime,
    cost: Decimal | None = None,
) -> None:
    async with sessions() as db, db.begin():
        await db.execute(
            update(footprint_reads)
            .where(
                footprint_reads.c.workspace_id == run.workspace_id,
                footprint_reads.c.id == run.id,
                footprint_reads.c.state.in_(("queued", "posted")),
            )
            .values(state="failed", failure_kind=kind, finished_at=now, cost_usd=cost)
        )


async def _cost_event(
    sessions: async_sessionmaker[AsyncSession],
    run: Row[Any],
    spend: _Spend,
    *,
    name: str,
    rows: int,
    reported: Decimal | None,
    now: datetime,
) -> None:
    """Record what a call cost: the provider's figure, else its price list (request plus rows)."""
    cost = reported if reported is not None else REQUEST_PRICE + ROW_PRICE * rows
    async with sessions() as db, db.begin():
        await db.execute(
            insert(provider_cost_events).values(
                occurred_at=now,
                workspace_id=run.workspace_id,
                project_id=run.project_id,
                provider_code="dataforseo",
                endpoint=_ENDPOINT + name,
                workload=CostWorkload.LLM_MENTIONS.value,
                channel=cost_channel(CostWorkload.LLM_MENTIONS).value,
                run_id=run.id,
                subject_type="site",
                subject_id=run.site_domain,
                units=rows,
                price_unit="row",
                cost_usd=cost,
                cost_source="provider_reported" if reported is not None else "price_book_estimate",
                billing_period=now.date().replace(day=1),
            )
        )
    spend.paid += cost
    spend.calls += 1


async def _held_domains(
    sessions: async_sessionmaker[AsyncSession], run: Row[Any]
) -> tuple[str, ...]:
    """The sites one comparison call counts: the brand first, then the other brands of the
    project (own site, tracked competitors, added brands), at most 10."""
    async with sessions() as db, db.begin():
        project = await project_facts(db, run.workspace_id, run.project_id)
        everyone = await brands_of(
            db, run.workspace_id, run.project_id, None if project is None else project.own_domain
        )
    others = sorted(everyone - {run.site_domain})
    return (run.site_domain, *others)[:COMPARE_ROWS_MAX]


class _Costed(Protocol):
    @property
    def cost(self) -> Decimal | None: ...


async def _paid[T: _Costed](
    sessions: async_sessionmaker[AsyncSession],
    run: Row[Any],
    spend: _Spend,
    name: str,
    make: Callable[[], Awaitable[T]],
    rows_of: Callable[[T], int],
    now: datetime,
) -> T:
    """One paid call: its cost event is written before the answer is used for anything."""
    try:
        result = await make()
    except ProviderCallError as failure:
        kind = failure.error.kind
        # The provider's own status and message (a status line, never the payload or a secret).
        _log.warning(
            "footprint call failed",
            read_id=str(run.id),
            endpoint=name,
            kind=kind.value,
            provider_status=failure.error.provider_status,
            provider_message=failure.error.message,
        )
        if kind in _NOT_SENT:
            if spend.calls == 0:
                raise _RequeueError from failure
            raise _StopError("rate_limited") from failure
        if kind is K.TIMEOUT:
            # It may have reached the provider and been charged: never sent again.
            raise _StopError("may_have_been_charged") from failure
        if kind is K.SCHEMA_MISMATCH:
            # Answered and charged, but unreadable: the request price at least is spent.
            await _cost_event(sessions, run, spend, name=name, rows=0, reported=None, now=now)
        raise _StopError(kind.value) from failure
    await _cost_event(
        sessions, run, spend, name=name, rows=rows_of(result), reported=result.cost, now=now
    )
    return result


def _search_rows(result: SearchResult) -> int:
    return len(result.answers) + result.skipped


def _no_rows(_result: TargetTotals) -> int:
    # The totals are nested groups with no rows of their own.
    return 0


def _history_rows(result: HistoryResult) -> int:
    return len(result.points) + result.skipped


def _compare_rows(result: CompareResult) -> int:
    return len(result.counts) + result.skipped


def _market_of(markets: tuple[Market, ...], location: int, language: str) -> int | None:
    for market in markets:
        if market.location_code == location and market.language_code == language:
            return market.responses
    return None


async def _send(
    sessions: async_sessionmaker[AsyncSession],
    api: LlmMentionsApi,
    run: Row[Any],
    now: datetime,
    settings: FootprintSettings,
    spend: _Spend,
) -> list[PlatformRead]:
    try:
        markets = await api.locations_and_languages()
    except ProviderCallError as failure:
        # A free read: nothing was charged, whatever went wrong.
        raise _RequeueError from failure
    competitors = await _held_domains(sessions, run)
    reads: list[PlatformRead] = []
    wanted: tuple[tuple[Platform, int, str], ...] = (
        ("google", run.location_code, run.language_code),
        ("chat_gpt", CHATGPT_LOCATION, CHATGPT_LANGUAGE),
    )
    for platform, location, language in wanted:
        search = await _paid(
            sessions,
            run,
            spend,
            "search_mentions",
            partial(
                api.search_mentions,
                run.site_domain,
                platform=platform,
                location_code=location,
                language_code=language,
                limit=settings.rows_per_platform,
            ),
            _search_rows,
            now,
        )
        totals = await _paid(
            sessions,
            run,
            spend,
            "target_metrics",
            partial(
                api.target_metrics,
                run.site_domain,
                platform=platform,
                location_code=location,
                language_code=language,
            ),
            _no_rows,
            now,
        )
        history = await _paid(
            sessions,
            run,
            spend,
            "historical",
            partial(
                api.historical,
                run.site_domain,
                platform=platform,
                location_code=location,
                language_code=language,
                date_from=HISTORY_FROM,
                date_to=now.date(),
            ),
            _history_rows,
            now,
        )
        if len(competitors) >= 2:
            compare = await _paid(
                sessions,
                run,
                spend,
                "multi_target_metrics",
                partial(
                    api.multi_target_metrics,
                    competitors,
                    platform=platform,
                    location_code=location,
                    language_code=language,
                ),
                _compare_rows,
                now,
            )
        else:
            compare = CompareResult(counts=(), skipped=0, cost=None)
        reads.append(
            PlatformRead(
                platform=platform,
                location_code=location,
                language_code=language,
                responses_in_market=_market_of(markets, location, language),
                search=search,
                totals=totals,
                history=history,
                compare=compare,
            )
        )
    return reads


async def _post_one(
    sessions: async_sessionmaker[AsyncSession],
    api: LlmMentionsApi,
    *,
    flag: bool,
    now: datetime,
    settings: FootprintSettings,
    seen: set[UUID],
) -> PostOutcome:
    """Take the oldest queued read not in `seen` and run it. `submitted_at` and the state
    `posted` are written before anything is sent, so a read cut short is never sent again."""
    async with sessions() as db, db.begin():
        run = (
            await db.execute(
                select(footprint_reads)
                .where(
                    footprint_reads.c.state == "queued",
                    footprint_reads.c.id.not_in(list(seen)),
                )
                .order_by(footprint_reads.c.created_at, footprint_reads.c.id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
        ).one_or_none()
        if run is None:
            return "none"
        seen.add(run.id)
        verdict = await gates(
            db,
            api,
            workspace_id=run.workspace_id,
            project_id=run.project_id,
            brand=run.site_domain,
            flag=flag,
            now=now,
            settings=settings,
        )
        if verdict.reason is not None:
            await db.execute(
                update(footprint_reads)
                .where(
                    footprint_reads.c.workspace_id == run.workspace_id,
                    footprint_reads.c.id == run.id,
                )
                .values(
                    state="failed",
                    failure_kind=f"gate_{verdict.reason.value}",
                    finished_at=now,
                )
            )
            return "failed"
        await db.execute(
            update(footprint_reads)
            .where(
                footprint_reads.c.workspace_id == run.workspace_id, footprint_reads.c.id == run.id
            )
            # The database's clock, as `_retire` reads it.
            .values(state="posted", submitted_at=func.now())
        )
    spend = _Spend()
    try:
        reads = await _send(sessions, api, run, now, settings, spend)
    except _RequeueError:
        async with sessions() as db, db.begin():
            await db.execute(
                update(footprint_reads)
                .where(
                    footprint_reads.c.workspace_id == run.workspace_id,
                    footprint_reads.c.id == run.id,
                    footprint_reads.c.state == "posted",
                )
                .values(state="queued", submitted_at=None)
            )
        return "waiting"
    except _StopError as stop:
        await _fail(sessions, run, stop.kind, now=now, cost=spend.paid if spend.calls else None)
        return "failed"
    try:
        async with sessions() as db, db.begin():
            await store_read(
                db,
                read_id=run.id,
                workspace_id=run.workspace_id,
                reads=reads,
                cost_usd=spend.paid,
                now=now,
            )
    except Exception:
        # The cost events are written; the read is kept as failed with what it cost.
        _log.exception("footprint ingest failed", read_id=str(run.id))
        await _fail(sessions, run, "ingest_failed", now=now, cost=spend.paid)
        return "failed"
    return "posted"


async def _retire(sessions: async_sessionmaker[AsyncSession], now: datetime) -> int:
    """End reads that were begun and never finished: they may have been charged."""
    async with sessions() as db, db.begin():
        ended = (
            await db.execute(
                update(footprint_reads)
                .where(
                    footprint_reads.c.state == "posted",
                    footprint_reads.c.submitted_at < now - POST_GRACE,
                )
                .values(state="failed", failure_kind="may_have_been_charged", finished_at=now)
                .returning(footprint_reads.c.id)
            )
        ).all()
    return len(ended)


async def post_pending(
    sessions: async_sessionmaker[AsyncSession],
    api: LlmMentionsApi,
    *,
    flag: bool,
    now: datetime,
    settings: FootprintSettings = FootprintSettings(),  # noqa: B008
) -> FootprintTickReport:
    """One tick: end cut-short reads, then run the queued ones one by one."""
    counts = {"posted": 0, "failed": 0, "waiting": 0, "inflight": 0}
    retired = await _retire(sessions, now)
    seen: set[UUID] = set()
    while True:
        outcome = await _post_one(sessions, api, flag=flag, now=now, settings=settings, seen=seen)
        if outcome == "none":
            break
        counts[outcome] += 1
    return FootprintTickReport(retired=retired, **counts)


async def _queue_monthly(
    sessions: async_sessionmaker[AsyncSession],
    api: LlmMentionsApi,
    *,
    flag: bool,
    now: datetime,
    settings: FootprintSettings,
) -> int:
    """Queue the monthly read of every brand that is due: the own site and each live added brand
    of a project that has the feature on. A tracked competitor is never read on a schedule."""
    async with sessions() as db, db.begin():
        rows = (
            await db.execute(
                select(
                    projects.c.id,
                    projects.c.workspace_id,
                    projects.c.timezone,
                    domains.c.host,
                )
                .join(workspaces, workspaces.c.id == projects.c.workspace_id)
                .join(domains, domains.c.id == projects.c.primary_domain_id)
                .where(
                    projects.c.status == "active",
                    projects.c.deleted_at.is_(None),
                    workspaces.c.status == "active",
                    projects.c.settings["site_footprint"]["enabled"].as_boolean().is_(True),
                )
            )
        ).all()
    queued = 0
    for row in rows:
        own = row.host.removeprefix("www.")
        async with sessions() as db, db.begin():
            added: set[str] = set(
                (
                    await db.execute(
                        select(footprint_brands.c.domain).where(
                            footprint_brands.c.project_id == row.id,
                            footprint_brands.c.removed_at.is_(None),
                        )
                    )
                ).scalars()
            )
            wanted = [own, *sorted(added - {own})]
            history = await db.execute(
                select(footprint_reads.c.site_domain, func.max(footprint_reads.c.created_at))
                .where(
                    footprint_reads.c.project_id == row.id,
                    footprint_reads.c.trigger == "monthly",
                )
                .group_by(footprint_reads.c.site_domain)
            )
            last: dict[str, datetime] = dict(history.all())
        for brand in wanted:
            if not due(
                project_id=row.id,
                timezone=row.timezone,
                last_monthly_at=last.get(brand),
                now=now,
            ):
                continue
            try:
                async with sessions() as db, db.begin():
                    made = await queue_run(
                        db,
                        api,
                        workspace_id=row.workspace_id,
                        project_id=row.id,
                        brand=brand,
                        trigger="monthly",
                        requested_by=None,
                        flag=flag,
                        now=now,
                        settings=settings,
                    )
            except GateClosedError as closed:
                _log.info(
                    "footprint read not queued", project_id=str(row.id), reason=closed.reason.value
                )
                continue
            queued += int(made.created)
    return queued


async def footprint_tick(
    sessions: async_sessionmaker[AsyncSession],
    api: LlmMentionsApi,
    *,
    flag: bool,
    now: datetime,
    settings: FootprintSettings = FootprintSettings(),  # noqa: B008
) -> FootprintTickReport:
    """Queue the reads that are due this minute, then post what is queued. With the flag off
    nothing is queued, and a read that was queued before is stopped at its gate."""
    queued = 0
    if flag:
        queued = await _queue_monthly(sessions, api, flag=flag, now=now, settings=settings)
    report = await post_pending(sessions, api, flag=flag, now=now, settings=settings)
    return replace(report, queued=queued)
