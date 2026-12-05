"""What this worker does: its jobs and its ticks.

The one place that knows every part. Each part is built from the context and registered here, so
the process in `app.py` stays the same as parts are added.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from uuid import UUID

import httpx
import structlog
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.alerts.evaluate import evaluate_alerts
from idraft.collectors import gsc_store
from idraft.collectors.ai_overview_checks import AiOverviewWorkload
from idraft.collectors.ai_overview_checks import ingest as ingest_overviews
from idraft.collectors.ai_prompt import AiPromptWorkload
from idraft.collectors.ai_prompt_ingest import ingest as ingest_ai_answers
from idraft.collectors.costs import DAILY_DAYS, HOURLY_DAYS, roll_up_costs
from idraft.collectors.crawl_enrich import ENRICH_JOB, ENRICH_PASS_TIME, CrawlEnrichTask, enrich_run
from idraft.collectors.crawl_ingest import PASS_TIME, ingest_run
from idraft.collectors.crawl_runs import INGEST_JOB, CrawlIngestTask, crawl_tick
from idraft.collectors.dispatcher import SubmitBatch, dispatch
from idraft.collectors.fetching import FETCH_JOB, FetchTask, fetch_task, poll_ready
from idraft.collectors.footprint_runs import FootprintTickReport, footprint_tick
from idraft.collectors.ga4_plan import JOB as GA4_JOB
from idraft.collectors.ga4_plan import Ga4SyncTask
from idraft.collectors.ga4_plan import plan_syncs as plan_ga4_syncs
from idraft.collectors.ga4_sync import Ga4Context
from idraft.collectors.ga4_sync import sync_integration as sync_ga4_integration
from idraft.collectors.gsc_limits import GscLimiter
from idraft.collectors.gsc_plan import JOB as GSC_JOB
from idraft.collectors.gsc_plan import GscSyncTask, plan_syncs
from idraft.collectors.gsc_sync import SyncContext, sync_integration
from idraft.collectors.import_writer import write_next
from idraft.collectors.imports import expire_imports, parse_next
from idraft.collectors.keyword_metrics import (
    WORKLOAD as KEYWORD_METRICS,
)
from idraft.collectors.keyword_metrics import (
    KeywordMetricsWorkload,
    ingest,
    queue_new_keywords,
)
from idraft.collectors.ledger import database_time
from idraft.collectors.locations import LocationSyncReport, mark_bing_locations, sync_locations
from idraft.collectors.planner import plan_due, plan_manual_runs
from idraft.collectors.provider_accounts import AccountSource, check_balance, reconcile_costs
from idraft.collectors.reconciler import ensure_partitions, reconcile
from idraft.collectors.registry import Registry
from idraft.collectors.seo_rank import WORKLOAD as SEO_RANK
from idraft.collectors.seo_rank import SeoRankWorkload
from idraft.collectors.seo_rank import queue_new_keywords as queue_new_rank_keywords
from idraft.collectors.seo_rank_health import refresh_health
from idraft.collectors.seo_rank_ingest import ingest as ingest_ranks
from idraft.collectors.submission import submit_batch
from idraft.config.settings import Settings
from idraft.db.engine import workspace_transaction
from idraft.domain.search_engines import collected
from idraft.providers.contract import ProviderCallError
from idraft.providers.dataforseo.client import ALL_CALLS, FAMILY_LIMITS, DataForSeoClient
from idraft.providers.dataforseo.llm_mentions import LlmMentions
from idraft.providers.dataforseo.locations import (
    BING_LOCATIONS_PATH,
    LocationListError,
    fetch_locations,
)
from idraft.providers.dataforseo.on_page import OnPage, OnPageApi
from idraft.providers.dataforseo.provider import CODE as DATAFORSEO
from idraft.providers.dataforseo.provider import DataForSeo
from idraft.providers.email import build_email_sender
from idraft.providers.google.client import GoogleClient
from idraft.providers.pauses import RedisPauses
from idraft.vault.envelope import EnvelopeCipher
from idraft.worker.app import WorkerContext
from idraft.worker.limiter import RedisCallGate
from idraft.worker.queues import Queues
from idraft.worker.report_digest import send_due_reports
from idraft.worker.ticks import Tick

# docs/21-scheduler-workers.md sections 3 and 4: the planner every 60 seconds, the dispatcher
# every 15, each under a lock that expires just before its next run.
PLANNER_EVERY = timedelta(seconds=60)
PLANNER_LOCK = timedelta(seconds=55)
DISPATCHER_EVERY = timedelta(seconds=15)
DISPATCHER_LOCK = timedelta(seconds=14)
# docs/06 section 3.2: what providers have finished, every 60 seconds while any task is out.
POLL_EVERY = timedelta(seconds=60)
POLL_LOCK = timedelta(seconds=55)
SUBMIT_JOB = "submit_batch"
# Fetched keyword metrics read into snapshots (plan decision D7), every 30 seconds.
INGEST_EVERY = timedelta(seconds=30)
INGEST_LOCK = timedelta(seconds=28)
# Keyword imports (plan decision D11): previews of uploaded imports, every 5 seconds.
IMPORTS_EVERY = timedelta(seconds=5)
IMPORTS_LOCK = timedelta(seconds=4)
# docs/21-scheduler-workers.md section 10.
RECONCILE_EVERY = timedelta(minutes=5)
PARTITIONS_AT = "10 0 * * *"
# docs/21-scheduler-workers.md section 10: monthly, the 2nd at 03:00 UTC.
LOCATIONS_AT = "0 3 2 * *"
# Plan decision D14: today's and yesterday's costs every hour, and the last 35 days once a day
# so a day missed while the worker was down is counted.
COSTS_AT = "7 * * * *"
COSTS_REBUILT_AT = "37 1 * * *"
# docs/21-scheduler-workers.md section 10: the provider's balance every 15 minutes, and its
# spend for the day before against our cost events at 00:45 UTC.
BALANCE_CHECK_AT = "*/15 * * * *"
# Failed rank checks and stale keywords into the keyword state (docs/21 section 9).
RANK_HEALTH_EVERY = timedelta(minutes=10)
# The scheduled report emails go out at 06:00 UTC; a quarter of an hour is the longest one waits.
REPORT_DIGEST_EVERY = timedelta(minutes=15)
COST_RECONCILE_AT = "45 0 * * *"
# Search Console syncs due now, and passes left unfinished (docs/18 section 13).
GSC_PLAN_EVERY = timedelta(seconds=60)
GSC_PLAN_LOCK = timedelta(seconds=55)
# docs/18 section 4.6: a server error is tried up to six times with a 30 second base. Four tries
# with that base keep one call (at most 30 + 60 + 120 seconds of waiting) well inside a pass.
GSC_ATTEMPTS = 4
GSC_BACKOFF_SECONDS = 30.0
# GA4 syncs due now, and runs left unfinished or failed (docs/18 section 13). They share the
# Google client of the Search Console sync, so its retry settings apply.
GA4_PLAN_EVERY = timedelta(seconds=60)
GA4_PLAN_LOCK = timedelta(seconds=55)
# Crawls of sites for the internal link tracker (plan 02 Task 9): once a minute. 55 seconds is the
# most a lock can last under a 60 second interval (a tick's lock must expire before its next run).
# A tick of 50 posts and 50 summaries in a row can take longer when the provider is slow; a tick
# that outlives its lock may then run twice, which the crawl states guard (`crawl_tick`).
CRAWL_EVERY = timedelta(seconds=60)
CRAWL_LOCK = timedelta(seconds=55)
# Site footprint reads (WP-78): a minute, so a due slot or a queued read waits at most that long.
# The lock expires before the next run, as for the crawl tick.
FOOTPRINT_EVERY = timedelta(seconds=60)
FOOTPRINT_LOCK = timedelta(seconds=55)
_log = structlog.get_logger(__name__)


def dataforseo_client(
    settings: Settings, http: httpx.AsyncClient | None, redis: Redis
) -> DataForSeoClient | None:
    """The account's client, its calls paced by the shared limiter; None without credentials."""
    credentials = settings.dataforseo_credentials
    if credentials is None or http is None:
        return None
    login, password = credentials
    gate = RedisCallGate(redis, DATAFORSEO, all_calls=ALL_CALLS, families=FAMILY_LIMITS)
    return DataForSeoClient(http, gate, login=login, password=password)


def crawl_provider(context: WorkerContext) -> OnPage | None:
    """On-Page with the account's client; None without DataForSEO credentials, when crawls are
    queued and never posted."""
    client = dataforseo_client(context.settings, context.http, context.redis)
    return None if client is None else OnPage(client)


def ingest_handler(
    context: WorkerContext, on_page: OnPageApi
) -> Callable[[CrawlIngestTask], Awaitable[None]]:
    """The `crawl_ingest` job: one pass over one crawl. A worker reads one crawl at a time (the
    step that reads a crawl's graph holds it in memory whole), so the handlers of the process
    wait for each other; the pass's time starts when it begins to read, not when it queued."""
    one_at_a_time = asyncio.Semaphore(1)

    async def crawl_ingest(task: CrawlIngestTask) -> None:
        async with one_at_a_time:
            outcome = await ingest_run(
                context.sessions,
                on_page,
                context.raw_store,
                task,
                deadline=time.monotonic() + PASS_TIME.total_seconds(),
            )
        _log.info("crawl ingest pass", run_id=str(task.run_id), **asdict(outcome))

    return crawl_ingest


def enrich_handler(context: WorkerContext) -> Callable[[CrawlEnrichTask], Awaitable[None]]:
    """The `crawl_enrich` job: one pass over one crawl's extras. One at a time per worker
    process: the mention phase reads raw HTML and keeps one step's pages in memory."""
    one_at_a_time = asyncio.Semaphore(1)

    async def crawl_enrich(task: CrawlEnrichTask) -> None:
        async with one_at_a_time:
            outcome = await enrich_run(
                context.sessions,
                context.raw_store,
                task,
                deadline=time.monotonic() + ENRICH_PASS_TIME.total_seconds(),
            )
        _log.info("crawl enrich pass", run_id=str(task.run_id), **asdict(outcome))

    return crawl_enrich


def crawl_ticks(context: WorkerContext) -> list[Tick]:
    """The crawl tick and its `crawl_ingest` job, or nothing: unless `crawls_enabled` is set,
    no crawl is queued, posted or read, whatever else is configured. Without DataForSEO
    credentials the tick queues crawls and posts none, and there is no ingest job."""
    if not context.settings.crawls_enabled:
        _log.info("site crawls not registered", reason="CRAWLS_ENABLED is off")
        return []
    on_page = crawl_provider(context)
    if on_page is not None:
        context.queues.register("process", INGEST_JOB, ingest_handler(context, on_page))

    context.queues.register("process", ENRICH_JOB, enrich_handler(context))

    async def send_crawl_ingest(task: CrawlIngestTask) -> bool:
        if on_page is None:
            return False
        return await context.queues.enqueue(INGEST_JOB, task, dedupe_key=task.dedupe_key)

    async def send_crawl_enrich(task: CrawlEnrichTask) -> bool:
        return await context.queues.enqueue(ENRICH_JOB, task, dedupe_key=task.dedupe_key)

    async def crawls() -> None:
        now = await database_time(context.sessions)
        report = await crawl_tick(
            context.sessions, on_page, send_crawl_ingest, now=now, send_enrich=send_crawl_enrich
        )
        if not report.quiet:
            _log.info("crawl tick", **asdict(report))

    return [Tick(name="crawl", interval=CRAWL_EVERY, action=crawls, lock_ttl=CRAWL_LOCK)]


def footprint_ticks(context: WorkerContext) -> list[Tick]:
    """The site footprint tick, or nothing: unless `footprint_enabled` is set no read is queued,
    posted or paid for, whatever else is configured. Without DataForSEO credentials there is no
    way to check a market or send a read, so there is no tick either."""
    if not context.settings.footprint_enabled:
        _log.info("site footprint not registered", reason="FOOTPRINT_ENABLED is off")
        return []
    client = dataforseo_client(context.settings, context.http, context.redis)
    if client is None:
        _log.info("site footprint not registered", reason="no DataForSEO credentials")
        return []
    api = LlmMentions(client)

    async def footprint() -> None:
        now = await database_time(context.sessions)
        report = await footprint_tick(context.sessions, api, flag=True, now=now)
        if report != FootprintTickReport():
            _log.info("footprint tick", **asdict(report))

    return [
        Tick(name="footprint", interval=FOOTPRINT_EVERY, action=footprint, lock_ttl=FOOTPRINT_LOCK)
    ]


def production_registry(context: WorkerContext) -> Registry:
    """The workloads and providers of this worker. DataForSEO is registered when its
    credentials are set, and keyword metrics with it; without them the worker plans and
    spends nothing. Rank checks and AI answers are registered only where their answers can be
    kept and read (raw storage), so a worker never pays for an answer it could not ingest."""
    registry = Registry()
    client = dataforseo_client(context.settings, context.http, context.redis)
    if client is not None:
        registry.add_provider(DataForSeo(client, installation=context.settings.installation_id))
        registry.add_workload(KeywordMetricsWorkload())
        if context.raw_store is not None:
            registry.add_workload(SeoRankWorkload(bing_enabled=context.settings.bing_enabled))
            registry.add_workload(AiPromptWorkload())
            registry.add_workload(AiOverviewWorkload())
    return registry


async def sync_dataforseo_locations(
    sessions: async_sessionmaker[AsyncSession], client: DataForSeoClient | None
) -> LocationSyncReport | None:
    """DataForSEO's free Google location list into `core.locations`, then Bing's into the
    serp_bing mark. None without credentials: there is nothing to sync, and the list stays as it
    is."""
    if client is None:
        _log.info("location sync skipped", reason="no DataForSEO credentials")
        return None
    report = await sync_locations(sessions, await fetch_locations(client))
    _log.info("locations synced", **asdict(report))
    try:
        listed = await fetch_locations(client, BING_LOCATIONS_PATH)
    except (ProviderCallError, LocationListError) as error:
        # The Google list is written; Bing's mark is an addition that the next sync retries.
        _log.warning("bing location list not read", error=str(error)[:200])
        return report
    bing = await mark_bing_locations(sessions, listed)
    _log.info("bing locations marked", **asdict(bing))
    return report


class _QueueSender:
    """The dispatcher's way onto the `collect` queue."""

    def __init__(self, queues: Queues) -> None:
        self._queues = queues

    async def send(self, batch: SubmitBatch) -> bool:
        return await self._queues.enqueue(SUBMIT_JOB, batch, dedupe_key=batch.dedupe_key)


class _FetchSender:
    """The ready poll's and the sweeper's way onto the `collect` queue."""

    def __init__(self, queues: Queues) -> None:
        self._queues = queues

    async def send(self, order: FetchTask) -> bool:
        return await self._queues.enqueue(FETCH_JOB, order, dedupe_key=order.dedupe_key)


def fetch_handler(
    context: WorkerContext, parts: Registry
) -> Callable[[FetchTask], Awaitable[None]]:
    """The `fetch_task` job: one result fetched and kept."""

    async def fetch(order: FetchTask) -> None:
        if context.raw_store is None:
            # Settings refuse a provider without raw storage, so only a worker built by hand
            # gets here. Refused before the provider is asked: a result fetched and not kept
            # stops being listed as ready.
            raise RuntimeError("fetching needs raw storage, and none is configured")
        outcome = await fetch_task(context.sessions, parts, context.raw_store, order)
        _log.info("task fetched", task_id=order.task_id, outcome=outcome)

    return fetch


def account_source(parts: Registry) -> AccountSource | None:
    """The provider's account, where one is registered that can say what it holds."""
    try:
        provider = parts.provider(DATAFORSEO)
    except KeyError:
        return None
    return provider if isinstance(provider, DataForSeo) else None


async def run_balance_check(context: WorkerContext, parts: Registry) -> None:
    """The `balance_check` job: read the account and keep what it says."""
    source = account_source(parts)
    if source is None:
        return
    now = await database_time(context.sessions)
    report = await check_balance(
        context.sessions, context.redis, source, provider_code=DATAFORSEO, now=now
    )
    _log.info(
        "provider balance read",
        balance_usd=str(report.balance_usd),
        days_remaining=None if report.days_remaining is None else str(report.days_remaining),
        severity=report.severity,
    )


async def run_cost_reconcile(context: WorkerContext, parts: Registry) -> None:
    """The `cost_reconcile` job: yesterday's spend by the provider against our cost events."""
    if account_source(parts) is None:
        return
    now = await database_time(context.sessions)
    yesterday = now.astimezone(UTC).date() - timedelta(days=1)
    await reconcile_costs(context.sessions, context.redis, provider_code=DATAFORSEO, day=yesterday)


def gsc_context(context: WorkerContext) -> SyncContext | None:
    """What a Search Console pass needs; None where this worker has no Google OAuth client, no
    encryption key or no HTTP client, and so cannot read a stored token or call Google."""
    settings = context.settings
    if (
        context.http is None
        or settings.google_oauth_client_id is None
        or settings.google_oauth_client_secret is None
        or settings.secrets_encryption_key is None
    ):
        return None
    return SyncContext(
        sessions=context.sessions,
        google=GoogleClient(
            context.http,
            client_id=settings.google_oauth_client_id.get_secret_value(),
            client_secret=settings.google_oauth_client_secret.get_secret_value(),
            attempts=GSC_ATTEMPTS,
            backoff_seconds=GSC_BACKOFF_SECONDS,
        ),
        cipher=EnvelopeCipher({1: settings.secrets_key}),
        limiter=GscLimiter(),
        page_totals=True,
    )


async def _note_attempt(
    sessions: async_sessionmaker[AsyncSession], workspace_id: UUID, integration_id: UUID
) -> None:
    """Stamp the end of a pass. A failure here must not hide the pass's own outcome, or send the
    job again: the request then reads as stalled after 15 minutes and the person can ask again."""
    try:
        async with workspace_transaction(sessions, workspace_id) as db:
            await gsc_store.note_attempt(db, workspace_id, integration_id)
    except Exception:
        _log.warning("sync attempt not stamped", integration_id=str(integration_id), exc_info=True)


def _gsc_handler(gsc: SyncContext) -> Callable[[GscSyncTask], Awaitable[None]]:
    """The `gsc_sync` job: one pass over one property."""

    async def run(task: GscSyncTask) -> None:
        try:
            report = await sync_integration(gsc, task.workspace_id, task.integration_id)
            _log.info(
                "search console pass", integration_id=str(task.integration_id), **asdict(report)
            )
        finally:
            await _note_attempt(gsc.sessions, task.workspace_id, task.integration_id)

    return run


def ga4_context(gsc: SyncContext) -> Ga4Context:
    """What a GA4 run needs: the Google client, key and database of the Search Console sync, so
    the two are registered under the same conditions."""
    return Ga4Context(sessions=gsc.sessions, google=gsc.google, cipher=gsc.cipher)


def _ga4_handler(ga4: Ga4Context) -> Callable[[Ga4SyncTask], Awaitable[None]]:
    """The `ga4_sync` job: one run over one property."""

    async def run(task: Ga4SyncTask) -> None:
        try:
            report = await sync_ga4_integration(ga4, task.workspace_id, task.integration_id)
            _log.info("ga4 run", integration_id=str(task.integration_id), **asdict(report))
        finally:
            await _note_attempt(ga4.sessions, task.workspace_id, task.integration_id)

    return run


def assemble(context: WorkerContext, registry: Registry | None = None) -> Sequence[Tick]:
    """Register the jobs on `context.queues` and return the ticks."""
    parts = production_registry(context) if registry is None else registry
    pauses = RedisPauses(context.redis)
    sender = _QueueSender(context.queues)
    fetches = _FetchSender(context.queues)

    async def submit(batch: SubmitBatch) -> None:
        report = await submit_batch(context.sessions, parts, pauses, batch, store=context.raw_store)
        _log.info("batch submitted", provider=batch.provider, **asdict(report))

    context.queues.register("collect", SUBMIT_JOB, submit)
    context.queues.register("collect", FETCH_JOB, fetch_handler(context, parts))

    async def reconcile_ledger() -> None:
        now = await database_time(context.sessions)
        report = await reconcile(
            context.sessions,
            parts,
            now=now,
            fetches=fetches,
            resolve_unknown_submissions=context.settings.resolve_unknown_submissions,
        )
        if not report.quiet:
            _log.info("ledger reconciled", **asdict(report))

    async def partitions() -> None:
        made = await ensure_partitions(context.sessions)
        if made:
            _log.info("partitions made", partitions=made)

    async def locations() -> None:
        client = dataforseo_client(context.settings, context.http, context.redis)
        await sync_dataforseo_locations(context.sessions, client)

    context.queues.register_scheduled("reconcile", reconcile_ledger, every=RECONCILE_EVERY)
    context.queues.register_scheduled("ensure_partitions", partitions, cron=PARTITIONS_AT)
    context.queues.register_scheduled("location_sync", locations, cron=LOCATIONS_AT)

    async def cost_rollup() -> None:
        now = await database_time(context.sessions)
        written = await roll_up_costs(context.sessions, now=now, days=HOURLY_DAYS)
        _log.info("costs rolled up", rows=written, days=HOURLY_DAYS)

    async def cost_rebuild() -> None:
        now = await database_time(context.sessions)
        written = await roll_up_costs(context.sessions, now=now, days=DAILY_DAYS)
        _log.info("costs rolled up", rows=written, days=DAILY_DAYS)

    context.queues.register_scheduled("cost_rollup", cost_rollup, cron=COSTS_AT)
    context.queues.register_scheduled("cost_rebuild", cost_rebuild, cron=COSTS_REBUILT_AT)

    async def balance_check() -> None:
        await run_balance_check(context, parts)

    async def cost_reconcile() -> None:
        await run_cost_reconcile(context, parts)

    async def rank_health() -> None:
        """Failed checks and stale keywords into the state (docs/21 section 9)."""
        if SEO_RANK not in parts.workloads:
            return
        now = await database_time(context.sessions)
        report = await refresh_health(context.sessions, now=now)
        if not report.quiet:
            _log.info("rank health refreshed", **asdict(report))

    context.queues.register_scheduled("rank_health", rank_health, every=RANK_HEALTH_EVERY)

    async def report_digest() -> None:
        """The scheduled report emails that are due (client reports plan)."""
        if context.http is None:
            return
        settings = context.settings
        sender = build_email_sender(
            context.http,
            provider=settings.email_provider,
            api_key=None
            if settings.email_api_key is None
            else settings.email_api_key.get_secret_value(),
            sender=settings.email_from,
        )
        report = await send_due_reports(
            context.sessions,
            sender,
            origin=settings.app_origin,
            now=await database_time(context.sessions),
        )
        if report.claimed:
            _log.info("report emails sent", **asdict(report))

    context.queues.register_scheduled("report_digest", report_digest, every=REPORT_DIGEST_EVERY)
    context.queues.register_scheduled("balance_check", balance_check, cron=BALANCE_CHECK_AT)
    context.queues.register_scheduled("cost_reconcile", cost_reconcile, cron=COST_RECONCILE_AT)

    async def queue_new(now: datetime) -> None:
        if KEYWORD_METRICS not in parts.workloads:
            return
        queued = await queue_new_keywords(context.sessions, now=now)
        if queued:
            _log.info("new keywords queued", runs=queued)

    async def queue_new_ranks(now: datetime) -> None:
        if SEO_RANK not in parts.workloads:
            return
        queued = await queue_new_rank_keywords(
            context.sessions, now=now, engines=collected(context.settings.bing_enabled)
        )
        if queued:
            _log.info("new keywords queued for a first rank check", runs=queued)

    async def plan_manual(now: datetime) -> None:
        manual = await plan_manual_runs(context.sessions, parts, now=now)
        if not manual.quiet:
            _log.info("manual runs planned", **asdict(manual))

    async def plan_schedules(now: datetime) -> None:
        report = await plan_due(context.sessions, parts, now=now)
        if not report.quiet:
            _log.info("planner tick", **asdict(report))

    async def plan() -> None:
        """New keywords first, so their run is planned on this tick, then manual runs, then due
        schedules. A step that fails is logged and the others still run; the tick then fails
        with the first error."""
        now = await database_time(context.sessions)
        first: Exception | None = None
        for step in (queue_new, queue_new_ranks, plan_manual, plan_schedules):
            try:
                await step(now)
            except Exception as error:
                _log.exception("planner step failed", step=step.__name__)
                first = first or error
        if first is not None:
            raise first

    async def ingest_metrics() -> None:
        if context.raw_store is None:
            return
        report = await ingest(context.sessions, context.raw_store)
        if not report.quiet:
            _log.info("keyword metrics ingested", **asdict(report))

    async def ingest_rank_checks() -> None:
        if context.raw_store is None:
            return
        report = await ingest_ranks(context.sessions, context.raw_store)
        if not report.quiet:
            _log.info("rank checks ingested", **asdict(report))

    async def ingest_overview_checks() -> None:
        if context.raw_store is None:
            return
        report = await ingest_overviews(context.sessions, context.raw_store)
        if not report.quiet:
            _log.info("AI Overview checks ingested", **asdict(report))

    async def ingest_ai_prompt_answers() -> None:
        if context.raw_store is None:
            return
        report = await ingest_ai_answers(context.sessions, context.raw_store)
        if not report.quiet:
            _log.info("AI answers ingested", **asdict(report))

    async def keyword_imports() -> None:
        """Previews of uploaded imports, and the end of those nobody confirmed."""
        if context.raw_store is None:
            return
        now = await database_time(context.sessions)
        expired = await expire_imports(context.sessions, now=now)
        if expired:
            _log.info("keyword imports expired", imports=expired)
        parsed = await parse_next(context.sessions, context.raw_store)
        if not parsed.quiet:
            _log.info("keyword imports parsed", **asdict(parsed))

    async def keyword_import_writes() -> None:
        """Confirmed imports, written in batches. Apart from the reading tick, so a long write
        never holds up a preview; it needs no bucket."""
        written = await write_next(context.sessions)
        if not written.quiet:
            _log.info("keyword imports written", **asdict(written))

    async def raise_alerts() -> None:
        """Alerts for runs and rank checks since each project's cursor; stored facts only."""
        report = await evaluate_alerts(context.sessions)
        if not report.quiet:
            _log.info("alerts raised", **asdict(report))

    async def send() -> None:
        now = await database_time(context.sessions)
        report = await dispatch(context.sessions, parts, sender, pauses, now=now)
        if not report.quiet:
            _log.info("dispatcher tick", **asdict(report))

    async def poll() -> None:
        now = await database_time(context.sessions)
        report = await poll_ready(context.sessions, parts, fetches, now=now)
        if not report.quiet:
            _log.info("ready poll", **asdict(report))

    gsc = gsc_context(context)
    google_ticks: list[Tick] = []
    if gsc is None:
        _log.info("google syncs not registered", reason="no Google OAuth client or key")
    else:
        context.queues.register("collect", GSC_JOB, _gsc_handler(gsc))

        async def plan_gsc() -> None:
            async def send(task: GscSyncTask) -> bool:
                return await context.queues.enqueue(GSC_JOB, task, dedupe_key=task.dedupe_key)

            now = await database_time(context.sessions)
            report = await plan_syncs(context.sessions, send, now=now)
            if not report.quiet:
                _log.info("search console sync planned", **asdict(report))

        google_ticks.append(
            Tick(name="gsc_plan", interval=GSC_PLAN_EVERY, action=plan_gsc, lock_ttl=GSC_PLAN_LOCK)
        )

        context.queues.register("collect", GA4_JOB, _ga4_handler(ga4_context(gsc)))

        async def plan_ga4() -> None:
            async def send(task: Ga4SyncTask) -> bool:
                return await context.queues.enqueue(GA4_JOB, task, dedupe_key=task.dedupe_key)

            now = await database_time(context.sessions)
            report = await plan_ga4_syncs(context.sessions, send, now=now)
            if not report.quiet:
                _log.info("ga4 sync planned", **asdict(report))

        google_ticks.append(
            Tick(name="ga4_plan", interval=GA4_PLAN_EVERY, action=plan_ga4, lock_ttl=GA4_PLAN_LOCK)
        )

    return (
        *google_ticks,
        *crawl_ticks(context),
        *footprint_ticks(context),
        Tick(name="planner", interval=PLANNER_EVERY, action=plan, lock_ttl=PLANNER_LOCK),
        Tick(name="dispatcher", interval=DISPATCHER_EVERY, action=send, lock_ttl=DISPATCHER_LOCK),
        Tick(name="ready_poll", interval=POLL_EVERY, action=poll, lock_ttl=POLL_LOCK),
        Tick(
            name="keyword_metrics_ingest",
            interval=INGEST_EVERY,
            action=ingest_metrics,
            lock_ttl=INGEST_LOCK,
        ),
        Tick(
            name="rank_ingest",
            interval=INGEST_EVERY,
            action=ingest_rank_checks,
            lock_ttl=INGEST_LOCK,
        ),
        Tick(
            name="ai_overview_ingest",
            interval=INGEST_EVERY,
            action=ingest_overview_checks,
            lock_ttl=INGEST_LOCK,
        ),
        Tick(
            name="ai_prompt_ingest",
            interval=INGEST_EVERY,
            action=ingest_ai_prompt_answers,
            lock_ttl=INGEST_LOCK,
        ),
        Tick(
            name="evaluate_alerts",
            interval=INGEST_EVERY,
            action=raise_alerts,
            lock_ttl=INGEST_LOCK,
        ),
        Tick(
            name="keyword_imports",
            interval=IMPORTS_EVERY,
            action=keyword_imports,
            lock_ttl=IMPORTS_LOCK,
        ),
        Tick(
            name="keyword_import_writes",
            interval=IMPORTS_EVERY,
            action=keyword_import_writes,
            lock_ttl=IMPORTS_LOCK,
        ),
    )
