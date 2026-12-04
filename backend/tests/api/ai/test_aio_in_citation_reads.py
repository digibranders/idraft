"""Google AI Overview in the reads behind the Citations and Competitors pages: its answers are kept
by keyword (no prompt), so the sources lane's counted answers take them through the keyword each
prompt speaks for (`source_repository.aio_keywords`), by the summary's rule. The Citations board,
the sources, the citation metrics and the competitors include the engine when no engine filter is
sent, and a named filter decides."""

from __future__ import annotations

import uuid
from typing import Any

import httpx

from tests.api.ai.screenshot_support import ShotWorld
from tests.api.ai.sources_support import OWN, page_ids
from tests.api.ai.test_summary_aio_answers import _overview, _tracked_world
from tests.api.auth.support import execute, fetchrow
from tests.api.keywords.support import project_url
from tests.conftest import PostgresServer

AIO = "google_ai_overview"
CHATGPT = "chatgpt_web"


async def _cited_overview(pg: PostgresServer, world: ShotWorld, days_ago: float = 2) -> int:
    """A valid overview answer of the world's tracked keyword that cites the own page."""
    tracked = await _tracked_world(pg, world, "present_cited")
    observation_id = await _overview(pg, world, tracked, days_ago, mentioned=True, cited=True)
    row = await fetchrow(
        pg,
        "SELECT observed_at FROM ai.observations WHERE id = $1",
        observation_id,
    )
    own = await fetchrow(
        pg,
        "SELECT entity_id FROM core.project_entities WHERE project_id = $1 AND role = 'own'",
        world.project.id,
    )
    url_id, domain_id = await page_ids(pg, OWN)
    await execute(
        pg,
        "INSERT INTO ai.citations (observation_id, observed_at, citation_index, workspace_id, "
        "project_id, engine_code, url_id, domain_id, raw_url, citation_kind, occurrences, "
        "domain_role, role_entity_id) VALUES ($1, $2, 1, $3, $4, 'google_ai_overview', $5, $6, "
        "$7, 'source_list', 1, 'own', $8)",
        observation_id,
        row["observed_at"],
        world.workspace.id,
        world.project.id,
        url_id,
        domain_id,
        OWN,
        own["entity_id"],
    )
    return observation_id


async def _get(
    api: httpx.AsyncClient, world: ShotWorld, *path: str, **params: str
) -> dict[str, Any]:
    response = await api.get(world.url(*path), params=params, headers=world.reader.headers)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _units(body: dict[str, Any], engine: str) -> int:
    return sum(
        entry["citation_units"]
        for row in body["data"]
        for entry in row["engines"]
        if entry["engine_code"] == engine
    )


async def test_sources_count_the_overview_by_default_and_follow_a_named_filter(
    api: httpx.AsyncClient, recent_world: ShotWorld, migrated: PostgresServer
) -> None:
    await _cited_overview(migrated, recent_world)

    default = await _get(api, recent_world, "sources", "domains")
    assert _units(default, AIO) == 1
    assert (
        _units(
            await _get(api, recent_world, "sources", "domains", **{"filter[engine_code_in]": AIO}),
            AIO,
        )
        == 1
    )
    other = await _get(
        api, recent_world, "sources", "domains", **{"filter[engine_code_in]": CHATGPT}
    )
    assert _units(other, AIO) == 0


async def test_two_prompts_sharing_the_keyword_count_the_unit_once_in_a_total(
    api: httpx.AsyncClient, recent_world: ShotWorld, migrated: PostgresServer
) -> None:
    from tests.api.ai.test_summary_aio_answers import _speaks_for
    from tests.collectors.ai_support import add_prompt

    await _cited_overview(migrated, recent_world)
    second = await add_prompt(migrated, recent_world.project, "Which firms offer a managed SOC?")
    await _speaks_for(migrated, recent_world, second.id, "managed soc")

    body = await _get(api, recent_world, "sources", "domains", **{"filter[engine_code_in]": AIO})

    (row,) = body["data"]
    assert (row["citation_units"], row["prompts"]) == (1, 2)


async def test_the_board_counts_the_overview_by_default_and_follows_a_named_filter(
    api: httpx.AsyncClient, recent_world: ShotWorld, migrated: PostgresServer
) -> None:
    await _cited_overview(migrated, recent_world)

    default = await _get(api, recent_world, "citation-overview")
    engines = {e["engine_code"]: e for e in default["engines"]}
    assert (engines[AIO]["answers"], engines[AIO]["answers_citing"]) == (1, 1)

    only_chatgpt = await _get(
        api, recent_world, "citation-overview", **{"filter[engine_code_in]": CHATGPT}
    )
    assert {e["engine_code"] for e in only_chatgpt["engines"]} == {CHATGPT}

    only_overview = await _get(
        api, recent_world, "citation-overview", **{"filter[engine_code_in]": AIO}
    )
    assert [e["engine_code"] for e in only_overview["engines"]] == [AIO]


async def test_citation_metrics_and_competitors_count_the_overview_by_default(
    api: httpx.AsyncClient, recent_world: ShotWorld, migrated: PostgresServer
) -> None:
    await _cited_overview(migrated, recent_world)

    share = await _get(api, recent_world, "metrics", "ai.citation_share")
    values = {v["metric"]: v for v in share["data"]}
    overview = next(v for v in share["data"] if v.get("engine_code") == AIO)
    assert (overview["value"], overview["numerator"], overview["denominator"]) == (1.0, 1, 1)
    assert values

    named = await _get(
        api,
        recent_world,
        "metrics",
        "ai.citation_share",
        **{"filter[engine_code_in]": CHATGPT},
    )
    assert all(v.get("engine_code") != AIO for v in named["data"])

    competitors = await _get(api, recent_world, "competitors")
    (own, *_rest) = competitors["data"]
    entry = next(e for e in own["by_engine"] if e["engine_code"] == AIO)
    assert entry["citation_share"]["numerator"] == 1

    # The Overview page reads the summary's way: the engine is named or absent.
    assert uuid.UUID(str(recent_world.project.id))
    page = await api.get(
        project_url(recent_world.workspace, recent_world.project.id, "overview", "competitors"),
        headers=recent_world.reader.headers,
    )
    overview_page = page.json()
    assert all(e["engine_code"] != AIO for e in overview_page["data"]["rows"][0]["ai"])
