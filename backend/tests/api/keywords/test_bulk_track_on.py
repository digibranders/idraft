"""Tracking chosen keywords on another search engine too (Bing design 5.3)."""

from __future__ import annotations

import uuid
from typing import Any

import httpx

from tests.api.auth.support import Workspace, execute, fetch
from tests.api.conftest import AppFactory
from tests.api.entities.support import Caller, problem
from tests.api.keywords.support import (
    LOCATION,
    OTHER_LOCATION,
    errors,
    group,
    mark_bing,
    project_url,
    term,
    tracked_id,
    vocabulary,
)
from tests.api.keywords.test_tracked_keywords_bing import _owner
from tests.conftest import PostgresServer

URL_PARTS = ("tracked-keywords", "bulk-track-on")


async def _track_on(
    api: httpx.AsyncClient,
    workspace: Workspace,
    project: uuid.UUID,
    owner: Caller,
    **body: Any,
) -> httpx.Response:
    return await api.post(
        project_url(workspace, project, *URL_PARTS), json=body, headers=owner.headers
    )


async def test_a_dry_run_counts_what_would_be_added_and_writes_nothing(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one", search_engine="google")
        b = await tracked_id(api, workspace, project, owner, "soc two", search_engine="google")
        await tracked_id(api, workspace, project, owner, "soc two", search_engine="bing")
        response = await _track_on(
            api, workspace, project, owner, ids=[a, b], search_engine="bing", dry_run=True
        )

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (
        data["matched"],
        data["would_add"],
        data["already_tracked"],
        data["added"],
        data["rejected"],
    ) == (2, 1, 1, [], [])
    assert data["used"] == 3
    rows = await fetch(
        migrated, "SELECT 1 FROM seo.tracked_keywords WHERE project_id = $1", project
    )
    assert len(rows) == 3


async def test_tracking_on_bing_copies_the_settings_groups_and_terms(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        group_id = await group(migrated, workspace, project, "SOC")
        term_id = await term(migrated, workspace, await vocabulary(migrated, workspace), "core")
        source = await tracked_id(
            api,
            workspace,
            project,
            owner,
            "soc one",
            search_engine="google",
            device="mobile",
            os="ios",
            depth_profile="standard",
            target_url="https://example.com/soc",
            intent="commercial",
            priority=2,
            group_ids=[group_id],
            term_ids=[term_id],
        )
        response = await _track_on(
            api, workspace, project, owner, ids=[source], search_engine="bing"
        )
        (added,) = response.json()["data"]["added"]
        got = await api.get(
            project_url(workspace, project, "tracked-keywords", added), headers=owner.headers
        )

    row = got.json()["data"]
    assert (
        row["search_engine"],
        row["device"],
        row["os"],
        row["depth_profile"],
        row["intent"],
        row["priority"],
    ) == ("bing", "mobile", "ios", "standard", "commercial", 2)
    assert row["target_url"]["canonical_url"] == "https://example.com/soc"
    assert [g["group_id"] for g in row["groups"]] == [group_id]
    assert [t["term_id"] for t in row["terms"]] == [term_id]


async def test_rows_bing_cannot_check_and_archived_rows_are_refused_one_by_one(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    await execute(
        migrated,
        "DELETE FROM core.provider_location_map WHERE provider_code = 'dataforseo' "
        "AND location_id = $1",
        OTHER_LOCATION,
    )
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        elsewhere = await tracked_id(
            api,
            workspace,
            project,
            owner,
            "soc one",
            search_engine="google",
            location_id=OTHER_LOCATION,
        )
        portuguese = await tracked_id(
            api, workspace, project, owner, "soc two", search_engine="google", language_code="pt"
        )
        archived = await tracked_id(
            api, workspace, project, owner, "soc three", search_engine="google"
        )
        on_bing = await tracked_id(api, workspace, project, owner, "soc four", search_engine="bing")
        fine = await tracked_id(api, workspace, project, owner, "soc five", search_engine="google")
        await execute(
            migrated,
            "UPDATE seo.tracked_keywords SET is_active = false WHERE id = $1",
            uuid.UUID(archived),
        )
        response = await _track_on(
            api,
            workspace,
            project,
            owner,
            ids=[elsewhere, portuguese, archived, on_bing, fine],
            search_engine="bing",
        )

    data = response.json()["data"]
    assert sorted((r["tracked_keyword_id"], r["code"]) for r in data["rejected"]) == sorted(
        [
            (elsewhere, "location_not_on_bing"),
            (portuguese, "language_not_on_bing"),
            (archived, "archived"),
            (on_bing, "same_search_engine"),
        ]
    )
    assert (data["matched"], data["would_add"], len(data["added"])) == (5, 1, 1)


async def test_over_the_quota_the_dry_run_answers_and_the_real_call_writes_nothing(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one", search_engine="google")
        b = await tracked_id(api, workspace, project, owner, "soc two", search_engine="google")
        await execute(
            migrated,
            "INSERT INTO core.workspace_quotas (workspace_id, max_tracked_keywords) VALUES ($1, 3)",
            workspace.id,
        )
        dry = await _track_on(
            api, workspace, project, owner, ids=[a, b], search_engine="bing", dry_run=True
        )
        real = await _track_on(api, workspace, project, owner, ids=[a, b], search_engine="bing")

    data = dry.json()["data"]
    assert (data["would_add"], data["limit"], data["used"]) == (2, 3, 2)
    assert problem(real) == (422, "quota_exceeded")
    rows = await fetch(
        migrated, "SELECT 1 FROM seo.tracked_keywords WHERE project_id = $1", project
    )
    assert len(rows) == 2


async def test_bing_is_refused_while_switched_off(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    async with client_for(bing_enabled=False) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one")
        response = await _track_on(
            api, workspace, project, owner, ids=[a], search_engine="bing", dry_run=True
        )
        # The scope is checked first: a project that is not there is 404, not the switch's 422.
        elsewhere = await _track_on(
            api, workspace, uuid.uuid4(), owner, ids=[a], search_engine="bing", dry_run=True
        )

    assert problem(response) == (422, "validation_failed")
    assert errors(response) == [("search_engine", "search_engine_not_enabled")]
    assert problem(elsewhere)[0] == 404
