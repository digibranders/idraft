"""Tracking keywords on Bing (Bing design, phase 2)."""

from __future__ import annotations

import uuid

import httpx

from idraft.api.resources import Resources
from tests.api.auth.support import Workspace, execute, fetch, fetchrow, make_workspace
from tests.api.conftest import AppFactory
from tests.api.entities.support import Caller, member, problem
from tests.api.keywords.support import (
    LOCATION,
    OTHER_LOCATION,
    errors,
    keyword_project,
    mark_bing,
    project_url,
    track,
    tracked_id,
)
from tests.conftest import PostgresServer


async def _owner(api: httpx.AsyncClient, pg: PostgresServer) -> tuple[Workspace, uuid.UUID, Caller]:
    resources: Resources = api._transport.app.state.resources  # type: ignore[attr-defined]
    workspace = await make_workspace(pg)
    owner = await member(resources, pg, workspace, "owner")
    return workspace, await keyword_project(pg, workspace), owner


async def _used(pg: PostgresServer, workspace: Workspace) -> int:
    rows = await fetch(
        pg,
        "SELECT count(*) AS n FROM seo.tracked_keywords WHERE workspace_id = $1",
        workspace.id,
    )
    used: int = rows[0]["n"]
    return used


async def test_bing_is_refused_while_switched_off(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=False) as api:
        workspace, project, owner = await _owner(api, migrated)
        refused = await track(api, workspace, project, owner, "managed soc", search_engine="bing")
        default = await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )

    assert problem(refused) == (422, "validation_failed")
    assert errors(refused) == [("search_engine", "search_engine_not_enabled")]
    assert default.status_code == 422


async def test_switching_bing_off_keeps_a_bing_default_from_blocking_google(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )
    async with client_for(bing_enabled=False) as api:
        resources: Resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        owner = await member(resources, migrated, workspace, "owner")
        made = await track(api, workspace, project, owner, "managed soc")

    assert made.status_code == 201, made.text
    assert [row["search_engine"] for row in made.json()["data"]] == ["google"]


async def test_a_keyword_on_both_engines_is_two_rows_and_counts_twice(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )
        made = await track(api, workspace, project, owner, "managed soc", device="both")

    assert made.status_code == 201, made.text
    assert sorted((r["search_engine"], r["device"]) for r in made.json()["data"]) == [
        ("bing", "desktop"),
        ("bing", "mobile"),
        ("google", "desktop"),
        ("google", "mobile"),
    ]
    assert await _used(migrated, workspace) == 4


async def test_the_quota_counts_each_engine_row(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await execute(
            migrated,
            "INSERT INTO core.workspace_quotas (workspace_id, max_tracked_keywords) VALUES ($1, 1)",
            workspace.id,
        )
        await tracked_id(api, workspace, project, owner, "crm", search_engine="google")
        over = await track(api, workspace, project, owner, "crm", search_engine="bing")

    assert problem(over) == (422, "quota_exceeded")
    assert (over.json()["limit"], over.json()["used"], over.json()["requested"]) == (1, 1, 1)


async def test_bing_is_refused_where_bing_has_no_location_or_language(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    await execute(
        migrated,
        "DELETE FROM core.provider_location_map "
        "WHERE provider_code = 'dataforseo' AND location_id = $1",
        OTHER_LOCATION,
    )
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        place = await track(
            api, workspace, project, owner, "soc", search_engine="bing", location_id=OTHER_LOCATION
        )
        language = await track(
            api, workspace, project, owner, "soc", search_engine="bing", language_code="pt"
        )
        chinese = await track(
            api, workspace, project, owner, "soc", search_engine="bing", language_code="zh"
        )
        bulk = await api.post(
            project_url(workspace, project, "tracked-keywords", "bulk-create"),
            json={
                "items": [
                    {"keyword": "soc one", "search_engine": "bing"},
                    {"keyword": "soc two", "search_engine": "bing", "language_code": "zh"},
                ]
            },
            headers=owner.headers,
        )

    assert errors(place) == [("location_id", "location_not_on_bing")]
    assert errors(language) == [("language_code", "language_not_on_bing")]
    assert errors(chinese) == [("language_code", "language_not_on_bing")]
    data = bulk.json()["data"]
    assert len(data["created"]) == 1
    assert [(r["index"], r["code"]) for r in data["rejected"]] == [(1, "language_not_on_bing")]


async def test_a_request_for_both_engines_that_bing_cannot_check_is_refused_whole(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    await execute(
        migrated,
        "DELETE FROM core.provider_location_map "
        "WHERE provider_code = 'dataforseo' AND location_id = $1",
        OTHER_LOCATION,
    )
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )
        refused = await track(api, workspace, project, owner, "soc", location_id=OTHER_LOCATION)

    assert errors(refused) == [("location_id", "location_not_on_bing")]
    assert await _used(migrated, workspace) == 0


async def test_a_bing_keywords_events_are_listed_when_it_is_named(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    """Made through the API, a Bing keyword's rank events are listed by its id with no search
    engine filter (phase 1 locked the same for a row written by SQL)."""
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        bing_id = await tracked_id(
            api, workspace, project, owner, "managed soc", search_engine="bing"
        )
        entity = await fetchrow(
            migrated,
            "INSERT INTO core.entities (workspace_id, entity_type, canonical_name) "
            "VALUES ($1, 'brand', 'Own') RETURNING id",
            workspace.id,
        )
        event = await fetchrow(
            migrated,
            "INSERT INTO seo.rank_events (occurred_at, workspace_id, project_id, "
            "tracked_keyword_id, entity_id, event_type, from_rank, to_rank, serp_snapshot_id) "
            "VALUES (now(), $1, $2, $3, $4, 'rank_drop', 3, 20, 1) RETURNING id",
            workspace.id,
            project,
            uuid.UUID(bing_id),
            entity["id"],
        )
        listed = await api.get(
            project_url(workspace, project, "seo", "rank-events"),
            params={"filter[tracked_keyword_id]": bing_id},
            headers=owner.headers,
        )

    assert listed.status_code == 200, listed.text
    assert [e["rank_event_id"] for e in listed.json()["data"]] == [str(event["id"])]
