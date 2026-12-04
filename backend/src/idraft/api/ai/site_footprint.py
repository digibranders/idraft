"""The Site footprint page (WP-78): where AI answers cite the whole site. One load per request
(the project, its brands, the latest finished read of one brand and the rows behind it), then the
counting rules of `idraft.domain.footprint`, so a count and the rows behind it always agree.

The data is DataForSEO's own database of AI answers: Google AI Overview and ChatGPT only, a
modeled sample. Every number is for one brand (D-7) and one platform scope (D-8)."""

from __future__ import annotations

import hashlib
import time
from collections import defaultdict
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import ClassVar, Final, Protocol
from uuid import UUID

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api import audit
from idraft.api.ai import site_footprint_repository as repository
from idraft.api.pagination import OffsetPageInfo, OffsetParams
from idraft.api.problems import DuplicateError, NotFoundError, ProblemError
from idraft.api.request_info import RequestInfo
from idraft.api.schemas.ai_site_footprint import (
    BrandKind,
    EngineChoice,
    FootprintBrandList,
    FootprintBrandRef,
    FootprintBrandRow,
    FootprintCompetition,
    FootprintCompetitorOut,
    FootprintCoverageRow,
    FootprintDemandBandOut,
    FootprintDomainOut,
    FootprintFailedRead,
    FootprintFirstParty,
    FootprintFirstPartySource,
    FootprintLastRead,
    FootprintLastSeenMonthOut,
    FootprintMarketOut,
    FootprintMonthPoint,
    FootprintOverview,
    FootprintPageDetail,
    FootprintPageList,
    FootprintPageRowOut,
    FootprintPagesMeta,
    FootprintPlatformChoice,
    FootprintPlatformCount,
    FootprintPromptDetail,
    FootprintPromptList,
    FootprintPromptRowOut,
    FootprintRefreshAccepted,
    FootprintRefreshEstimate,
    FootprintRefreshRequest,
    FootprintSectionOut,
    FootprintSourceMixOut,
    FootprintSourceOut,
    FootprintState,
    FootprintStrip,
    PageSort,
    PagesScope,
    PromptSort,
)
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.collectors import budget
from idraft.collectors.footprint_runs import (
    CHATGPT_LANGUAGE,
    CHATGPT_LOCATION,
    BrandSets,
    FootprintSettings,
    GateClosedError,
    ProjectFacts,
    brand_sets,
    estimate,
    gates,
    project_facts,
    queue_run,
)
from idraft.db.engine import workspace_transaction
from idraft.db.tables import budgets, footprint_brands
from idraft.domain import footprint as rules
from idraft.domain.footprint import Answer, Brand, Platform, Scope
from idraft.domain.workloads import BudgetGroup
from idraft.extraction.urls import UrlRejectedError, normalize_host
from idraft.providers.contract import ProviderCallError
from idraft.providers.dataforseo.llm_mentions import LlmMentionsApi, Market

ADDED_LIMIT: Final = 5
# Engines of the app's platform select and the source platform each one reads (D-8).
DATA_OF: Final[dict[str, Scope | None]] = {
    "all": "all",
    "chatgpt_web": "chat_gpt",
    "google_ai_overview": "google",
    "gemini_web": None,
    "google_ai_mode": None,
}
NOT_IN_SOURCE: Final = "The data source holds Google AI Overview and ChatGPT answers only."
GOOGLE_NOTE: Final = (
    "Google AI Overview data is available for 94 locations. It is read for the project's market."
)
CHATGPT_NOTE: Final = "The data source holds ChatGPT answers for the United States in English only."
# Which source covers which platform (docs/07 sections 9 and 10, docs/18). `tracked` is the
# project's own prompt tracking: Perplexity and Copilot are not engines of it.
COVERAGE: Final = (
    FootprintCoverageRow(
        engine="AI Overview",
        sample="India and 93 more locations",
        search_console="Impressions, shared with AI Mode",
        bing=None,
        tracked="Yes",
    ),
    FootprintCoverageRow(
        engine="AI Mode",
        sample=None,
        search_console="Impressions, shared with AI Overview",
        bing=None,
        tracked="Yes",
    ),
    FootprintCoverageRow(
        engine="ChatGPT",
        sample="United States, English only",
        search_console=None,
        bing=None,
        tracked="Yes",
    ),
    FootprintCoverageRow(
        engine="Gemini", sample=None, search_console=None, bing=None, tracked="Yes"
    ),
    FootprintCoverageRow(
        engine="Perplexity", sample=None, search_console=None, bing=None, tracked=None
    ),
    FootprintCoverageRow(
        engine="Copilot",
        sample=None,
        search_console=None,
        bing="Citations and sample queries",
        tracked=None,
    ),
)
_REASON: Final[dict[FootprintState, str]] = {
    "no_market": "The project needs a website and a default location and language.",
    "market_unavailable": "The data source has no Google AI Overview answers for this market.",
    "no_read": "This brand has not been read yet.",
    "reading": "A read is under way.",
}


_FAILURE_REASON: Final[dict[str, str]] = {
    "invalid_request": "The data source rejected the request.",
    "auth": "The data source did not accept the installation's credentials.",
    "payment": "The data source account has no balance left.",
    "account_limit": "The data source account has reached a limit.",
    "rate_limited": "The data source was busy.",
    "upstream_unavailable": "The data source was not available.",
    "provider_error": "The data source reported an error.",
    "schema_mismatch": "The data source answered in a shape this version cannot read.",
    "may_have_been_charged": "The data source did not answer in time and the call may have been "
    "charged, so it was not sent again.",
    "ingest_failed": "The answers were received but could not be stored.",
    "gate_budget": "The budget did not allow the read.",
    "gate_flag_off": "Site footprint reads are switched off on this installation.",
    "gate_project_off": "Site footprint is off for this project.",
}


def failure_reason(failure: repository.FailedRead) -> str:
    """The sentence the page shows for a failed read. The provider's own message is in the log,
    not here: it can name a field of a request."""
    kind = failure.kind or ""
    text = _FAILURE_REASON.get(kind, "The read failed.")
    if kind.startswith("gate_") and kind not in _FAILURE_REASON:
        text = "A rule on spending did not allow the read."
    paid = failure.cost_usd
    cost = "Nothing was charged." if paid is None or paid == 0 else f"It cost ${paid:.2f}."
    return f"{text} {cost}"


class MarketSource(Protocol):
    """The markets the data source covers (a free call)."""

    async def locations_and_languages(self) -> tuple[Market, ...]: ...


# How long the provider's list of markets is kept: it changes about every 60 days.
MARKETS_TTL: Final = 3600.0


class InvalidBrandError(ProblemError):
    status, code, title = 422, "invalid_brand", "Not a site the page can read"


class BrandIsKnownError(ProblemError):
    status, code, title = 409, "brand_already_listed", "The site is already listed"


class BrandLimitError(ProblemError):
    status, code, title = 409, "brand_limit_reached", "Too many added sites"


class EstimateChangedError(ProblemError):
    status, code, title = 409, "estimate_changed", "The estimate has changed"


class FootprintUnavailableError(ProblemError):
    status, code, title = 409, "footprint_unavailable", "A read cannot start"


@dataclass(frozen=True, slots=True)
class FootprintQuery:
    brand: str | None
    platform: EngineChoice = "all"


@dataclass(frozen=True, slots=True)
class Loaded:
    facts: ProjectFacts
    sets: BrandSets
    brand: FootprintBrandRef
    rows: repository.ReadRows | None
    under_way: bool
    known_answers: int | None
    failure: repository.FailedRead | None = None


def page_id(url: str) -> str:
    return hashlib.sha256(url.encode()).hexdigest()[:16]


def _scope_of(choice: EngineChoice) -> Scope | None:
    return DATA_OF[choice]


class SiteFootprintService:
    PAGE_KEYS: ClassVar[dict[str, Callable[[rules.PageRow], int | str | float]]] = {
        "answers": lambda r: r.answers,
        "volume": lambda r: -1 if r.volume is None else r.volume,
        "last_seen": lambda r: "" if r.last_seen is None else r.last_seen.isoformat(),
        "page": lambda r: r.url,
    }
    PROMPT_KEYS: ClassVar[dict[str, Callable[[FootprintPromptRowOut], int | str | float]]] = {
        "volume": lambda r: -1 if r.volume is None else r.volume,
        "last_seen": lambda r: "" if r.last_seen is None else r.last_seen.isoformat(),
        "pages": lambda r: r.pages,
        "prompt": lambda r: r.question.casefold(),
    }

    def __init__(
        self,
        *,
        sessions: async_sessionmaker[AsyncSession],
        enabled: bool = False,
        markets: MarketSource | None = None,
        provider: LlmMentionsApi | None = None,
        settings: FootprintSettings | None = None,
    ) -> None:
        """`enabled` is `footprint_enabled`. `provider` is the LLM Mentions client, None
        without DataForSEO credentials: no read can then be started. `markets` defaults to it."""
        self._sessions = sessions
        self._enabled = enabled
        self._provider = provider
        self._markets: MarketSource | None = markets or provider
        self._settings = settings or FootprintSettings()
        self._known: tuple[float, tuple[Market, ...]] | None = None

    async def _known_markets(self) -> tuple[Market, ...] | None:
        """The provider's markets, kept for an hour; None when they cannot be known now."""
        if self._markets is None:
            return None
        if self._known is not None and time.monotonic() - self._known[0] < MARKETS_TTL:
            return self._known[1]
        try:
            markets = await self._markets.locations_and_languages()
        except ProviderCallError:
            return None
        self._known = (time.monotonic(), markets)
        return markets

    def _transaction(self, access: WorkspaceAccess) -> AbstractAsyncContextManager[AsyncSession]:
        return workspace_transaction(self._sessions, access.workspace_id, user_id=access.user_id)

    # Loading.

    async def _load(
        self,
        db: AsyncSession,
        access: WorkspaceAccess,
        project_id: UUID,
        brand: str | None,
        *,
        with_rows: bool = True,
    ) -> Loaded:
        facts = await project_facts(db, access.workspace_id, project_id)
        if facts is None:
            raise NotFoundError
        sets = await brand_sets(db, access.workspace_id, project_id, facts.own_domain)
        chosen = brand.strip().lower().removeprefix("www.") if brand else facts.own_domain
        if chosen is None:
            # No website: there is no own brand to look at.
            return Loaded(facts, sets, FootprintBrandRef(domain="", kind="own"), None, False, None)
        kind = _kind_of(chosen, sets)
        if kind is None:
            raise NotFoundError
        rows = None
        known = None
        under_way = False
        failure = None
        if with_rows:
            read = await repository.latest_read(db, access.workspace_id, project_id, chosen)
            if read is not None:
                rows = await repository.read_rows(db, access.workspace_id, project_id, read)
            else:
                under_way = await repository.read_under_way(
                    db, access.workspace_id, project_id, chosen
                )
                if kind == "competitor" and facts.own_domain is not None:
                    known = await repository.known_competitor_answers(
                        db, access.workspace_id, project_id, facts.own_domain, chosen
                    )
            if not under_way:
                failure = await repository.latest_failure(
                    db, access.workspace_id, project_id, chosen
                )
        return Loaded(
            facts,
            sets,
            FootprintBrandRef(domain=chosen, kind=kind),
            rows,
            under_way,
            known,
            failure,
        )

    async def _state(self, loaded: Loaded) -> tuple[FootprintState, str | None]:
        facts = loaded.facts
        if not facts.enabled:
            return "disabled", "Site footprint is off for this project."
        if facts.own_domain is None or facts.location_code is None or facts.language_code is None:
            return "no_market", _REASON["no_market"]
        markets = await self._known_markets()
        if markets is not None and not any(
            m.location_code == facts.location_code
            and m.language_code == facts.language_code
            and "google" in m.platforms
            for m in markets
        ):
            return "market_unavailable", _REASON["market_unavailable"]
        if loaded.rows is not None:
            # Stored data stays readable when the installation stops reading (D-3).
            return "ready", None
        if loaded.under_way:
            return "reading", _REASON["reading"]
        if not self._enabled:
            return "disabled", "Site footprint reads are switched off on this installation."
        return "no_read", _REASON["no_read"]

    @staticmethod
    def _rules_of(loaded: Loaded) -> Brand:
        """The brand with the domains that count as competitors: the tracked ones and the own
        site, other than the brand itself."""
        others = loaded.sets.competitors | (
            frozenset({loaded.sets.own}) if loaded.sets.own else frozenset()
        )
        return Brand(domain=loaded.brand.domain, competitors=others - {loaded.brand.domain})

    @staticmethod
    def _answers(loaded: Loaded) -> list[Answer]:
        return [] if loaded.rows is None else [s.answer for s in loaded.rows.answers]

    def _usable(self, state: FootprintState, choice: EngineChoice) -> Scope | None:
        """The platform scope to count over, or None when there is nothing to count."""
        return _scope_of(choice) if state == "ready" else None

    # The overview.

    async def overview(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery
    ) -> FootprintOverview:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, reason = await self._state(loaded)
        failed = None
        if loaded.failure is not None and state in ("no_read", "ready"):
            failed = FootprintFailedRead(
                kind=loaded.failure.kind or "failed",
                reason=failure_reason(loaded.failure),
                finished_at=loaded.failure.finished_at,
                cost_usd=loaded.failure.cost_usd,
            )
            if state == "no_read":
                reason = failed.reason
        scope = self._usable(state, query.platform)
        in_source = _scope_of(query.platform) is not None
        facts = loaded.facts
        rows = loaded.rows
        brand = Brand(loaded.brand.domain, frozenset())
        answers = self._answers(loaded)
        read_day = rows.read.finished_at.date() if rows is not None else None
        strip = mix = mix_by_platform = None
        monthly: list[FootprintMonthPoint] = []
        parts: list[FootprintSectionOut] = []
        bands: list[FootprintDemandBandOut] = []
        months: list[FootprintLastSeenMonthOut] = []
        if scope is not None and rows is not None and read_day is not None:
            brand = self._rules_of(loaded)
            s = rules.summary(answers, brand, scope, read_day=read_day)
            strip = FootprintStrip(
                answers=s.answers,
                volume=s.volume,
                volume_by_platform=s.volume_by,
                answers_by_platform=s.answers_by,
                pages=s.pages,
                top_share=s.top_share,
                other_domains=s.other_domains,
                seen_recently=s.recent,
            )
            mix = _mix_out(rules.source_mix(answers, brand, scope))
            if scope == "all":
                mix_by_platform = {
                    platform: _mix_out(rules.source_mix(answers, brand, platform))
                    for platform in ("google", "chat_gpt")
                }
            monthly = [
                FootprintMonthPoint(
                    year=p.year,
                    month=p.month,
                    platform=p.platform,
                    answers=p.answers,
                    volume=p.volume,
                )
                for p in rules.monthly(rows.history, scope)
            ]
            parts = [
                FootprintSectionOut(label=x.label, answers=x.answers, pages=x.pages)
                for x in rules.sections(answers, brand, scope)
            ]
            bands = [
                FootprintDemandBandOut(platform=b.platform, counts=list(b.counts))
                for b in rules.demand_bands(answers, scope)
            ]
            months = [
                FootprintLastSeenMonthOut(month=x.key, series=dict(x.series))
                for x in rules.last_seen_months(answers, scope)
            ]
        return FootprintOverview(
            brand=loaded.brand,
            state=state,
            state_reason=reason,
            platform=query.platform,
            in_source=in_source,
            in_source_reason=None if in_source else NOT_IN_SOURCE,
            platforms=[
                FootprintPlatformChoice(
                    engine=choice,
                    in_source=data is not None,
                    reason=None if data is not None else NOT_IN_SOURCE,
                )
                for choice, data in DATA_OF.items()
            ],
            markets=_markets_out(facts, rows),
            estimate_usd=estimate(self._settings),
            last_read=None if rows is None else _last_read(rows),
            failed_read=failed,
            strip=strip,
            monthly=monthly,
            source_mix=mix,
            source_mix_by_platform=mix_by_platform,
            sections=parts,
            demand_bands=bands,
            last_seen_months=months,
            known_answers=loaded.known_answers,
            coverage=list(COVERAGE),
        )

    # Pages and prompts.

    def _pages(self, loaded: Loaded, scope: Scope, which: PagesScope) -> list[rules.PageRow]:
        answers = self._answers(loaded)
        brand = self._rules_of(loaded)
        return (
            rules.own_pages(answers, brand, scope)
            if which == "own"
            else rules.other_pages(answers, brand, scope)
        )

    async def pages(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        query: FootprintQuery,
        *,
        which: PagesScope,
        q: str | None,
        sort: PageSort,
        page: OffsetParams,
    ) -> FootprintPageList:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        found = [] if scope is None else self._pages(loaded, scope, which)
        needle = (q or "").strip().casefold()
        kept = [
            r
            for r in found
            if not needle or needle in r.url.casefold() or needle in r.title.casefold()
        ]
        kept.sort(key=lambda r: r.url)
        kept.sort(key=self.PAGE_KEYS[sort.lstrip("-")], reverse=sort.startswith("-"))
        return FootprintPageList(
            data=[_page_out(r) for r in kept[page.offset : page.offset + page.limit]],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=len(kept)),
            meta=FootprintPagesMeta(
                scope=which,
                brand=loaded.brand,
                answers=0 if scope is None else len(rules.answers_in(self._answers(loaded), scope)),
                other_total=0
                if scope is None
                else len(self._pages(loaded, scope, "cited-with" if which == "own" else "own")),
            ),
        )

    async def page_detail(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery, ident: str
    ) -> FootprintPageDetail:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        if scope is None:
            raise NotFoundError
        every = [*self._pages(loaded, scope, "own"), *self._pages(loaded, scope, "cited-with")]
        row = next((r for r in every if page_id(r.url) == ident), None)
        if row is None:
            raise NotFoundError
        wanted = set(row.answer_ids)
        brand = self._rules_of(loaded)
        prompts = [
            _prompt_out(a, brand)
            for a in rules.answers_in(self._answers(loaded), scope)
            if a.id in wanted
        ]
        prompts.sort(key=lambda p: (-(p.volume or 0), p.question.casefold()))
        return FootprintPageDetail(page=_page_out(row), prompts=prompts)

    async def prompts(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        query: FootprintQuery,
        *,
        q: str | None,
        sort: PromptSort,
        page: OffsetParams,
    ) -> FootprintPromptList:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        answers = [] if scope is None else rules.answers_in(self._answers(loaded), scope)
        brand = self._rules_of(loaded)
        needle = (q or "").strip().casefold()
        kept = [
            _prompt_out(a, brand) for a in answers if not needle or needle in a.question.casefold()
        ]
        kept.sort(key=lambda r: r.question.casefold())
        kept.sort(key=self.PROMPT_KEYS[sort.lstrip("-")], reverse=sort.startswith("-"))
        return FootprintPromptList(
            data=kept[page.offset : page.offset + page.limit],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=len(kept)),
            meta=FootprintPagesMeta(scope="own", brand=loaded.brand, answers=len(answers)),
        )

    async def prompt_detail(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery, answer_id: UUID
    ) -> FootprintPromptDetail:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        if scope is None or loaded.rows is None:
            raise NotFoundError
        brand = self._rules_of(loaded)
        for stored in loaded.rows.answers:
            if stored.answer.id == str(answer_id) and rules.answers_in([stored.answer], scope):
                sources = []
                for source in stored.answer.sources:
                    url = rules.normalize_page(source.url)
                    host = None if url is None else url.split("/")[2]
                    if url is not None and host is not None:
                        sources.append(
                            FootprintSourceOut(
                                url=source.url,
                                title=source.title,
                                domain=host,
                                owner=rules.owner_of(host, brand),
                            )
                        )
                return FootprintPromptDetail(
                    prompt=_prompt_out(stored.answer, brand),
                    excerpt=stored.excerpt,
                    sources=sources,
                )
        raise NotFoundError

    # FootprintCompetition, first party, brands.

    async def competition(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery
    ) -> FootprintCompetition:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        if scope is None or loaded.rows is None:
            return FootprintCompetition(brand=loaded.brand, competitors=[], co_domains=[])
        brand = self._rules_of(loaded)
        counts: dict[str, list[int]] = defaultdict(lambda: [0, 0])
        for row in loaded.rows.competitors:
            if scope == "all" or row.platform == scope:
                counts[row.domain][0] += row.answers
                counts[row.domain][1] += row.volume
        competitors = [
            FootprintCompetitorOut(
                domain=domain,
                owner=rules.owner_of(domain, brand) if domain != loaded.brand.domain else "own",
                answers=answers,
                volume=None if scope == "all" else volume,
            )
            for domain, (answers, volume) in counts.items()
        ]
        competitors.sort(key=lambda c: (-c.answers, c.domain))
        co = [
            FootprintDomainOut(domain=d.domain, owner=d.owner, answers=d.answers, volume=d.volume)
            for d in rules.co_domains(self._answers(loaded), brand, scope)
        ]
        return FootprintCompetition(brand=loaded.brand, competitors=competitors, co_domains=co)

    async def first_party(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery
    ) -> FootprintFirstParty:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand, with_rows=False)
        if loaded.brand.kind != "own":
            only = FootprintFirstPartySource(
                state="own_site_only",
                detail="Search Console and Bing report on the project's own site only.",
            )
            return FootprintFirstParty(brand=loaded.brand, search_console=only, bing=only)
        return FootprintFirstParty(
            brand=loaded.brand,
            search_console=FootprintFirstPartySource(
                state="not_available_through_api",
                detail="The generative AI report is in the Search Console product with an "
                "export; the Search Analytics API documents no way to read it (checked "
                "2026-12-03).",
            ),
            bing=FootprintFirstPartySource(
                state="unknown",
                detail="The Bing Webmaster API method list shows no AI Performance report; "
                "whether it is product only is not stated (checked 2026-12-03).",
            ),
        )

    async def brands(self, access: WorkspaceAccess, project_id: UUID) -> FootprintBrandList:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, None, with_rows=False)
            reads = await repository.brand_reads(db, access.workspace_id, project_id)
            added = await repository.added_count(db, access.workspace_id, project_id)
        state, _ = await self._state(replace_rows(loaded))
        rows: list[FootprintBrandRow] = []
        listing: list[tuple[str, BrandKind]] = []
        if loaded.sets.own is not None:
            listing.append((loaded.sets.own, "own"))
        listing += [(d, "competitor") for d in sorted(loaded.sets.competitors - {loaded.sets.own})]
        listing += [
            (d, "added")
            for d in sorted(loaded.sets.added - loaded.sets.competitors - {loaded.sets.own})
        ]
        for domain, kind in listing:
            read = reads.get(domain)
            brand_state: FootprintState = state
            if state in ("no_read", "reading", "ready"):
                brand_state = "ready" if read is not None else "no_read"
            rows.append(
                FootprintBrandRow(
                    domain=domain,
                    kind=kind,
                    state=brand_state,
                    last_read_at=None if read is None else read.last_read_at,
                    answers=None if read is None else read.answers,
                )
            )
        return FootprintBrandList(data=rows, added=added, limit=ADDED_LIMIT)

    # Reads that cost money, and the list of added brands.

    async def _headroom(
        self, db: AsyncSession, access: WorkspaceAccess, project_id: UUID
    ) -> Decimal | None:
        """The room left in the tightest budget that applies, or None when none does."""
        rows = await db.execute(
            select(budgets.c.project_id, budgets.c.workload, budgets.c.limit_usd).where(
                budgets.c.workspace_id == access.workspace_id,
                or_(budgets.c.project_id.is_(None), budgets.c.project_id == project_id),
                or_(
                    budgets.c.workload.is_(None),
                    budgets.c.workload.in_((BudgetGroup.LLM_MENTIONS, BudgetGroup.ALL)),
                ),
            )
        )
        month = budget.billing_month(datetime.now(UTC))
        room: list[Decimal] = []
        for row in rows.all():
            spent = await budget.spent_in_month(
                db,
                workspace_id=access.workspace_id,
                project_id=row.project_id,
                group=BudgetGroup.ALL if row.workload is None else BudgetGroup(row.workload),
                month=month,
            )
            room.append(Decimal(row.limit_usd) - spent)
        return min(room) if room else None

    async def refresh_estimate(
        self, access: WorkspaceAccess, project_id: UUID, brand: str | None
    ) -> FootprintRefreshEstimate:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, brand, with_rows=False)
            headroom = await self._headroom(db, access, project_id)
            blocked: str | None
            if self._provider is None:
                blocked = "no_provider"
            else:
                verdict = await gates(
                    db,
                    self._provider,
                    workspace_id=access.workspace_id,
                    project_id=project_id,
                    brand=loaded.brand.domain,
                    flag=self._enabled,
                    now=datetime.now(UTC),
                    settings=self._settings,
                )
                blocked = None if verdict.reason is None else verdict.reason.value
        return FootprintRefreshEstimate(
            brand=loaded.brand,
            estimate_usd=estimate(self._settings),
            headroom_usd=headroom,
            blocked=blocked,
        )

    async def refresh(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        body: FootprintRefreshRequest,
        info: RequestInfo,
    ) -> FootprintRefreshAccepted:
        """Queue a read of a brand the project holds. A brand that is not one is a 404 before
        anything else, so no one can spend on an arbitrary domain; the confirmed amount is then
        compared with a fresh estimate."""
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, body.brand, with_rows=False)
            current = estimate(self._settings)
            if body.confirm_estimate_usd != current:
                raise EstimateChangedError(
                    f"The estimate is now {current} dollars.", estimate_usd=str(current)
                )
            if self._provider is None:
                raise FootprintUnavailableError(
                    "No DataForSEO account is configured.", reason="no_provider"
                )
            try:
                made = await queue_run(
                    db,
                    self._provider,
                    workspace_id=access.workspace_id,
                    project_id=project_id,
                    brand=loaded.brand.domain,
                    trigger="manual",
                    requested_by=access.user_id,
                    flag=self._enabled,
                    now=datetime.now(UTC),
                    settings=self._settings,
                )
            except GateClosedError as closed:
                raise FootprintUnavailableError(
                    "A read cannot start now.", reason=closed.reason.value
                ) from closed
            if made.created:
                await audit.record(
                    db,
                    workspace_id=access.workspace_id,
                    actor_id=access.user_id,
                    action="footprint.read_requested",
                    target_type="project",
                    target_id=project_id,
                    info=info,
                    after={"brand": loaded.brand.domain, "estimate_usd": str(current)},
                )
        return FootprintRefreshAccepted(read_id=made.id, created=made.created)

    async def add_brand(
        self, access: WorkspaceAccess, project_id: UUID, text: str, info: RequestInfo
    ) -> FootprintBrandRow:
        domain = normalize_brand(text)
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, None, with_rows=False)
            if domain == loaded.sets.own or domain in loaded.sets.competitors:
                raise BrandIsKnownError(
                    "The own site and the tracked competitors are listed already.",
                    kind="own" if domain == loaded.sets.own else "competitor",
                )
            existing = (
                await db.execute(
                    select(footprint_brands.c.id, footprint_brands.c.removed_at).where(
                        footprint_brands.c.workspace_id == access.workspace_id,
                        footprint_brands.c.project_id == project_id,
                        footprint_brands.c.domain == domain,
                    )
                )
            ).one_or_none()
            if existing is not None and existing.removed_at is None:
                raise DuplicateError("The site is already added.")
            try:
                async with db.begin_nested():
                    if existing is None:
                        await db.execute(
                            footprint_brands.insert().values(
                                workspace_id=access.workspace_id,
                                project_id=project_id,
                                domain=domain,
                                added_by=access.user_id,
                            )
                        )
                    else:
                        await db.execute(
                            update(footprint_brands)
                            .where(footprint_brands.c.id == existing.id)
                            .values(removed_at=None, added_by=access.user_id, created_at=func.now())
                        )
            except DBAPIError as failure:
                # The trigger counts the project's live brands under a lock: no race makes a sixth.
                if getattr(failure.orig, "sqlstate", None) == "23514":
                    raise BrandLimitError(
                        f"A project holds at most {ADDED_LIMIT} added sites.", limit=ADDED_LIMIT
                    ) from failure
                raise
            await audit.record(
                db,
                workspace_id=access.workspace_id,
                actor_id=access.user_id,
                action="footprint.brand_added",
                target_type="project",
                target_id=project_id,
                info=info,
                after={"brand": domain},
            )
        return FootprintBrandRow(
            domain=domain, kind="added", state="no_read", last_read_at=None, answers=None
        )

    async def remove_brand(
        self, access: WorkspaceAccess, project_id: UUID, text: str, info: RequestInfo
    ) -> None:
        """Hide an added brand. Its past reads stay for the cost history. Something that cannot
        be a site is a site that is not there: a 404, not a complaint about its shape."""
        try:
            domain = normalize_brand(text)
        except InvalidBrandError as failure:
            raise NotFoundError from failure
        async with self._transaction(access) as db:
            await self._load(db, access, project_id, None, with_rows=False)
            hidden = (
                await db.execute(
                    update(footprint_brands)
                    .where(
                        footprint_brands.c.workspace_id == access.workspace_id,
                        footprint_brands.c.project_id == project_id,
                        footprint_brands.c.domain == domain,
                        footprint_brands.c.removed_at.is_(None),
                    )
                    .values(removed_at=func.now())
                    .returning(footprint_brands.c.id)
                )
            ).first()
            if hidden is None:
                raise NotFoundError
            await audit.record(
                db,
                workspace_id=access.workspace_id,
                actor_id=access.user_id,
                action="footprint.brand_removed",
                target_type="project",
                target_id=project_id,
                info=info,
                before={"brand": domain},
            )


def normalize_brand(text: str) -> str:
    """A domain as the page keeps it: from a domain or an address, with scheme, `www.`, path and
    trailing dot dropped and lower case; a real host under a public suffix, never an address or
    a bare suffix."""
    try:
        host = normalize_host(text)
    except (UrlRejectedError, ValueError) as failure:
        raise InvalidBrandError("That is not a site address.") from failure
    if host.is_ip or not host.public_suffix or host.registrable_domain == host.public_suffix:
        raise InvalidBrandError("Name a site under a public suffix, such as example.com.")
    return host.name.removeprefix("www.")


def replace_rows(loaded: Loaded) -> Loaded:
    """The loaded project with `ready` stripped, for the state of a brand that has no read."""
    return Loaded(loaded.facts, loaded.sets, loaded.brand, None, False, None)


def _kind_of(domain: str, sets: BrandSets) -> BrandKind | None:
    if domain == sets.own:
        return "own"
    if domain in sets.competitors:
        return "competitor"
    if domain in sets.added:
        return "added"
    return None


def _markets_out(facts: ProjectFacts, rows: repository.ReadRows | None) -> list[FootprintMarketOut]:
    responses: dict[Platform, int | None] = {"google": None, "chat_gpt": None}
    if rows is not None:
        for total in rows.totals:
            responses[total.platform] = total.responses_in_market
    out: list[FootprintMarketOut] = []
    if facts.location_code is not None and facts.language_code is not None:
        out.append(
            FootprintMarketOut(
                platform="google",
                location_code=facts.location_code,
                language_code=facts.language_code,
                note=GOOGLE_NOTE,
                responses=responses["google"],
            )
        )
    out.append(
        FootprintMarketOut(
            platform="chat_gpt",
            location_code=CHATGPT_LOCATION,
            language_code=CHATGPT_LANGUAGE,
            note=CHATGPT_NOTE,
            responses=responses["chat_gpt"],
        )
    )
    return out


def _last_read(rows: repository.ReadRows) -> FootprintLastRead:
    return FootprintLastRead(
        id=rows.read.id,
        trigger="monthly" if rows.read.trigger == "monthly" else "manual",
        finished_at=rows.read.finished_at,
        cost_usd=rows.read.cost_usd,
        platforms=[
            FootprintPlatformCount(
                platform=t.platform,
                stored=t.answers_stored,
                total=t.answers_total,
                volume=t.volume_total,
            )
            for t in sorted(rows.totals, key=lambda t: t.platform != "google")
        ],
    )


def _page_out(row: rules.PageRow) -> FootprintPageRowOut:
    return FootprintPageRowOut(
        id=page_id(row.url),
        url=row.url,
        path=row.path,
        title=row.title,
        domain=row.domain,
        owner=row.owner,
        answers=row.answers,
        volume=row.volume,
        first_seen=row.first_seen,
        last_seen=row.last_seen,
        platforms=list(row.platforms),
    )


def _mix_out(m: rules.SourceMix) -> FootprintSourceMixOut:
    return FootprintSourceMixOut(
        own=m.counts[0],
        competitor=m.counts[1],
        third=m.counts[2],
        total=m.total,
        shares=None if m.shares is None else list(m.shares),
    )


def _prompt_out(answer: Answer, brand: Brand) -> FootprintPromptRowOut:
    """A prompt belongs to one platform, so its own modeled volume is shown under every scope."""
    own_pages: set[str] = set()
    for source in answer.sources:
        url = rules.normalize_page(source.url)
        if url is not None and rules.owner_of(url.split("/")[2], brand) == "own":
            own_pages.add(url)
    return FootprintPromptRowOut(
        id=UUID(answer.id),
        question=answer.question,
        platforms=[answer.platform],
        volume=answer.ai_search_volume,
        pages=len(own_pages),
        sources=len(answer.sources),
        fan_out=None if answer.fan_out is None else list(answer.fan_out),
        first_seen=answer.first_seen,
        last_seen=answer.last_seen,
    )
