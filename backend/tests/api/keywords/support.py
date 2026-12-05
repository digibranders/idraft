"""Helpers for the keyword route tests."""

from __future__ import annotations

import uuid
from typing import Any

import httpx

from tests.api.auth.support import Workspace, execute, fetchrow
from tests.api.entities.support import Caller
from tests.conftest import PostgresServer

LOCATION = 2840
OTHER_LOCATION = 2826


async def ensure_locations(pg: PostgresServer) -> None:
    await execute(
        pg,
        "INSERT INTO core.locations (id, name, country_iso, location_type) VALUES "
        "($1, 'United States', 'US', 'Country'), ($2, 'United Kingdom', 'GB', 'Country') "
        "ON CONFLICT (id) DO UPDATE SET is_active = true",
        LOCATION,
        OTHER_LOCATION,
    )


async def keyword_project(pg: PostgresServer, workspace: Workspace) -> uuid.UUID:
    """A project whose defaults are the United States in English."""
    await ensure_locations(pg)
    row = await fetchrow(
        pg,
        "INSERT INTO core.projects (workspace_id, name, slug, default_location_id, "
        "default_language_code) VALUES ($1, 'Site', $2, $3, 'en') RETURNING id",
        workspace.id,
        f"p-{uuid.uuid4().hex[:12]}",
        LOCATION,
    )
    project_id: uuid.UUID = row["id"]
    return project_id


def project_url(workspace: Workspace, project_id: uuid.UUID, *parts: object) -> str:
    return "/".join([f"/api/v1/workspaces/{workspace.id}/projects/{project_id}", *map(str, parts)])


def keywords_url(workspace: Workspace, *parts: object) -> str:
    return "/".join([f"/api/v1/workspaces/{workspace.id}/keywords", *map(str, parts)])


async def track(
    api: httpx.AsyncClient,
    workspace: Workspace,
    project_id: uuid.UUID,
    caller: Caller,
    keyword: str,
    **body: Any,
) -> httpx.Response:
    return await api.post(
        project_url(workspace, project_id, "tracked-keywords"),
        json={"keyword": keyword, **body},
        headers=caller.headers,
    )


async def tracked_id(
    api: httpx.AsyncClient,
    workspace: Workspace,
    project_id: uuid.UUID,
    caller: Caller,
    keyword: str,
    **body: Any,
) -> str:
    response = await track(api, workspace, project_id, caller, keyword, **body)
    assert response.status_code == 201, response.text
    found: str = response.json()["data"][0]["tracked_keyword_id"]
    return found


def errors(response: httpx.Response) -> list[tuple[str, str]]:
    return [(error["path"], error["code"]) for error in response.json()["errors"]]


async def set_metrics(
    pg: PostgresServer,
    workspace: Workspace,
    tracked_keyword_id: str,
    *,
    search_volume: int | None,
    keyword_difficulty: int | None = None,
    cpc_usd: str | None = None,
) -> None:
    """Current Labs metrics for the tracked keyword's keyword, location and language."""
    tracked = await fetchrow(
        pg,
        "SELECT keyword_id, location_id, language_code FROM seo.tracked_keywords WHERE id = $1",
        uuid.UUID(tracked_keyword_id),
    )
    snapshot = await fetchrow(
        pg,
        "INSERT INTO seo.keyword_metric_snapshots (workspace_id, keyword_id, location_id, "
        "language_code, source, fetched_at, search_volume, cpc_usd, keyword_difficulty, "
        "is_material_change) VALUES ($1, $2, $3, $4, 'dataforseo_labs', now(), $5, "
        "$6::numeric, $7, true) RETURNING id",
        workspace.id,
        tracked["keyword_id"],
        tracked["location_id"],
        tracked["language_code"],
        search_volume,
        cpc_usd,
        keyword_difficulty,
    )
    await execute(
        pg,
        "INSERT INTO seo.keyword_metrics_current (keyword_id, location_id, language_code, "
        "source, workspace_id, snapshot_id, search_volume, cpc_usd, keyword_difficulty, "
        "fetched_at) VALUES ($1, $2, $3, 'dataforseo_labs', $4, $5, $6, $7::numeric, $8, now())",
        tracked["keyword_id"],
        tracked["location_id"],
        tracked["language_code"],
        workspace.id,
        snapshot["id"],
        search_volume,
        cpc_usd,
        keyword_difficulty,
    )


async def group(
    pg: PostgresServer,
    workspace: Workspace,
    project_id: uuid.UUID,
    name: str,
    parent: str | None = None,
) -> str:
    row = await fetchrow(
        pg,
        "INSERT INTO seo.keyword_groups (workspace_id, project_id, parent_id, name, path) "
        "VALUES ($1, $2, $3, $4, $5) RETURNING id",
        workspace.id,
        project_id,
        None if parent is None else uuid.UUID(parent),
        name,
        name,
    )
    return str(row["id"])


async def vocabulary(pg: PostgresServer, workspace: Workspace, *, single: bool = False) -> str:
    row = await fetchrow(
        pg,
        "INSERT INTO core.taxonomy_vocabularies (workspace_id, kind, name, is_hierarchical, "
        "is_single_valued) VALUES ($1, 'topic', $2, true, $3) RETURNING id",
        workspace.id,
        f"Topics {uuid.uuid4().hex[:6]}",
        single,
    )
    return str(row["id"])


async def term(
    pg: PostgresServer,
    workspace: Workspace,
    vocabulary_id: str,
    slug: str,
    parent: str | None = None,
) -> str:
    path = slug
    if parent is not None:
        above = await fetchrow(
            pg, "SELECT path FROM core.taxonomy_terms WHERE id = $1", uuid.UUID(parent)
        )
        path = f"{above['path']}/{slug}"
    row = await fetchrow(
        pg,
        "INSERT INTO core.taxonomy_terms (workspace_id, vocabulary_id, parent_id, name, slug, "
        "path) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        workspace.id,
        uuid.UUID(vocabulary_id),
        None if parent is None else uuid.UUID(parent),
        slug,
        slug,
        path,
    )
    return str(row["id"])


async def bing_twin(
    pg: PostgresServer,
    project_id: uuid.UUID,
    text: str,
    *,
    rank: int | None = None,
    url_id: int | None = None,
) -> uuid.UUID:
    """A Bing tracked keyword beside the Google one of `text` in the project: same keyword,
    place, language, device and target, with a state row checked now at `rank` with the page
    `url_id`. The create API takes Google only until phase 2, so the row is written directly."""
    row = await fetchrow(
        pg,
        "WITH g AS (SELECT tk.* FROM seo.tracked_keywords tk "
        "JOIN seo.keywords k ON k.id = tk.keyword_id AND k.workspace_id = tk.workspace_id "
        "WHERE tk.project_id = $1 AND k.text = $2 AND tk.search_engine = 'google' "
        "AND tk.deleted_at IS NULL ORDER BY tk.device LIMIT 1), "
        "t AS (INSERT INTO seo.tracked_keywords (workspace_id, project_id, keyword_id, "
        "search_engine, location_id, language_code, device, os, depth_profile, target_url_id) "
        "SELECT workspace_id, project_id, keyword_id, 'bing', location_id, language_code, "
        "device, os, depth_profile, target_url_id FROM g "
        "RETURNING id, workspace_id, project_id) "
        "INSERT INTO seo.tracked_keyword_state (tracked_keyword_id, workspace_id, project_id, "
        "current_rank, current_url_id, last_observed_at) "
        "SELECT id, workspace_id, project_id, $3::smallint, $4::bigint, now() FROM t "
        "RETURNING tracked_keyword_id",
        project_id,
        text,
        rank,
        url_id,
    )
    assert row is not None, f"no Google tracked keyword {text!r} in the project"
    twin: uuid.UUID = row["tracked_keyword_id"]
    return twin


async def add_metrics(
    pg: PostgresServer,
    workspace_id: uuid.UUID,
    keyword_id: uuid.UUID,
    *,
    source: str,
    search_volume: int | None,
    location_id: int = LOCATION,
    language_code: str = "en",
) -> None:
    """A current metrics row of `source` for the keyword at the place. Phase 1 seeds
    `dataforseo_google_ads` where a Bing source will go: the CHECK on
    `seo.keyword_metric_snapshots.source` has no Bing value until phase 4."""
    snapshot = await fetchrow(
        pg,
        "INSERT INTO seo.keyword_metric_snapshots (workspace_id, keyword_id, location_id, "
        "language_code, source, fetched_at, search_volume, is_material_change) "
        "VALUES ($1, $2, $3, $4, $5, now(), $6, true) RETURNING id",
        workspace_id,
        keyword_id,
        location_id,
        language_code,
        source,
        search_volume,
    )
    await execute(
        pg,
        "INSERT INTO seo.keyword_metrics_current (keyword_id, location_id, language_code, "
        "source, workspace_id, snapshot_id, search_volume, fetched_at) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, now())",
        keyword_id,
        location_id,
        language_code,
        source,
        workspace_id,
        snapshot["id"],
        search_volume,
    )


async def mark_bing(pg: PostgresServer, *location_ids: int) -> None:
    """These locations as the Bing location pass leaves them: in the map, with `serp_bing`."""
    await ensure_locations(pg)
    for location_id in location_ids:
        await execute(
            pg,
            "INSERT INTO core.provider_location_map "
            "(provider_code, location_id, provider_value, supports) "
            "VALUES ('dataforseo', $1::integer, $1::integer::text, ARRAY['serp','serp_bing']) "
            "ON CONFLICT (provider_code, location_id) "
            "DO UPDATE SET supports = ARRAY['serp','serp_bing']",
            location_id,
        )
