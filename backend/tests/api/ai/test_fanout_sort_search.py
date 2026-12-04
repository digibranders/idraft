"""The fan-out queries read with its sort, search, `filter[own]` and the `retrieval` and `weeks`
blocks. The expected numbers are worked out by hand from the scene.

ChatGPT answers, days before now in brackets, `found` are the pages the search retrieved:

  a1 a (1)  "Alpha query", "beta_50%"   found own          cites own
  a2 a (2)  "Alpha query", "gamma"      found own          cites nothing
  a3 b (3)  "gamma", "Alpha query"      found rival        cites nothing
  a4 b (9)  "beta_50%", "delta"         found nothing      cites own (no retrieval row)
  a5 b (4)  "epsilon"                   found rival        cites nothing

So, by query: alpha 3 answers (own retrieved 2, cited 1, 2 pages), beta_50% 2 (2, 2, 1 page),
gamma 2 (1, 0, 2 pages), delta 1 (1, 1, 0 pages), epsilon 1 (0, 0, 1 page).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.ai.sources_support import World, answer, make_world, statements
from tests.api.entities.support import problem
from tests.collectors.ai_support import add_prompt
from tests.conftest import PostgresServer

ALPHA, BETA, GAMMA, DELTA, EPSILON = "alpha query", "beta_50%", "gamma", "delta", "epsilon"
DEFAULT_ORDER = [ALPHA, BETA, GAMMA, DELTA, EPSILON]


@dataclass(frozen=True)
class Scene:
    world: World


@pytest.fixture
async def scene(resources: Resources, migrated: PostgresServer) -> Scene:
    world = await make_world(resources, migrated)
    a = await add_prompt(migrated, world.project, "Best managed SOC providers?")
    b = await add_prompt(migrated, world.project, "How much does a managed SOC cost?")
    own, rival = world.own_cite(), world.rival_cite()
    await answer(
        migrated,
        world,
        a,
        days_ago=1,
        fan_out=["Alpha query", "beta_50%"],
        found=[own],
        cites=[own],
    )
    await answer(migrated, world, a, days_ago=2, fan_out=["Alpha query", "gamma"], found=[own])
    await answer(migrated, world, b, days_ago=3, fan_out=["gamma", "Alpha query"], found=[rival])
    await answer(migrated, world, b, days_ago=9, fan_out=["beta_50%", "delta"], cites=[own])
    await answer(migrated, world, b, days_ago=4, fan_out=["epsilon"], found=[rival])
    return Scene(world)


async def _get(scene: Scene, api: httpx.AsyncClient, **params: Any) -> httpx.Response:
    return await api.get(
        scene.world.url("ai", "fanout-queries"),
        params={"min_support": 1, **params},
        headers=scene.world.owner.headers,
    )


def _texts(response: httpx.Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [row["normalized_text"] for row in response.json()["data"]]


def _by_text(response: httpx.Response) -> dict[str, dict[str, Any]]:
    assert response.status_code == 200, response.text
    return {row["normalized_text"]: row for row in response.json()["data"]}


async def test_defaults_are_unchanged(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene, api)

    assert _texts(response) == DEFAULT_ORDER
    new = {"own_state", "own_retrieved", "own_cited", "pages_retrieved", "weeks"}
    assert all(not new & row.keys() for row in response.json()["data"])
    assert not {"weeks", "answers_with_retrieval"} & response.json()["meta"].keys()
    assert [row["observations"] for row in response.json()["data"]] == [3, 2, 2, 1, 1]
    explicit = await _get(scene, api, sort="-observations")
    assert explicit.json() == response.json()


async def test_sort_by_prompts_and_last_seen(api: httpx.AsyncClient, scene: Scene) -> None:
    assert _texts(await _get(scene, api, sort="prompts")) == [DELTA, EPSILON, ALPHA, BETA, GAMMA]
    assert _texts(await _get(scene, api, sort="-prompts")) == DEFAULT_ORDER
    assert _texts(await _get(scene, api, sort="-last_seen_at")) == [
        ALPHA,
        BETA,
        GAMMA,
        EPSILON,
        DELTA,
    ]
    assert _texts(await _get(scene, api, sort="last_seen_at")) == [
        DELTA,
        EPSILON,
        GAMMA,
        ALPHA,
        BETA,
    ]
    assert _texts(await _get(scene, api, sort="observations"))[-1] == ALPHA


async def test_sort_by_text_both_ways(api: httpx.AsyncClient, scene: Scene) -> None:
    assert _texts(await _get(scene, api, sort="query_text")) == [ALPHA, BETA, DELTA, EPSILON, GAMMA]
    assert _texts(await _get(scene, api, sort="-query_text")) == [
        GAMMA,
        EPSILON,
        DELTA,
        BETA,
        ALPHA,
    ]


async def test_unknown_sort_is_422(api: httpx.AsyncClient, scene: Scene) -> None:
    assert problem(await _get(scene, api, sort="-citation_units")) == (422, "validation_failed")


async def test_search_matches_a_substring_case_folded(api: httpx.AsyncClient, scene: Scene) -> None:
    assert _texts(await _get(scene, api, q="ALPHA")) == [ALPHA]
    assert _texts(await _get(scene, api, q="a")) == [ALPHA, BETA, GAMMA, DELTA]
    assert _texts(await _get(scene, api, q="  Alpha   QUERY ")) == [ALPHA]
    assert _texts(await _get(scene, api, q="nothing like this")) == []
    searched = await _get(scene, api, q="a")
    assert searched.json()["page"]["total"] == 4


async def test_search_treats_percent_and_underscore_as_text(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    assert _texts(await _get(scene, api, q="_50%")) == [BETA]
    assert _texts(await _get(scene, api, q="%")) == [BETA]
    assert _texts(await _get(scene, api, q="_")) == [BETA]
    assert _texts(await _get(scene, api, q="a_a")) == []
    assert problem(await _get(scene, api, q="x" * 201)) == (422, "validation_failed")


async def test_include_retrieval_counts_your_site(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene, api, include="retrieval")
    rows = _by_text(response)

    def shape(text: str) -> tuple[Any, ...]:
        row = rows[text]
        return row["own_state"], row["own_retrieved"], row["own_cited"], row["pages_retrieved"]

    assert shape(ALPHA) == ("cited", 2, 1, 2)
    assert shape(BETA) == ("cited", 2, 2, 1)
    assert shape(GAMMA) == ("retrieved", 1, 0, 2)
    assert shape(DELTA) == ("cited", 1, 1, 0)
    assert shape(EPSILON) == ("none", 0, 0, 1)
    assert response.json()["meta"]["answers_with_retrieval"] == 4
    assert all("weeks" not in row for row in rows.values())


async def test_cited_without_a_retrieval_row_still_counts_as_retrieved(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    """a4 cites your site and has no retrieval row at all: it still retrieved it."""
    delta = _by_text(await _get(scene, api, include="retrieval"))[DELTA]

    assert (delta["own_retrieved"], delta["own_cited"], delta["pages_retrieved"]) == (1, 1, 0)


async def test_filter_own_none_retrieved_cited(api: httpx.AsyncClient, scene: Scene) -> None:
    key = "filter[own]"

    assert _texts(await _get(scene, api, **{key: "none"})) == [EPSILON]
    assert _texts(await _get(scene, api, **{key: "retrieved"})) == [GAMMA]
    assert _texts(await _get(scene, api, **{key: "cited"})) == [ALPHA, BETA, DELTA]
    narrowed = await _get(scene, api, **{key: "cited"}, sort="-query_text", limit=2)
    assert _texts(narrowed) == [DELTA, BETA]
    assert narrowed.json()["page"]["total"] == 3
    assert problem(await _get(scene, api, **{key: "maybe"})) == (422, "validation_failed")


async def test_include_weeks_aligns_with_meta_weeks(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene, api, include="weeks")
    meta = response.json()["meta"]
    rows = _by_text(response)
    zone = ZoneInfo(meta["window"]["timezone"])
    today = datetime.now(zone).date()

    assert meta["weeks"] == sorted(meta["weeks"])
    assert meta["weeks"][-1] == (today - timedelta(days=today.weekday())).isoformat()
    assert all(len(row["weeks"]) == len(meta["weeks"]) for row in rows.values())
    assert all(sum(row["weeks"]) == row["observations"] for row in rows.values())
    # Delta was issued 9 days ago, alpha a day ago: a week of delta is never after alpha's last.
    assert rows[DELTA]["weeks"].index(1) < max(i for i, n in enumerate(rows[ALPHA]["weeks"]) if n)
    assert "own_state" not in rows[ALPHA]
    assert "answers_with_retrieval" not in meta


async def test_statement_count_with_every_include(
    api: httpx.AsyncClient, resources: Resources, scene: Scene
) -> None:
    await _get(scene, api, include="retrieval,weeks")
    with statements(resources) as plain:
        await _get(scene, api)
    with statements(resources) as weeks:
        await _get(scene, api, include="weeks")
    with statements(resources) as retrieval:
        await _get(scene, api, include="retrieval")
    with statements(resources) as both:
        await _get(scene, api, include="retrieval,weeks")
    with statements(resources) as filtered:
        await _get(scene, api, **{"filter[own]": "cited"}, q="a")

    assert len(weeks) - len(plain) == 1, weeks
    assert len(retrieval) - len(plain) == 2, retrieval
    assert len(both) - len(plain) == 3, both
    assert len(filtered) == len(plain), filtered


async def test_include_names_are_checked(api: httpx.AsyncClient, scene: Scene) -> None:
    assert problem(await _get(scene, api, include="nothing")) == (422, "validation_failed")
