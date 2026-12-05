"""Bing design phase 1: the cannibalization series are the Google rows, with the Labs volume."""

from __future__ import annotations

from datetime import date

from idraft.api.cannibalization.repository import load_series
from tests.api.auth.support import fetchrow, make_workspace
from tests.api.internal_links.support_changes import track_keyword
from tests.api.keywords.support import add_metrics, bing_twin, keyword_project
from tests.api.keywords.test_tracked_keyword_ranks import Ledger, worker_db
from tests.conftest import PostgresServer

__all__ = ["worker_db"]


async def test_a_bing_row_is_no_series_and_the_volume_is_the_labs_figure(
    worker_db: Ledger, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await keyword_project(migrated, workspace)
    await track_keyword(migrated, workspace, project, "crm", None, rank=3, change=0, volume=1900)
    twin = await bing_twin(migrated, project, "crm", rank=1)
    google = await fetchrow(
        migrated,
        "SELECT id, keyword_id, location_id FROM seo.tracked_keywords "
        "WHERE project_id = $1 AND search_engine = 'google'",
        project,
    )
    await add_metrics(
        migrated,
        workspace.id,
        google["keyword_id"],
        source="dataforseo_google_ads",
        search_volume=99000,
        location_id=google["location_id"],
    )

    async with worker_db() as db:
        series, _ = await load_series(
            db,
            workspace_id=workspace.id,
            project_id=project,
            device="desktop",
            since=date(2000, 1, 1),
        )

    assert [(s.tracked_keyword_id, s.volume) for s in series] == [(google["id"], 1900)]
    assert twin not in {s.tracked_keyword_id for s in series}
