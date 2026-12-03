"""The Site footprint routes (WP-78 task 11): access, brands, the refresh and its spend guards,
with the two real reads of the design preview behind them."""

from __future__ import annotations

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.resources import Resources
from tests.api.ai.site_footprint_support import ADDED, COMPETITOR, OWN, World, build_world
from tests.api.auth.support import execute, fetch, make_workspace
from tests.api.conftest import AppFactory
from tests.api.entities.support import member, problem
from tests.api.keywords.support import project_url
from tests.conftest import PostgresServer
from tests.providers.dataforseo.support import fixture

Sessions = async_sessionmaker[AsyncSession]
BASE = "ai/site-footprint"


def url(world: World, *parts: str) -> str:
    return project_url(world.workspace, world.project, BASE, *parts)


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Sessions) -> World:
    return await build_world(migrated, worker_db)


class Provider:
    """DataForSEO as the API's refresh sees it: only the free locations call is answered, and
    anything else is counted and refused."""

    def __init__(self) -> None:
        self.paths: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.paths.append(request.url.path)
        if request.url.path.endswith("/locations_and_languages"):
            return httpx.Response(200, json=fixture("llm_mentions/locations_and_languages"))
        return httpx.Response(500, json={"status_code": 50000, "status_message": "no"})


async def test_the_reads_answer_with_the_captured_numbers(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    viewer = await member(resources, migrated, world.workspace, "viewer")
    headers = viewer.headers

    overview = await api.get(url(world), params={"platform": "google_ai_overview"}, headers=headers)
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert (body["state"], body["brand"]) == ("ready", {"domain": OWN, "kind": "own"})
    assert (body["strip"]["answers"], body["strip"]["volume"], body["strip"]["pages"]) == (
        82,
        108930,
        19,
    )

    pages = await api.get(
        url(world, "pages"),
        params={"platform": "google_ai_overview", "limit": 5, "sort": "-answers"},
        headers=headers,
    )
    assert pages.status_code == 200
    assert (pages.json()["page"]["total"], pages.json()["data"][0]["answers"]) == (19, 20)
    page_id = pages.json()["data"][0]["id"]
    detail = await api.get(
        url(world, "pages", page_id), params={"platform": "google_ai_overview"}, headers=headers
    )
    assert (detail.status_code, len(detail.json()["prompts"])) == (200, 20)

    prompts = await api.get(
        url(world, "prompts"),
        params={"platform": "chatgpt_web", "limit": 3},
        headers=headers,
    )
    assert (prompts.status_code, prompts.json()["page"]["total"]) == (200, 12)
    answer_id = prompts.json()["data"][0]["id"]
    drawer = await api.get(
        url(world, "prompts", answer_id), params={"platform": "chatgpt_web"}, headers=headers
    )
    assert drawer.status_code == 200
    assert drawer.json()["excerpt"]

    competition = await api.get(
        url(world, "competition"), params={"platform": "google_ai_overview"}, headers=headers
    )
    assert competition.json()["competitors"][1]["domain"] == COMPETITOR

    first_party = await api.get(url(world, "first-party"), headers=headers)
    assert first_party.json()["search_console"]["state"] == "not_available_through_api"

    brands = await api.get(url(world, "brands"), headers=headers)
    assert [b["domain"] for b in brands.json()["data"]] == [OWN, COMPETITOR, "rival.com", ADDED]

    other = await api.get(url(world), params={"brand": ADDED}, headers=headers)
    assert other.json()["strip"]["answers"] == 13
    stranger = await api.get(url(world), params={"brand": "stranger.org"}, headers=headers)
    assert problem(stranger) == (404, "not_found")


async def test_an_unknown_parameter_and_a_long_search_are_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    viewer = await member(resources, migrated, world.workspace, "viewer")
    unknown = await api.get(url(world), params={"colour": "blue"}, headers=viewer.headers)
    long_search = await api.get(
        url(world, "pages"), params={"q": "x" * 201}, headers=viewer.headers
    )
    bad_platform = await api.get(url(world), params={"platform": "bing"}, headers=viewer.headers)
    unknown_page = await api.get(url(world, "pages", "not-a-page"), headers=viewer.headers)
    assert problem(unknown) == (422, "validation_failed")
    assert problem(long_search) == (422, "validation_failed")
    assert problem(bad_platform) == (422, "validation_failed")
    assert problem(unknown_page) == (404, "not_found")


ROUTES = [
    ("GET", ""),
    ("GET", "pages"),
    ("GET", "prompts"),
    ("GET", "competition"),
    ("GET", "first-party"),
    ("GET", "brands"),
    ("GET", "refresh-estimate"),
]


@pytest.mark.parametrize(("method", "path"), ROUTES)
async def test_a_member_of_another_workspace_gets_404_on_every_read(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    world: World,
    method: str,
    path: str,
) -> None:
    stranger = await member(resources, migrated, await make_workspace(migrated), "owner")
    response = await api.request(
        method, url(world, *([path] if path else [])), headers=stranger.headers
    )
    assert problem(response) == (404, "not_found")


async def test_a_viewer_cannot_ask_for_a_read_or_add_or_remove_a_site(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    viewer = await member(resources, migrated, world.workspace, "viewer")
    refresh = await api.post(
        url(world, "refresh"), json={"confirm_estimate_usd": "1.632"}, headers=viewer.headers
    )
    estimate = await api.get(url(world, "refresh-estimate"), headers=viewer.headers)
    add = await api.post(
        url(world, "brands"), json={"domain": "new.example.com"}, headers=viewer.headers
    )
    remove = await api.delete(
        url(world, "brands"), params={"domain": ADDED}, headers=viewer.headers
    )
    assert [r.status_code for r in (refresh, estimate, add, remove)] == [403, 403, 403, 403]
    rows = await fetch(migrated, "SELECT 1 FROM ai.footprint_brands WHERE removed_at IS NOT NULL")
    assert rows == []


async def test_an_added_site_is_normalised_and_listed_and_the_sixth_is_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    owner = await member(resources, migrated, world.workspace, "owner")
    added = await api.post(
        url(world, "brands"),
        json={"domain": "https://www.Example.com/a?x=1"},
        headers=owner.headers,
    )
    assert added.status_code == 201, added.text
    assert added.json()["domain"] == "example.com"
    for name in ("b", "c", "d"):
        ok = await api.post(
            url(world, "brands"), json={"domain": f"{name}.example.org"}, headers=owner.headers
        )
        assert ok.status_code == 201
    # cleanstart.com, example.com, b, c and d are the five.
    sixth = await api.post(
        url(world, "brands"), json={"domain": "six.example.org"}, headers=owner.headers
    )
    assert problem(sixth) == (409, "brand_limit_reached")
    listed = await api.get(url(world, "brands"), headers=owner.headers)
    assert (listed.json()["added"], listed.json()["limit"]) == (5, 5)
    # Removing one makes room, and the same site can be added again.
    removed = await api.delete(
        url(world, "brands"), params={"domain": "WWW.example.com"}, headers=owner.headers
    )
    assert removed.status_code == 204
    assert (
        await api.post(
            url(world, "brands"), json={"domain": "six.example.org"}, headers=owner.headers
        )
    ).status_code == 201
    again = await api.post(
        url(world, "brands"), json={"domain": "example.com"}, headers=owner.headers
    )
    assert problem(again) == (409, "brand_limit_reached")
    gone = await api.delete(
        url(world, "brands"), params={"domain": "never.example.org"}, headers=owner.headers
    )
    assert problem(gone) == (404, "not_found")
    audited = await fetch(
        migrated,
        "SELECT action FROM ops.audit_logs WHERE workspace_id = $1 AND action LIKE 'footprint.%'",
        world.workspace.id,
    )
    assert {r["action"] for r in audited} == {"footprint.brand_added", "footprint.brand_removed"}


@pytest.mark.parametrize(
    ("domain", "code"),
    [
        (OWN, "brand_already_listed"),
        ("https://www.eventussecurity.com/blog", "brand_already_listed"),
        (COMPETITOR, "brand_already_listed"),
        (ADDED, "duplicate"),
        ("localhost", "invalid_brand"),
        ("192.168.0.1", "invalid_brand"),
        ("co.uk", "invalid_brand"),
        ("not a domain", "invalid_brand"),
    ],
)
async def test_a_site_that_is_listed_or_cannot_be_read_is_a_problem(
    api: httpx.AsyncClient,
    resources: Resources,
    migrated: PostgresServer,
    world: World,
    domain: str,
    code: str,
) -> None:
    owner = await member(resources, migrated, world.workspace, "owner")
    response = await api.post(url(world, "brands"), json={"domain": domain}, headers=owner.headers)
    assert response.status_code in (409, 422)
    assert response.json()["code"] == code


async def test_the_estimate_without_an_account_says_no_read_can_start(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    analyst = await member(resources, migrated, world.workspace, "analyst")
    estimate = await api.get(url(world, "refresh-estimate"), headers=analyst.headers)
    assert estimate.status_code == 200
    assert (estimate.json()["estimate_usd"], estimate.json()["blocked"]) == ("1.632", "no_provider")
    refused = await api.post(
        url(world, "refresh"), json={"confirm_estimate_usd": "1.632"}, headers=analyst.headers
    )
    assert problem(refused) == (409, "footprint_unavailable")
    assert refused.json()["reason"] == "no_provider"


async def test_a_refresh_confirms_the_estimate_queues_one_read_and_bills_nothing(
    client_for: AppFactory, migrated: PostgresServer, worker_db: Sessions
) -> None:
    world = await build_world(migrated, worker_db)
    provider = Provider()
    async with client_for(
        http_transport=httpx.MockTransport(provider),
        footprint_enabled=True,
        dataforseo_login=SecretStr("owner@example.com"),
        dataforseo_password=SecretStr("password"),
    ) as api:
        resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        analyst = await member(resources, migrated, world.workspace, "analyst")
        headers = analyst.headers

        estimate = await api.get(url(world, "refresh-estimate"), headers=headers)
        assert (estimate.json()["estimate_usd"], estimate.json()["blocked"]) == ("1.632", None)

        stale = await api.post(
            url(world, "refresh"), json={"confirm_estimate_usd": "0.50"}, headers=headers
        )
        assert problem(stale) == (409, "estimate_changed")
        assert stale.json()["estimate_usd"] == "1.632"

        stranger = await api.post(
            url(world, "refresh"),
            json={"brand": "stranger.org", "confirm_estimate_usd": "1.632"},
            headers=headers,
        )
        assert problem(stranger) == (404, "not_found")

        first = await api.post(
            url(world, "refresh"), json={"confirm_estimate_usd": "1.632"}, headers=headers
        )
        second = await api.post(
            url(world, "refresh"), json={"confirm_estimate_usd": "1.632"}, headers=headers
        )
        other = await api.post(
            url(world, "refresh"),
            json={"brand": ADDED, "confirm_estimate_usd": "1.632"},
            headers=headers,
        )

    assert (first.status_code, first.json()["created"]) == (202, True)
    assert (second.status_code, second.json()["created"]) == (202, False)
    assert second.json()["read_id"] == first.json()["read_id"]
    assert other.json()["created"] is True
    queued = await fetch(
        migrated,
        "SELECT site_domain, state, trigger FROM ai.footprint_reads WHERE state = 'queued' "
        "ORDER BY site_domain",
    )
    assert [(r["site_domain"], r["trigger"]) for r in queued] == [
        (ADDED, "manual"),
        (OWN, "manual"),
    ]
    # Only the free list of markets was asked of the provider: nothing paid went out.
    assert {p.rsplit("/", 1)[-1] for p in provider.paths} == {"locations_and_languages"}
    audited = await fetch(
        migrated,
        "SELECT count(*) AS n FROM ops.audit_logs WHERE action = 'footprint.read_requested'",
    )
    assert audited[0]["n"] == 2


async def test_a_closed_gate_is_a_problem_that_names_it(
    client_for: AppFactory, migrated: PostgresServer, worker_db: Sessions
) -> None:
    world = await build_world(migrated, worker_db)
    await execute(migrated, "UPDATE core.projects SET settings = '{}' WHERE id = $1", world.project)
    provider = Provider()
    async with client_for(
        http_transport=httpx.MockTransport(provider),
        footprint_enabled=True,
        dataforseo_login=SecretStr("owner@example.com"),
        dataforseo_password=SecretStr("password"),
    ) as api:
        resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        owner = await member(resources, migrated, world.workspace, "owner")
        refused = await api.post(
            url(world, "refresh"), json={"confirm_estimate_usd": "1.632"}, headers=owner.headers
        )
        estimate = await api.get(url(world, "refresh-estimate"), headers=owner.headers)
    assert problem(refused) == (409, "footprint_unavailable")
    assert refused.json()["reason"] == "project_off"
    assert estimate.json()["blocked"] == "project_off"
    assert provider.paths == []
    assert await fetch(migrated, "SELECT 1 FROM ai.footprint_reads WHERE state = 'queued'") == []


async def test_a_body_with_a_foreign_member_or_a_missing_amount_is_refused(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, world: World
) -> None:
    analyst = await member(resources, migrated, world.workspace, "analyst")
    for body in ({}, {"confirm_estimate_usd": "-1"}, {"confirm_estimate_usd": "1.6", "x": 1}):
        response = await api.post(url(world, "refresh"), json=body, headers=analyst.headers)
        assert problem(response) == (422, "validation_failed")
