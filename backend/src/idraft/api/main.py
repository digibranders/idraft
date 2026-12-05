"""Application factory. Run with `uvicorn idraft.api.main:create_app --factory`."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, AsyncExitStack, asynccontextmanager
from functools import partial

import httpx
from fastapi import FastAPI
from redis.asyncio import Redis
from starlette.middleware.gzip import GZipMiddleware

from idraft import __version__
from idraft.api.access_log import AccessLogMiddleware
from idraft.api.ai.annotation_routes import router as ai_annotations_router
from idraft.api.ai.candidate_routes import router as ai_candidates_router
from idraft.api.ai.citation_board import CitationBoardService
from idraft.api.ai.citation_board_routes import router as ai_citation_board_router
from idraft.api.ai.competitor_routes import router as ai_competitors_router
from idraft.api.ai.derivation_routes import router as ai_derivations_router
from idraft.api.ai.engine_routes import router as engine_routes_router
from idraft.api.ai.engine_service import EngineService
from idraft.api.ai.fanout_detail_routes import router as ai_fanout_detail_router
from idraft.api.ai.fanout_overview_routes import router as ai_fanout_overview_router
from idraft.api.ai.fanout_prompt_routes import router as ai_fanout_prompts_router
from idraft.api.ai.limits_routes import router as ai_limits_router
from idraft.api.ai.link_routes import router as ai_links_router
from idraft.api.ai.metrics_routes import router as ai_metrics_router
from idraft.api.ai.observation_routes import router as ai_observations_router
from idraft.api.ai.observations import ObservationService
from idraft.api.ai.panel_routes import router as ai_panels_router
from idraft.api.ai.prompt_note_file_routes import router as prompt_note_file_routes_router
from idraft.api.ai.prompt_note_files import PromptNoteFileService
from idraft.api.ai.prompt_note_routes import router as prompt_note_routes_router
from idraft.api.ai.prompt_notes import PromptNoteService
from idraft.api.ai.prompt_routes import router as prompt_routes_router
from idraft.api.ai.prompt_service import PromptService
from idraft.api.ai.retrieval_routes import router as ai_retrieval_router
from idraft.api.ai.screenshot_routes import router as ai_screenshots_router
from idraft.api.ai.screenshots import ScreenshotService
from idraft.api.ai.site_footprint import SiteFootprintService
from idraft.api.ai.site_footprint_routes import router as ai_site_footprint_router
from idraft.api.ai.source_intel_routes import router as ai_source_intel_router
from idraft.api.ai.source_routes import router as ai_sources_router
from idraft.api.ai.sources import SourceService
from idraft.api.ai.stats_routes import router as ai_stats_router
from idraft.api.ai.summary import SummaryService
from idraft.api.ai.summary_routes import router as ai_summary_router
from idraft.api.ai.version_routes import router as ai_versions_router
from idraft.api.alerts.routes import router as alerts_router
from idraft.api.auth.passwords import BreachedPasswords
from idraft.api.auth.routes import router as auth_router
from idraft.api.auth.service import AuthService
from idraft.api.auth.sessions import SessionStore
from idraft.api.auth.throttle import LoginThrottle
from idraft.api.auth.tokens import derive_key
from idraft.api.auth.totp import TotpCipher
from idraft.api.body_limit import UPLOADS, BodyLimitMiddleware
from idraft.api.cannibalization.routes import router as cannibalization_router
from idraft.api.cannibalization.service import CannibalizationService
from idraft.api.csrf import OriginCheckMiddleware
from idraft.api.document import router as document_router
from idraft.api.entities.candidate_routes import router as entity_candidates_router
from idraft.api.entities.project_routes import router as project_entities_router
from idraft.api.entities.project_service import ProjectEntityService
from idraft.api.entities.routes import router as entities_router
from idraft.api.entities.service import EntityService
from idraft.api.exports.routes import router as exports_router
from idraft.api.favicons.fetch import SafeFetcher
from idraft.api.favicons.routes import router as favicons_router
from idraft.api.favicons.service import FaviconService
from idraft.api.fp.page_routes import router as fp_page_router
from idraft.api.fp.routes import router as fp_router
from idraft.api.health import router as health_router
from idraft.api.imports.routes import router as imports_router
from idraft.api.imports.service import ImportService
from idraft.api.integrations.routes import connection_router as connections_router
from idraft.api.integrations.routes import oauth_router
from idraft.api.integrations.routes import project_router as integrations_router
from idraft.api.integrations.service import GoogleOAuthConfig, IntegrationService
from idraft.api.integrations.state import OAuthStateStore
from idraft.api.internal_links.change_routes import router as change_routes_router
from idraft.api.internal_links.changes import ChangeService
from idraft.api.internal_links.crawl_routes import router as crawl_routes_router
from idraft.api.internal_links.crawls import CrawlService
from idraft.api.internal_links.mention_sources import CatalogueIssueChecks
from idraft.api.internal_links.opportunities import OpportunityService
from idraft.api.internal_links.opportunity_routes import router as opportunity_routes_router
from idraft.api.internal_links.page_note_file_routes import router as page_note_file_routes_router
from idraft.api.internal_links.page_note_files import PageNoteFileService
from idraft.api.internal_links.page_note_routes import router as page_note_routes_router
from idraft.api.internal_links.page_notes import PageNoteService
from idraft.api.internal_links.page_tier_routes import router as page_tier_routes_router
from idraft.api.internal_links.page_tiers import PageTierService
from idraft.api.internal_links.path_routes import router as path_routes_router
from idraft.api.internal_links.public_summary import PublicSummaryService
from idraft.api.internal_links.public_summary_routes import router as public_summary_router
from idraft.api.internal_links.read_routes import router as read_routes_router
from idraft.api.internal_links.reads import LinkReadService
from idraft.api.internal_links.route_finder import RouteFinder
from idraft.api.internal_links.share_routes import router as share_routes_router
from idraft.api.internal_links.shares import REPORT_SHARES, ShareService
from idraft.api.internal_links.suggestion_routes import router as suggestion_routes_router
from idraft.api.internal_links.suggestions import SuggestionService
from idraft.api.internal_links.tier_level_routes import router as tier_level_routes_router
from idraft.api.internal_links.tier_levels import TierLevelService
from idraft.api.issues.routes import router as issues_router
from idraft.api.issues.service import IssueService
from idraft.api.keywords.group_routes import router as keyword_groups_router
from idraft.api.keywords.group_service import GroupService
from idraft.api.keywords.keyword_note_file_routes import router as keyword_note_file_routes_router
from idraft.api.keywords.keyword_note_files import KeywordNoteFileService
from idraft.api.keywords.keyword_note_routes import router as keyword_note_routes_router
from idraft.api.keywords.keyword_notes import KeywordNoteService
from idraft.api.keywords.routes import keywords_router
from idraft.api.keywords.routes import router as tracked_keywords_router
from idraft.api.keywords.service import KeywordService
from idraft.api.layouts.routes import router as layouts_router
from idraft.api.notes.routes import router as notes_router
from idraft.api.operations.collection_routes import router as collection_routes_router
from idraft.api.operations.cost_routes import router as cost_routes_router
from idraft.api.operations.costs import CostService
from idraft.api.operations.run_routes import router as run_routes_router
from idraft.api.operations.runs import RunService
from idraft.api.operations.schedule_routes import router as schedule_routes_router
from idraft.api.operations.schedules import ScheduleService
from idraft.api.operations.settings import SettingsService
from idraft.api.operations.settings_routes import router as settings_routes_router
from idraft.api.problems import register_problem_handlers
from idraft.api.projects.routes import router as projects_router
from idraft.api.projects.service import ProjectService
from idraft.api.quotas.routes import router as quotas_router
from idraft.api.quotas.service import QuotaService
from idraft.api.ranks.routes import event_router as rank_events_router
from idraft.api.ranks.routes import keyword_router as rank_history_router
from idraft.api.ranks.routes import snapshot_router as serp_snapshots_router
from idraft.api.ranks.service import RankService
from idraft.api.registries import router as registries_router
from idraft.api.reports.guest import ClientReportService
from idraft.api.reports.routes import public_router as public_reports_router
from idraft.api.reports.routes import router as reports_router
from idraft.api.reports.schedules import ReportScheduleService
from idraft.api.request_id import RequestIdMiddleware
from idraft.api.resources import Resources
from idraft.api.schema import install_openapi
from idraft.api.taxonomy.assignments import router as term_assignments_router
from idraft.api.taxonomy.routes import router as taxonomy_router
from idraft.api.taxonomy.service import TaxonomyService
from idraft.api.uploads.routes import router as uploads_router
from idraft.api.views.routes import router as views_router
from idraft.api.webhooks.routes import router as webhooks_router
from idraft.api.workspaces.invitations import InvitationService
from idraft.api.workspaces.members import MemberService
from idraft.api.workspaces.routes import router as workspaces_router
from idraft.api.workspaces.service import WorkspaceService
from idraft.config.logging import configure_logging
from idraft.config.sentry import init_sentry
from idraft.config.settings import Settings, load_settings
from idraft.db.engine import create_engine, create_session_factory
from idraft.db.migrate import migration_state
from idraft.providers.dataforseo.client import ALL_CALLS, FAMILY_LIMITS, DataForSeoClient
from idraft.providers.dataforseo.llm_mentions import LlmMentions
from idraft.providers.dataforseo.provider import CODE as DATAFORSEO
from idraft.providers.email import EmailSender, build_email_sender
from idraft.providers.pauses import RedisPauses
from idraft.screenshots.adapters import DataForSeoScreenshots, download_image
from idraft.storage.raw import ObjectStore, RawStore, open_raw_store
from idraft.vault.envelope import EnvelopeCipher
from idraft.worker.limiter import RedisCallGate

REDIS_TIMEOUT_SECONDS = 1.0
HTTP_TIMEOUT_SECONDS = 10.0
# Connections to the bucket: an upload is one request, and few run at once.
IMPORT_STORE_CONNECTIONS = 4
SESSION_CACHE_KEY_LABEL = b"idraft session cache v1"
TOTP_SECRET_KEY_LABEL = b"idraft totp secrets v1"
# docs/ops/api-compression.md: 1 KiB is where gzip starts to pay; level 5 keeps most of the
# saving of level 9 at a fraction of the CPU. Starlette compresses bodies of 128 KiB and more
# in worker threads.
GZIP_MINIMUM_BYTES = 1024
GZIP_LEVEL = 5
HEALTH_PATHS = frozenset({"/api/healthz", "/api/readyz", "/api/internal/health"})


def _open_import_store(settings: Settings) -> AbstractAsyncContextManager[RawStore]:
    """The bucket the API keeps import sources in: the raw bucket the worker reads them from."""
    if (
        settings.r2_raw_endpoint is None
        or settings.r2_raw_access_key_id is None
        or settings.r2_raw_secret_access_key is None
    ):  # pragma: no cover - checked by `raw_storage_configured` and the settings' validator
        raise ValueError("raw storage is not configured")
    return open_raw_store(
        endpoint=settings.r2_raw_endpoint,
        bucket=settings.r2_raw_bucket,
        access_key_id=settings.r2_raw_access_key_id.get_secret_value(),
        secret_access_key=settings.r2_raw_secret_access_key.get_secret_value(),
        max_connections=IMPORT_STORE_CONNECTIONS,
    )


def _screenshot_provider(
    settings: Settings, http: httpx.AsyncClient, redis: Redis
) -> DataForSeoScreenshots | None:
    """DataForSEO's screenshot call, paced by the shared limiter the worker uses; None without
    an account, when the capture route answers `503 screenshots_unavailable`."""
    credentials = settings.dataforseo_credentials
    if credentials is None:
        return None
    login, password = credentials
    gate = RedisCallGate(redis, DATAFORSEO, all_calls=ALL_CALLS, families=FAMILY_LIMITS)
    return DataForSeoScreenshots(DataForSeoClient(http, gate, login=login, password=password))


def _footprint_provider(
    settings: Settings, http: httpx.AsyncClient, redis: Redis
) -> LlmMentions | None:
    """LLM Mentions on the account's client, its calls paced by the shared limiter; None without
    an account, when a manual read answers `409 footprint_unavailable`."""
    credentials = settings.dataforseo_credentials
    if credentials is None:
        return None
    login, password = credentials
    gate = RedisCallGate(redis, DATAFORSEO, all_calls=ALL_CALLS, families=FAMILY_LIMITS)
    return LlmMentions(DataForSeoClient(http, gate, login=login, password=password))


def _google_oauth(settings: Settings) -> GoogleOAuthConfig | None:
    """The OAuth client, when this installation has one. Without it the connect routes answer
    `integration_not_configured` and nothing else changes."""
    if settings.google_oauth_client_id is None or settings.google_oauth_client_secret is None:
        return None
    return GoogleOAuthConfig(
        client_id=settings.google_oauth_client_id.get_secret_value(),
        client_secret=settings.google_oauth_client_secret.get_secret_value(),
        redirect_uri=settings.google_callback_uri,
    )


def create_app(
    settings: Settings | None = None,
    *,
    email_sender: EmailSender | None = None,
    http_transport: httpx.AsyncBaseTransport | None = None,
    import_store: ObjectStore | None = None,
) -> FastAPI:
    """Build the application.

    `email_sender` replaces the configured sender and `http_transport` the network for outbound
    calls, and `import_store` the bucket keyword import sources are kept in; tests pass a
    recorder, a mock and a memory store so nothing leaves the process.
    """
    settings = settings or load_settings()
    configure_logging(
        service=settings.process_role, version=settings.release_sha, level=settings.log_level
    )
    init_sentry(settings)
    migrations = migration_state()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with AsyncExitStack() as stack:
            engine = create_engine(settings)
            stack.push_async_callback(engine.dispose)
            redis = Redis.from_url(
                settings.redis_url.get_secret_value(),
                socket_connect_timeout=REDIS_TIMEOUT_SECONDS,
                socket_timeout=REDIS_TIMEOUT_SECONDS,
            )
            stack.push_async_callback(redis.aclose)
            # Outbound calls (breached-password lookup, email). Redirects are never followed: a
            # request that carries a key must not be replayed to another host.
            http = httpx.AsyncClient(
                timeout=HTTP_TIMEOUT_SECONDS, follow_redirects=False, transport=http_transport
            )
            stack.push_async_callback(http.aclose)
            sessions = create_session_factory(engine)
            email = email_sender or build_email_sender(
                http,
                provider=settings.email_provider,
                api_key=None
                if settings.email_api_key is None
                else settings.email_api_key.get_secret_value(),
                sender=settings.email_from,
            )
            throttle = LoginThrottle(redis)
            link_changes = ChangeService(sessions=sessions)
            session_store = SessionStore(
                sessions, redis, cache_key=derive_key(settings.totp_key, SESSION_CACHE_KEY_LABEL)
            )
            sources = import_store
            if sources is None and settings.raw_storage_configured:
                sources = await stack.enter_async_context(_open_import_store(settings))
            link_reads = LinkReadService(sessions=sessions, raw_store=sources)
            page_tiers = PageTierService(sessions=sessions)
            ai_summary = SummaryService(sessions=sessions)
            ai_sources = SourceService(sessions=sessions)
            app.state.resources = Resources(
                settings=settings,
                engine=engine,
                sessions=sessions,
                redis=redis,
                migrations=migrations,
                http=http,
                email=email,
                import_store=sources,
                session_store=session_store,
                auth=AuthService(
                    sessions=sessions,
                    store=session_store,
                    throttle=throttle,
                    breached=BreachedPasswords(http) if settings.breached_password_check else None,
                    totp=TotpCipher(derive_key(settings.totp_key, TOTP_SECRET_KEY_LABEL)),
                    email=email,
                    app_origin=settings.app_origin,
                    registration=settings.registration,
                ),
                workspaces=WorkspaceService(
                    sessions=sessions, throttle=throttle, registration=settings.registration
                ),
                members=MemberService(sessions=sessions),
                projects=ProjectService(sessions=sessions, crawls_enabled=settings.crawls_enabled),
                entities=EntityService(sessions=sessions),
                project_entities=ProjectEntityService(sessions=sessions),
                taxonomy=TaxonomyService(sessions=sessions),
                keywords=KeywordService(sessions=sessions, bing_enabled=settings.bing_enabled),
                keyword_groups=GroupService(sessions=sessions),
                runs=RunService(
                    sessions=sessions,
                    pauses=RedisPauses(redis),
                    bing_enabled=settings.bing_enabled,
                ),
                schedules=ScheduleService(sessions=sessions),
                project_settings=SettingsService(
                    sessions=sessions, bing_enabled=settings.bing_enabled
                ),
                costs=CostService(sessions=sessions),
                imports=ImportService(sessions=sessions, store=sources),
                ranks=RankService(sessions=sessions, raw_store=sources),
                quotas=QuotaService(sessions=sessions),
                favicons=FaviconService(redis=redis, throttle=throttle, fetcher=SafeFetcher(http)),
                integrations=IntegrationService(
                    sessions=sessions,
                    states=OAuthStateStore(redis),
                    cipher=None
                    if settings.secrets_encryption_key is None
                    else EnvelopeCipher({1: settings.secrets_key}),
                    http=http,
                    oauth=_google_oauth(settings),
                    app_origin=settings.app_origin,
                ),
                ai_engines=EngineService(sessions=sessions),
                prompts=PromptService(sessions=sessions),
                ai_observations=ObservationService(sessions=sessions, raw_store=sources),
                ai_screenshots=ScreenshotService(
                    sessions=sessions,
                    store=sources,
                    provider=_screenshot_provider(settings, http, redis),
                    download=partial(download_image, http),
                ),
                ai_summary=ai_summary,
                ai_sources=ai_sources,
                ai_citation_board=CitationBoardService(sessions=sessions),
                ai_site_footprint=SiteFootprintService(
                    sessions=sessions,
                    enabled=settings.footprint_enabled,
                    provider=_footprint_provider(settings, http, redis),
                ),
                tier_levels=TierLevelService(sessions=sessions),
                page_tiers=page_tiers,
                # No Issues catalogue on this branch: its session passes its checks here.
                page_notes=PageNoteService(sessions=sessions, issues=CatalogueIssueChecks()),
                keyword_notes=KeywordNoteService(sessions=sessions),
                page_note_files=PageNoteFileService(sessions=sessions, store=sources),
                keyword_note_files=KeywordNoteFileService(sessions=sessions, store=sources),
                prompt_notes=PromptNoteService(sessions=sessions),
                prompt_note_files=PromptNoteFileService(sessions=sessions, store=sources),
                link_reads=link_reads,
                issues=IssueService(sessions=sessions),
                link_changes=link_changes,
                public_summary=PublicSummaryService(
                    sessions=sessions, reads=link_reads, changes=link_changes, throttle=throttle
                ),
                link_opportunities=OpportunityService(sessions=sessions),
                tier_suggestions=SuggestionService(sessions=sessions, page_tiers=page_tiers),
                route_finder=RouteFinder(sessions=sessions),
                link_shares=ShareService(sessions=sessions),
                report_shares=ShareService(sessions=sessions, kind=REPORT_SHARES),
                report_schedules=ReportScheduleService(sessions=sessions),
                client_report=ClientReportService(
                    sessions=sessions,
                    summaries=ai_summary,
                    sources=ai_sources,
                    throttle=throttle,
                ),
                crawls=CrawlService(sessions=sessions, enabled=settings.crawls_enabled),
                cannibalization=CannibalizationService(sessions=sessions),
                invitations=InvitationService(
                    sessions=sessions,
                    throttle=throttle,
                    email=email,
                    app_origin=settings.app_origin,
                ),
            )
            yield

    app = FastAPI(
        title="checknext.io API",
        version=__version__,
        # The document is committed in backend/openapi/v1.json. Over HTTP it is served only to a
        # signed-in user, by idraft.api.document (docs/19-api-specification.md section 1.1).
        openapi_url=None,
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
    )
    # Added last runs first: the request id is bound before the access log line is written, and
    # a request refused for its origin still gets both. Compression is added after those, so it
    # is the outermost layer and sees the final response.
    app.add_middleware(BodyLimitMiddleware, app_origin=settings.app_origin, larger=UPLOADS)
    app.add_middleware(OriginCheckMiddleware, app_origin=settings.app_origin)
    app.add_middleware(AccessLogMiddleware, quiet_paths=HEALTH_PATHS)
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(GZipMiddleware, minimum_size=GZIP_MINIMUM_BYTES, compresslevel=GZIP_LEVEL)
    register_problem_handlers(app, app_origin=settings.app_origin)
    app.include_router(health_router)
    app.include_router(auth_router)
    # The routers of the AI visibility packages (docs/ai-visibility/MASTER-PLAN.md section 3.3),
    # in that table's order and before the older routers: a request goes to the first route that
    # matches, so a new word in a path is never taken by an older route's parameter.
    app.include_router(layouts_router)
    app.include_router(ai_limits_router)
    app.include_router(collection_routes_router)
    app.include_router(ai_metrics_router)
    app.include_router(ai_competitors_router)
    app.include_router(ai_annotations_router)
    app.include_router(notes_router)
    app.include_router(ai_versions_router)
    app.include_router(ai_panels_router)
    app.include_router(ai_links_router)
    app.include_router(ai_candidates_router)
    app.include_router(uploads_router)
    app.include_router(alerts_router)
    app.include_router(views_router)
    app.include_router(exports_router)
    app.include_router(reports_router)
    app.include_router(public_reports_router)
    app.include_router(ai_derivations_router)
    app.include_router(entity_candidates_router)
    app.include_router(ai_retrieval_router)
    app.include_router(ai_fanout_detail_router)
    app.include_router(ai_fanout_overview_router)
    app.include_router(ai_fanout_prompts_router)
    app.include_router(ai_stats_router)
    app.include_router(ai_source_intel_router)
    app.include_router(webhooks_router)
    app.include_router(workspaces_router)
    app.include_router(projects_router)
    app.include_router(entities_router)
    app.include_router(project_entities_router)
    app.include_router(taxonomy_router)
    app.include_router(keywords_router)
    app.include_router(tracked_keywords_router)
    app.include_router(keyword_note_routes_router)
    app.include_router(keyword_note_file_routes_router)
    app.include_router(rank_history_router)
    app.include_router(serp_snapshots_router)
    app.include_router(rank_events_router)
    app.include_router(ai_observations_router)
    app.include_router(ai_screenshots_router)
    app.include_router(ai_summary_router)
    app.include_router(ai_sources_router)
    app.include_router(ai_citation_board_router)
    app.include_router(ai_site_footprint_router)
    app.include_router(keyword_groups_router)
    app.include_router(term_assignments_router)
    app.include_router(run_routes_router)
    app.include_router(schedule_routes_router)
    app.include_router(settings_routes_router)
    app.include_router(cost_routes_router)
    app.include_router(imports_router)
    app.include_router(quotas_router)
    app.include_router(favicons_router)
    app.include_router(fp_router)
    app.include_router(fp_page_router)
    app.include_router(integrations_router)
    app.include_router(engine_routes_router)
    app.include_router(prompt_routes_router)
    app.include_router(prompt_note_routes_router)
    app.include_router(prompt_note_file_routes_router)
    app.include_router(tier_level_routes_router)
    app.include_router(page_tier_routes_router)
    app.include_router(page_note_routes_router)
    app.include_router(page_note_file_routes_router)
    app.include_router(read_routes_router)
    app.include_router(issues_router)
    app.include_router(change_routes_router)
    app.include_router(opportunity_routes_router)
    app.include_router(suggestion_routes_router)
    app.include_router(path_routes_router)
    app.include_router(share_routes_router)
    app.include_router(public_summary_router)
    app.include_router(crawl_routes_router)
    app.include_router(cannibalization_router)
    app.include_router(connections_router)
    app.include_router(oauth_router)
    app.include_router(registries_router)
    app.include_router(document_router)
    install_openapi(app)
    return app
