"""The Site footprint read service (WP-78 task 10), over the two real reads the design preview
was built from: the numbers of the preview's self-check come out of the service."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.site_footprint import FootprintQuery, SiteFootprintService, page_id
from idraft.api.pagination import OffsetParams
from idraft.api.problems import NotFoundError
from idraft.api.resources import Resources
from idraft.providers.dataforseo.llm_mentions import Market
from tests.api.ai.site_footprint_support import (
    ADDED,
    COMPETITOR,
    OWN,
    Markets,
    World,
    access_for,
    build_world,
    service_for,
)
from tests.api.auth.support import execute
from tests.api.keywords.support import keyword_project
from tests.conftest import PostgresServer

Sessions = async_sessionmaker[AsyncSession]
FIRST = OffsetParams(offset=0, limit=50)
GOOGLE = "google_ai_overview"
CHATGPT = "chatgpt_web"


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Sessions) -> World:
    return await build_world(migrated, worker_db)


@pytest.fixture
def service(resources: Resources) -> SiteFootprintService:
    return service_for(resources)


def _q(platform: Any = "all", brand: str | None = None) -> FootprintQuery:
    return FootprintQuery(brand=brand, platform=platform)


async def test_the_strip_equals_the_rows_of_the_prompts_for_the_same_platform(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    for platform, answers, volume in ((GOOGLE, 82, 108930), (CHATGPT, 12, 1645)):
        overview = await service.overview(access, world.project, _q(platform))
        prompts = await service.prompts(
            access, world.project, _q(platform), q=None, sort="-volume", page=FIRST
        )
        assert overview.state == "ready"
        assert overview.strip is not None
        assert (overview.strip.answers, overview.strip.volume) == (answers, volume)
        assert prompts.page.total == overview.strip.answers
        assert sum(p.volume or 0 for p in prompts.data) <= volume
    google = await service.overview(access, world.project, _q(GOOGLE))
    assert google.strip is not None
    assert google.strip.pages == 19
    pages = await service.pages(
        access, world.project, _q(GOOGLE), which="own", q=None, sort="-answers", page=FIRST
    )
    assert pages.page.total == google.strip.pages
    assert pages.data[0].answers == 20


async def test_all_platforms_add_answers_and_never_add_volume_across_platforms(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    overview = await service.overview(access, world.project, _q("all"))
    assert overview.strip is not None
    assert overview.strip.answers == 94
    assert overview.strip.volume is None
    assert overview.strip.volume_by_platform == {"google": 108930, "chat_gpt": 1645}
    assert overview.strip.answers_by_platform == {"google": 82, "chat_gpt": 12}
    assert all(point.volume is None for point in overview.monthly)
    by_platform = overview.source_mix_by_platform
    assert overview.source_mix is not None
    assert by_platform is not None
    assert set(by_platform) == {"google", "chat_gpt"}
    assert sum(m.own for m in by_platform.values()) == overview.source_mix.own
    assert sum(m.total for m in by_platform.values()) == overview.source_mix.total
    shares = {k: (m.shares or (0.0,))[0] for k, m in by_platform.items()}
    assert (round(shares["google"] * 100), round(shares["chat_gpt"] * 100)) == (12, 20)
    one = await service.overview(access, world.project, _q(GOOGLE))
    assert one.source_mix_by_platform is None
    assert {b.platform for b in overview.demand_bands} == {"google", "chat_gpt"}
    pages = await service.pages(
        access, world.project, _q("all"), which="own", q=None, sort="-answers", page=FIRST
    )
    assert pages.page.total == 26
    assert all(row.volume is None and row.platforms for row in pages.data)
    other = await service.pages(
        access, world.project, _q("all"), which="cited-with", q=None, sort="-answers", page=FIRST
    )
    assert pages.meta.other_total == other.page.total
    assert other.meta.other_total == pages.page.total
    searched = await service.pages(
        access, world.project, _q("all"), which="own", q="zzzz-none", sort="-answers", page=FIRST
    )
    assert (searched.page.total, searched.meta.other_total) == (0, other.page.total)
    prompts = await service.prompts(
        access, world.project, _q("all"), q=None, sort="-last_seen", page=FIRST
    )
    # A prompt belongs to one platform, so under `all` it keeps its own volume and its platform.
    assert all(len(row.platforms) == 1 and row.volume is not None for row in prompts.data)
    google_only = await service.prompts(
        access, world.project, _q(GOOGLE), q=None, sort="-last_seen", page=FIRST
    )
    own = {row.id: row.volume for row in google_only.data}
    assert all(own[row.id] == row.volume for row in prompts.data if row.id in own)
    detail = await service.prompt_detail(access, world.project, _q("all"), prompts.data[0].id)
    assert (detail.prompt.volume, detail.prompt.platforms) == (
        prompts.data[0].volume,
        prompts.data[0].platforms,
    )


async def test_gemini_and_google_ai_mode_are_not_in_the_source_and_carry_no_numbers(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    for choice in ("gemini_web", "google_ai_mode"):
        overview = await service.overview(access, world.project, _q(choice))
        assert (overview.in_source, overview.strip, overview.monthly) == (False, None, [])
        assert overview.in_source_reason
        prompts = await service.prompts(
            access, world.project, _q(choice), q=None, sort="-volume", page=FIRST
        )
        assert prompts.page.total == 0
    choices = {c.engine: c.in_source for c in overview.platforms}
    assert choices == {
        "all": True,
        "chatgpt_web": True,
        "google_ai_overview": True,
        "gemini_web": False,
        "google_ai_mode": False,
    }


async def test_one_brands_rows_never_reach_another(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    own = await service.overview(access, world.project, _q("all"))
    added = await service.overview(access, world.project, _q("all", ADDED))
    assert (own.brand.domain, own.brand.kind) == (OWN, "own")
    assert (added.brand.domain, added.brand.kind) == (ADDED, "added")
    assert added.strip is not None
    assert added.strip.answers_by_platform == {"google": 9, "chat_gpt": 4}
    assert added.strip.volume_by_platform == {"google": 7710, "chat_gpt": 17}
    for brand, needle in ((None, OWN), (ADDED, ADDED)):
        pages = await service.pages(
            access, world.project, _q("all", brand), which="own", q=None, sort="page", page=FIRST
        )
        assert pages.data
        assert all(needle in row.url for row in pages.data)
    # The added brand's read has no competitor counts, the own site's has.
    assert (await service.competition(access, world.project, _q("all", ADDED))).competitors == []
    assert (await service.competition(access, world.project, _q("all"))).competitors


async def test_a_brand_the_project_does_not_hold_is_not_found(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    with pytest.raises(NotFoundError):
        await service.overview(access, world.project, _q("all", "stranger.org"))
    with pytest.raises(NotFoundError):
        await service.pages(
            access,
            world.project,
            _q("all", "stranger.org"),
            which="own",
            q=None,
            sort="page",
            page=FIRST,
        )
    # Another workspace's project is not found either.
    other = access_for(world.workspace)
    with pytest.raises(NotFoundError):
        await service.overview(other, uuid.uuid4(), _q())


async def test_a_project_with_no_read_has_no_numbers_and_says_so(
    migrated: PostgresServer,
    worker_db: Sessions,
    service: SiteFootprintService,
) -> None:
    world = await build_world(migrated, worker_db, read=False)
    access = access_for(world.workspace)
    overview = await service.overview(access, world.project, _q())
    assert overview.state == "no_read"
    assert overview.state_reason
    assert (overview.strip, overview.last_read, overview.monthly, overview.sections) == (
        None,
        None,
        [],
        [],
    )
    assert str(overview.estimate_usd) == "1.632"
    assert (
        await service.pages(
            access, world.project, _q(), which="own", q=None, sort="-answers", page=FIRST
        )
    ).page.total == 0


async def test_a_tracked_competitor_with_no_read_shows_the_count_already_stored(
    migrated: PostgresServer,
    worker_db: Sessions,
    service: SiteFootprintService,
) -> None:
    world = await build_world(migrated, worker_db)
    access = access_for(world.workspace)
    rival = await service.overview(access, world.project, _q("all", COMPETITOR))
    assert (rival.brand.kind, rival.state) == ("competitor", "no_read")
    assert rival.known_answers == 43
    assert rival.strip is None


async def test_a_disabled_project_says_so_and_a_stopped_installation_keeps_its_data(
    world: World, resources: Resources, migrated: PostgresServer
) -> None:
    access = access_for(world.workspace)
    # The installation stops reading: what was read stays readable.
    stopped = service_for(resources, enabled=False)
    kept = await stopped.overview(access, world.project, _q())
    assert kept.state == "ready"
    assert kept.strip is not None
    await execute(migrated, "UPDATE core.projects SET settings = '{}' WHERE id = $1", world.project)
    on = service_for(resources)
    project_off = await on.overview(access, world.project, _q())
    assert (project_off.state, project_off.strip) == ("disabled", None)
    assert "project" in (project_off.state_reason or "")
    prompts = await on.prompts(access, world.project, _q(), q=None, sort="-volume", page=FIRST)
    assert prompts.data == []


async def test_an_installation_that_does_not_read_says_so_when_there_is_nothing_to_show(
    migrated: PostgresServer, worker_db: Sessions, resources: Resources
) -> None:
    world = await build_world(migrated, worker_db, read=False)
    off = service_for(resources, enabled=False)
    overview = await off.overview(access_for(world.workspace), world.project, _q())
    assert (overview.state, overview.strip) == ("disabled", None)
    assert "installation" in (overview.state_reason or "")


async def test_a_project_with_no_market_has_no_numbers(
    world: World, service: SiteFootprintService, migrated: PostgresServer
) -> None:
    await execute(
        migrated, "UPDATE core.projects SET default_location_id = NULL WHERE id = $1", world.project
    )
    overview = await service.overview(access_for(world.workspace), world.project, _q())
    assert (overview.state, overview.strip) == ("no_market", None)


async def test_a_market_the_source_has_no_data_for_is_market_unavailable_with_the_reason(
    world: World, resources: Resources
) -> None:
    access = access_for(world.workspace)
    has_it = Markets((Market(2840, "United States", "en", ("google", "chat_gpt"), 1),))
    lacks_it = Markets((Market(2840, "United States", "es", ("google",), 1),))
    ok = await service_for(resources, markets=has_it).overview(access, world.project, _q())
    assert ok.state == "ready"
    gone = await service_for(resources, markets=lacks_it).overview(access, world.project, _q())
    assert (gone.state, gone.strip) == ("market_unavailable", None)
    assert gone.state_reason
    # When the markets cannot be known, the read's own check decides and the page does not guess.
    unknown = await service_for(resources, markets=Markets(None)).overview(
        access, world.project, _q()
    )
    assert unknown.state == "ready"


async def test_pages_sort_search_and_page_on_the_server(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    q = _q(GOOGLE)
    everything = await service.pages(
        access, world.project, q, which="own", q=None, sort="-answers", page=FIRST
    )
    assert [p.answers for p in everything.data] == sorted(
        (p.answers for p in everything.data), reverse=True
    )
    second = await service.pages(
        access,
        world.project,
        q,
        which="own",
        q=None,
        sort="-answers",
        page=OffsetParams(offset=5, limit=5),
    )
    assert [p.id for p in second.data] == [p.id for p in everything.data[5:10]]
    assert second.page.total == 19
    by_page = await service.pages(
        access, world.project, q, which="own", q=None, sort="page", page=FIRST
    )
    assert [p.url for p in by_page.data] == sorted(p.url for p in by_page.data)
    found = await service.pages(
        access, world.project, q, which="own", q="CYBER-LAW", sort="-answers", page=FIRST
    )
    assert 0 < found.page.total < 19
    assert all("cyber-law" in (p.url + p.title).casefold() for p in found.data)
    field = await service.pages(
        access, world.project, q, which="cited-with", q=None, sort="-answers", page=FIRST
    )
    assert field.page.total > 19
    assert {p.owner for p in field.data} <= {"own", "competitor", "third"}
    assert all(p.owner != "own" for p in field.data)


async def test_prompts_sort_search_page_and_carry_fan_out_for_chatgpt(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    google = await service.prompts(
        access, world.project, _q(GOOGLE), q=None, sort="-volume", page=FIRST
    )
    assert google.page.total == 82
    assert google.data[0].question == "cyber act 2000"
    assert google.data[0].volume == 33100
    assert [p.volume for p in google.data] == sorted(
        (p.volume or 0 for p in google.data), reverse=True
    )
    assert all(p.fan_out is None for p in google.data)
    found = await service.prompts(
        access, world.project, _q(GOOGLE), q="CYBER ACT", sort="prompt", page=FIRST
    )
    assert found.page.total >= 1
    assert all("cyber act" in p.question.casefold() for p in found.data)
    chat = await service.prompts(
        access, world.project, _q(CHATGPT), q=None, sort="-last_seen", page=FIRST
    )
    assert chat.page.total == 12
    assert all(p.platforms == ["chat_gpt"] for p in chat.data)


async def test_the_drawers_show_the_prompts_of_a_page_and_the_sources_of_an_answer(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    q = _q(GOOGLE)
    pages = await service.pages(
        access, world.project, q, which="own", q=None, sort="-answers", page=FIRST
    )
    top = pages.data[0]
    detail = await service.page_detail(access, world.project, q, top.id)
    assert (detail.page.url, len(detail.prompts)) == (top.url, top.answers)
    assert page_id(top.url) == top.id
    with pytest.raises(NotFoundError):
        await service.page_detail(access, world.project, q, "0" * 16)
    answer = detail.prompts[0]
    prompt = await service.prompt_detail(access, world.project, q, answer.id)
    assert prompt.prompt.id == answer.id
    assert prompt.excerpt
    owners = {s.owner for s in prompt.sources}
    assert "own" in owners
    assert all((s.owner == "own") == (OWN in s.domain) for s in prompt.sources)
    with pytest.raises(NotFoundError):
        await service.prompt_detail(access, world.project, q, uuid.uuid4())
    # A platform the answer is not in does not show it.
    with pytest.raises(NotFoundError):
        await service.prompt_detail(access, world.project, _q(CHATGPT), answer.id)


async def test_the_competition_lists_tracked_competitors_with_their_counts(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    google = await service.competition(access, world.project, _q(GOOGLE))
    assert [(c.domain, c.answers, c.volume) for c in google.competitors][:2] == [
        (OWN, 82, 108930),
        (COMPETITOR, 43, 23230),
    ]
    assert google.competitors[0].owner == "own"
    assert google.competitors[1].owner == "competitor"
    assert google.co_domains
    everything = await service.competition(access, world.project, _q("all"))
    assert all(c.volume is None for c in everything.competitors)
    chat = await service.competition(access, world.project, _q(CHATGPT))
    assert chat.competitors == []


async def test_the_first_party_outcome_is_recorded_and_only_the_own_site_has_one(
    world: World, service: SiteFootprintService
) -> None:
    access = access_for(world.workspace)
    own = await service.first_party(access, world.project, _q())
    assert (own.search_console.state, own.bing.state) == ("not_available_through_api", "unknown")
    other = await service.first_party(access, world.project, _q("all", ADDED))
    assert (other.search_console.state, other.bing.state) == ("own_site_only", "own_site_only")


async def test_the_brand_list_has_the_own_site_competitors_and_added_brands(
    world: World, service: SiteFootprintService
) -> None:
    listing = await service.brands(access_for(world.workspace), world.project)
    assert [(b.domain, b.kind, b.state) for b in listing.data] == [
        (OWN, "own", "ready"),
        (COMPETITOR, "competitor", "no_read"),
        ("rival.com", "competitor", "no_read"),
        (ADDED, "added", "ready"),
    ]
    assert (listing.added, listing.limit) == (1, 5)
    own = listing.data[0]
    assert own.answers == 94
    assert listing.data[1].answers is None


async def test_the_overview_always_carries_the_denominators_and_the_coverage(
    world: World, service: SiteFootprintService
) -> None:
    overview = await service.overview(access_for(world.workspace), world.project, _q())
    assert overview.last_read is not None
    assert [(p.platform, p.stored, p.total) for p in overview.last_read.platforms] == [
        ("google", 82, 82),
        ("chat_gpt", 12, 12),
    ]
    assert {m.platform for m in overview.markets} == {"google", "chat_gpt"}
    assert overview.source_mix is not None
    assert overview.source_mix.total > 0
    assert overview.sections
    assert overview.last_seen_months
    assert [row.engine for row in overview.coverage][:3] == ["AI Overview", "AI Mode", "ChatGPT"]
    assert overview.coverage[4].tracked is None


async def test_a_read_under_way_without_a_finished_one_is_reading(
    migrated: PostgresServer,
    worker_db: Sessions,
    service: SiteFootprintService,
) -> None:
    world = await build_world(migrated, worker_db, read=False)
    await execute(
        migrated,
        "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
        "location_code, language_code, estimate_usd) "
        "VALUES ($1, $2, 'manual', 'queued', $3, 2840, 'en', 1)",
        world.workspace.id,
        world.project,
        OWN,
    )
    overview = await service.overview(access_for(world.workspace), world.project, _q())
    assert overview.state == "reading"


async def test_a_failed_read_is_shown_with_a_reason_until_a_newer_read_replaces_it(
    migrated: PostgresServer,
    worker_db: Sessions,
    service: SiteFootprintService,
) -> None:
    world = await build_world(migrated, worker_db, read=False)
    access = access_for(world.workspace)
    await execute(
        migrated,
        "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
        "location_code, language_code, estimate_usd, failure_kind, finished_at) "
        "VALUES ($1, $2, 'manual', 'failed', $3, 2356, 'en', 1, 'invalid_request', now())",
        world.workspace.id,
        world.project,
        OWN,
    )
    overview = await service.overview(access, world.project, _q())
    assert overview.state == "no_read"
    assert overview.failed_read is not None
    assert overview.failed_read.kind == "invalid_request"
    assert overview.failed_read.cost_usd is None
    assert overview.failed_read.reason == (
        "The data source rejected the request. Nothing was charged."
    )
    assert overview.state_reason == overview.failed_read.reason
    # A read someone asks for next hides it, so the page says "reading", not "failed".
    await execute(
        migrated,
        "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
        "location_code, language_code, estimate_usd) "
        "VALUES ($1, $2, 'manual', 'queued', $3, 2356, 'en', 1)",
        world.workspace.id,
        world.project,
        OWN,
    )
    again = await service.overview(access, world.project, _q())
    assert (again.state, again.failed_read) == ("reading", None)


async def test_another_workspaces_project_is_not_found(
    world: World, service: SiteFootprintService, migrated: PostgresServer
) -> None:
    from tests.api.auth.support import make_workspace

    stranger = await make_workspace(migrated)
    foreign = await keyword_project(migrated, stranger)
    with pytest.raises(NotFoundError):
        await service.overview(access_for(world.workspace), foreign, _q())
    with pytest.raises(NotFoundError):
        await service.overview(access_for(stranger), world.project, _q())
