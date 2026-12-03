"""The Site footprint page (WP-78): where AI answers cite the whole site. One load per request
(the project, its brands, the latest finished read of one brand and the rows behind it), then the
counting rules of `idraft.domain.footprint`, so a count and the rows behind it always agree.

The data is DataForSEO's own database of AI answers: Google AI Overview and ChatGPT only, a
modeled sample. Every number is for one brand (D-7) and one platform scope (D-8)."""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import ClassVar, Final, Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai import site_footprint_repository as repository
from idraft.api.pagination import OffsetPageInfo, OffsetParams
from idraft.api.problems import NotFoundError
from idraft.api.schemas.ai_site_footprint import (
    BrandKind,
    BrandList,
    BrandRef,
    BrandRow,
    Competition,
    CompetitorOut,
    CoverageRow,
    DemandBandOut,
    DomainOut,
    EngineChoice,
    FirstParty,
    FirstPartySource,
    FootprintOverview,
    FootprintState,
    LastRead,
    LastSeenMonthOut,
    MarketOut,
    MonthPoint,
    PageDetail,
    PageList,
    PageRowOut,
    PagesMeta,
    PageSort,
    PagesScope,
    PlatformChoice,
    PlatformCount,
    PromptDetail,
    PromptList,
    PromptRowOut,
    PromptSort,
    SectionOut,
    SourceMixOut,
    SourceOut,
    Strip,
)
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.collectors.footprint_runs import (
    CHATGPT_LANGUAGE,
    CHATGPT_LOCATION,
    BrandSets,
    FootprintSettings,
    ProjectFacts,
    brand_sets,
    estimate,
    project_facts,
)
from idraft.db.engine import workspace_transaction
from idraft.domain import footprint as rules
from idraft.domain.footprint import Answer, Brand, Platform, Scope
from idraft.providers.dataforseo.llm_mentions import Market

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
    CoverageRow(
        engine="AI Overview",
        sample="India and 93 more locations",
        search_console="Impressions, shared with AI Mode",
        bing=None,
        tracked="Yes",
    ),
    CoverageRow(
        engine="AI Mode",
        sample=None,
        search_console="Impressions, shared with AI Overview",
        bing=None,
        tracked="Yes",
    ),
    CoverageRow(
        engine="ChatGPT",
        sample="United States, English only",
        search_console=None,
        bing=None,
        tracked="Yes",
    ),
    CoverageRow(engine="Gemini", sample=None, search_console=None, bing=None, tracked="Yes"),
    CoverageRow(engine="Perplexity", sample=None, search_console=None, bing=None, tracked=None),
    CoverageRow(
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


class MarketSource(Protocol):
    """The markets the data source covers, or None when they cannot be known now."""

    async def markets(self) -> tuple[Market, ...] | None: ...


@dataclass(frozen=True, slots=True)
class FootprintQuery:
    brand: str | None
    platform: EngineChoice = "all"


@dataclass(frozen=True, slots=True)
class Loaded:
    facts: ProjectFacts
    sets: BrandSets
    brand: BrandRef
    rows: repository.ReadRows | None
    under_way: bool
    known_answers: int | None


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
    PROMPT_KEYS: ClassVar[dict[str, Callable[[PromptRowOut], int | str | float]]] = {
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
        settings: FootprintSettings | None = None,
    ) -> None:
        self._sessions = sessions
        self._enabled = enabled
        self._markets = markets
        self._settings = settings or FootprintSettings()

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
            return Loaded(facts, sets, BrandRef(domain="", kind="own"), None, False, None)
        kind = _kind_of(chosen, sets)
        if kind is None:
            raise NotFoundError
        rows = None
        known = None
        under_way = False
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
        return Loaded(facts, sets, BrandRef(domain=chosen, kind=kind), rows, under_way, known)

    async def _state(self, loaded: Loaded) -> tuple[FootprintState, str | None]:
        facts = loaded.facts
        if not self._enabled:
            return "disabled", "Site footprint reads are switched off on this installation."
        if not facts.enabled:
            return "disabled", "Site footprint is off for this project."
        if facts.own_domain is None or facts.location_code is None or facts.language_code is None:
            return "no_market", _REASON["no_market"]
        if self._markets is not None:
            markets = await self._markets.markets()
            if markets is not None and not any(
                m.location_code == facts.location_code
                and m.language_code == facts.language_code
                and "google" in m.platforms
                for m in markets
            ):
                return "market_unavailable", _REASON["market_unavailable"]
        if loaded.rows is not None:
            return "ready", None
        if loaded.under_way:
            return "reading", _REASON["reading"]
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
        scope = self._usable(state, query.platform)
        in_source = _scope_of(query.platform) is not None
        facts = loaded.facts
        rows = loaded.rows
        brand = Brand(loaded.brand.domain, frozenset())
        answers = self._answers(loaded)
        read_day = rows.read.finished_at.date() if rows is not None else None
        strip = mix = None
        monthly: list[MonthPoint] = []
        parts: list[SectionOut] = []
        bands: list[DemandBandOut] = []
        months: list[LastSeenMonthOut] = []
        if scope is not None and rows is not None and read_day is not None:
            brand = self._rules_of(loaded)
            s = rules.summary(answers, brand, scope, read_day=read_day)
            strip = Strip(
                answers=s.answers,
                volume=s.volume,
                volume_by_platform=s.volume_by,
                answers_by_platform=s.answers_by,
                pages=s.pages,
                top_share=s.top_share,
                other_domains=s.other_domains,
                seen_recently=s.recent,
            )
            m = rules.source_mix(answers, brand, scope)
            mix = SourceMixOut(
                own=m.counts[0],
                competitor=m.counts[1],
                third=m.counts[2],
                total=m.total,
                shares=None if m.shares is None else list(m.shares),
            )
            monthly = [
                MonthPoint(
                    year=p.year,
                    month=p.month,
                    platform=p.platform,
                    answers=p.answers,
                    volume=p.volume,
                )
                for p in rules.monthly(rows.history, scope)
            ]
            parts = [
                SectionOut(label=x.label, answers=x.answers, pages=x.pages)
                for x in rules.sections(answers, brand, scope)
            ]
            bands = [
                DemandBandOut(platform=b.platform, counts=list(b.counts))
                for b in rules.demand_bands(answers, scope)
            ]
            months = [
                LastSeenMonthOut(month=x.key, series=dict(x.series))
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
                PlatformChoice(
                    engine=choice,
                    in_source=data is not None,
                    reason=None if data is not None else NOT_IN_SOURCE,
                )
                for choice, data in DATA_OF.items()
            ],
            markets=_markets_out(facts, rows),
            estimate_usd=estimate(self._settings),
            last_read=None if rows is None else _last_read(rows),
            strip=strip,
            monthly=monthly,
            source_mix=mix,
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
    ) -> PageList:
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
        return PageList(
            data=[_page_out(r) for r in kept[page.offset : page.offset + page.limit]],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=len(kept)),
            meta=PagesMeta(
                scope=which,
                brand=loaded.brand,
                answers=0 if scope is None else len(rules.answers_in(self._answers(loaded), scope)),
            ),
        )

    async def page_detail(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery, ident: str
    ) -> PageDetail:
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
            _prompt_out(a, brand, scope)
            for a in rules.answers_in(self._answers(loaded), scope)
            if a.id in wanted
        ]
        prompts.sort(key=lambda p: (-(p.volume or 0), p.question.casefold()))
        return PageDetail(page=_page_out(row), prompts=prompts)

    async def prompts(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        query: FootprintQuery,
        *,
        q: str | None,
        sort: PromptSort,
        page: OffsetParams,
    ) -> PromptList:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        answers = [] if scope is None else rules.answers_in(self._answers(loaded), scope)
        brand = self._rules_of(loaded)
        needle = (q or "").strip().casefold()
        kept = [
            _prompt_out(a, brand, scope or "all", hide_volume=scope == "all")
            for a in answers
            if not needle or needle in a.question.casefold()
        ]
        kept.sort(key=lambda r: r.question.casefold())
        kept.sort(key=self.PROMPT_KEYS[sort.lstrip("-")], reverse=sort.startswith("-"))
        return PromptList(
            data=kept[page.offset : page.offset + page.limit],
            page=OffsetPageInfo(offset=page.offset, limit=page.limit, total=len(kept)),
            meta=PagesMeta(scope="own", brand=loaded.brand, answers=len(answers)),
        )

    async def prompt_detail(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery, answer_id: UUID
    ) -> PromptDetail:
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
                            SourceOut(
                                url=source.url,
                                title=source.title,
                                domain=host,
                                owner=rules.owner_of(host, brand),
                            )
                        )
                return PromptDetail(
                    prompt=_prompt_out(stored.answer, brand, scope, hide_volume=scope == "all"),
                    excerpt=stored.excerpt,
                    sources=sources,
                )
        raise NotFoundError

    # Competition, first party, brands.

    async def competition(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery
    ) -> Competition:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand)
        state, _ = await self._state(loaded)
        scope = self._usable(state, query.platform)
        if scope is None or loaded.rows is None:
            return Competition(brand=loaded.brand, competitors=[], co_domains=[])
        brand = self._rules_of(loaded)
        counts: dict[str, list[int]] = defaultdict(lambda: [0, 0])
        for row in loaded.rows.competitors:
            if scope == "all" or row.platform == scope:
                counts[row.domain][0] += row.answers
                counts[row.domain][1] += row.volume
        competitors = [
            CompetitorOut(
                domain=domain,
                owner=rules.owner_of(domain, brand) if domain != loaded.brand.domain else "own",
                answers=answers,
                volume=None if scope == "all" else volume,
            )
            for domain, (answers, volume) in counts.items()
        ]
        competitors.sort(key=lambda c: (-c.answers, c.domain))
        co = [
            DomainOut(domain=d.domain, owner=d.owner, answers=d.answers, volume=d.volume)
            for d in rules.co_domains(self._answers(loaded), brand, scope)
        ]
        return Competition(brand=loaded.brand, competitors=competitors, co_domains=co)

    async def first_party(
        self, access: WorkspaceAccess, project_id: UUID, query: FootprintQuery
    ) -> FirstParty:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, query.brand, with_rows=False)
        if loaded.brand.kind != "own":
            only = FirstPartySource(
                state="own_site_only",
                detail="Search Console and Bing report on the project's own site only.",
            )
            return FirstParty(brand=loaded.brand, search_console=only, bing=only)
        return FirstParty(
            brand=loaded.brand,
            search_console=FirstPartySource(
                state="not_available_through_api",
                detail="The generative AI report is in the Search Console product with an "
                "export; the Search Analytics API documents no way to read it (checked "
                "2026-12-03).",
            ),
            bing=FirstPartySource(
                state="unknown",
                detail="The Bing Webmaster API method list shows no AI Performance report; "
                "whether it is product only is not stated (checked 2026-12-03).",
            ),
        )

    async def brands(self, access: WorkspaceAccess, project_id: UUID) -> BrandList:
        async with self._transaction(access) as db:
            loaded = await self._load(db, access, project_id, None, with_rows=False)
            reads = await repository.brand_reads(db, access.workspace_id, project_id)
            added = await repository.added_count(db, access.workspace_id, project_id)
        state, _ = await self._state(replace_rows(loaded))
        rows: list[BrandRow] = []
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
                BrandRow(
                    domain=domain,
                    kind=kind,
                    state=brand_state,
                    last_read_at=None if read is None else read.last_read_at,
                    answers=None if read is None else read.answers,
                )
            )
        return BrandList(data=rows, added=added, limit=ADDED_LIMIT)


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


def _markets_out(facts: ProjectFacts, rows: repository.ReadRows | None) -> list[MarketOut]:
    responses: dict[Platform, int | None] = {"google": None, "chat_gpt": None}
    if rows is not None:
        for total in rows.totals:
            responses[total.platform] = total.responses_in_market
    out: list[MarketOut] = []
    if facts.location_code is not None and facts.language_code is not None:
        out.append(
            MarketOut(
                platform="google",
                location_code=facts.location_code,
                language_code=facts.language_code,
                note=GOOGLE_NOTE,
                responses=responses["google"],
            )
        )
    out.append(
        MarketOut(
            platform="chat_gpt",
            location_code=CHATGPT_LOCATION,
            language_code=CHATGPT_LANGUAGE,
            note=CHATGPT_NOTE,
            responses=responses["chat_gpt"],
        )
    )
    return out


def _last_read(rows: repository.ReadRows) -> LastRead:
    return LastRead(
        id=rows.read.id,
        trigger="monthly" if rows.read.trigger == "monthly" else "manual",
        finished_at=rows.read.finished_at,
        cost_usd=rows.read.cost_usd,
        platforms=[
            PlatformCount(
                platform=t.platform,
                stored=t.answers_stored,
                total=t.answers_total,
                volume=t.volume_total,
            )
            for t in sorted(rows.totals, key=lambda t: t.platform != "google")
        ],
    )


def _page_out(row: rules.PageRow) -> PageRowOut:
    return PageRowOut(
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


def _prompt_out(
    answer: Answer, brand: Brand, scope: Scope, *, hide_volume: bool = False
) -> PromptRowOut:
    own_pages: set[str] = set()
    for source in answer.sources:
        url = rules.normalize_page(source.url)
        if url is not None and rules.owner_of(url.split("/")[2], brand) == "own":
            own_pages.add(url)
    return PromptRowOut(
        id=UUID(answer.id),
        question=answer.question,
        platforms=[answer.platform],
        volume=None if hide_volume or scope == "all" else answer.ai_search_volume,
        pages=len(own_pages),
        sources=len(answer.sources),
        fan_out=None if answer.fan_out is None else list(answer.fan_out),
        first_seen=answer.first_seen,
        last_seen=answer.last_seen,
    )
