"""What the running application holds, typed once so routes never reach into `app.state`."""

from __future__ import annotations

from dataclasses import dataclass

import httpx
from fastapi import Request
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from idraft.api.ai.citation_board import CitationBoardService
from idraft.api.ai.engine_service import EngineService
from idraft.api.ai.observations import ObservationService
from idraft.api.ai.prompt_note_files import PromptNoteFileService
from idraft.api.ai.prompt_notes import PromptNoteService
from idraft.api.ai.prompt_service import PromptService
from idraft.api.ai.screenshots import ScreenshotService
from idraft.api.ai.site_footprint import SiteFootprintService
from idraft.api.ai.sources import SourceService
from idraft.api.ai.summary import SummaryService
from idraft.api.auth.service import AuthService
from idraft.api.auth.sessions import SessionStore
from idraft.api.cannibalization.service import CannibalizationService
from idraft.api.entities.project_service import ProjectEntityService
from idraft.api.entities.service import EntityService
from idraft.api.favicons.service import FaviconService
from idraft.api.imports.service import ImportService
from idraft.api.integrations.service import IntegrationService
from idraft.api.internal_links.changes import ChangeService
from idraft.api.internal_links.crawls import CrawlService
from idraft.api.internal_links.opportunities import OpportunityService
from idraft.api.internal_links.page_note_files import PageNoteFileService
from idraft.api.internal_links.page_notes import PageNoteService
from idraft.api.internal_links.page_tiers import PageTierService
from idraft.api.internal_links.public_summary import PublicSummaryService
from idraft.api.internal_links.reads import LinkReadService
from idraft.api.internal_links.route_finder import RouteFinder
from idraft.api.internal_links.shares import ShareService
from idraft.api.internal_links.suggestions import SuggestionService
from idraft.api.internal_links.tier_levels import TierLevelService
from idraft.api.issues.service import IssueService
from idraft.api.keywords.group_service import GroupService
from idraft.api.keywords.keyword_note_files import KeywordNoteFileService
from idraft.api.keywords.keyword_notes import KeywordNoteService
from idraft.api.keywords.service import KeywordService
from idraft.api.operations.costs import CostService
from idraft.api.operations.runs import RunService
from idraft.api.operations.schedules import ScheduleService
from idraft.api.operations.settings import SettingsService
from idraft.api.projects.service import ProjectService
from idraft.api.quotas.service import QuotaService
from idraft.api.ranks.service import RankService
from idraft.api.reports.guest import ClientReportService
from idraft.api.reports.schedules import ReportScheduleService
from idraft.api.taxonomy.service import TaxonomyService
from idraft.api.workspaces.invitations import InvitationService
from idraft.api.workspaces.members import MemberService
from idraft.api.workspaces.service import WorkspaceService
from idraft.config.settings import Settings
from idraft.db.migrate import MigrationState
from idraft.providers.email import EmailSender
from idraft.storage.raw import ObjectStore


@dataclass(frozen=True)
class Resources:
    settings: Settings
    engine: AsyncEngine
    sessions: async_sessionmaker[AsyncSession]
    redis: Redis
    migrations: MigrationState
    http: httpx.AsyncClient
    email: EmailSender
    # Where keyword import sources are kept; None without R2 settings.
    import_store: ObjectStore | None
    session_store: SessionStore
    auth: AuthService
    workspaces: WorkspaceService
    members: MemberService
    invitations: InvitationService
    projects: ProjectService
    entities: EntityService
    project_entities: ProjectEntityService
    taxonomy: TaxonomyService
    keywords: KeywordService
    keyword_groups: GroupService
    runs: RunService
    schedules: ScheduleService
    project_settings: SettingsService
    costs: CostService
    imports: ImportService
    ranks: RankService
    quotas: QuotaService
    favicons: FaviconService
    integrations: IntegrationService
    ai_engines: EngineService
    prompts: PromptService
    ai_observations: ObservationService
    ai_screenshots: ScreenshotService
    ai_summary: SummaryService
    ai_sources: SourceService
    ai_citation_board: CitationBoardService
    ai_site_footprint: SiteFootprintService
    tier_levels: TierLevelService
    page_tiers: PageTierService
    page_notes: PageNoteService
    keyword_notes: KeywordNoteService
    page_note_files: PageNoteFileService
    keyword_note_files: KeywordNoteFileService
    prompt_notes: PromptNoteService
    prompt_note_files: PromptNoteFileService
    link_reads: LinkReadService
    link_changes: ChangeService
    link_opportunities: OpportunityService
    tier_suggestions: SuggestionService
    route_finder: RouteFinder
    link_shares: ShareService
    report_shares: ShareService
    report_schedules: ReportScheduleService
    client_report: ClientReportService
    public_summary: PublicSummaryService
    crawls: CrawlService
    cannibalization: CannibalizationService
    issues: IssueService


def get_resources(request: Request) -> Resources:
    """FastAPI dependency. The lifespan sets this before the first request is served."""
    resources = request.app.state.resources
    if not isinstance(resources, Resources):  # pragma: no cover - a wiring error, not a request
        raise TypeError("application resources are not initialised")
    return resources
