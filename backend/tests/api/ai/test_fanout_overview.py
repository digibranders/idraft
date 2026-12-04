"""The Fan-out queries page's overview read (plan Task 7): the totals, the weeks, the histogram of
queries per answer, the platforms, and the words and brands read from the wording of the queries.
The expected numbers are worked out by hand from the answers in `scene`."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from itertools import pairwise
from typing import Any

import httpx
import pytest

from idraft.api.ai import fanout_overview_repository
from idraft.api.resources import Resources
from tests.api.ai.sources_support import (
    WIKI,
    Cite,
    World,
    answer,
    full_project,
    make_world,
    statements,
)
from tests.collectors.ai_support import OWN_NAME, RIVAL_NAME, Prompt, add_prompt
from tests.conftest import PostgresServer


@dataclass(frozen=True)
class Scene:
    world: World
    prompts: dict[str, Prompt]


@pytest.fixture
async def scene(resources: Resources, migrated: PostgresServer) -> Scene:
    """ChatGPT answers, days before now in brackets, the queries each issued and the pages its
    search retrieved:

      f1 a (1)  "Best SOC providers India", "soc pricing"; retrieved own, rival; cites own
      f2 a (2)  "best  soc providers india ", "MSSP list", "Eventus Security reviews",
                "CyberNX pricing"; retrieved rival; cites rival
      f3 b (3)  "Best SOC providers India"; retrieved own; cites a wiki page
      f4 b (4)  no query, no results; cites own
      f5 a (5)  "soc pricing" stored of 7 issued (cut), 3 results listed but none stored
    Left out: a refusal of `a` (2) that issued "soc pricing". Not ChatGPT: a Gemini answer of `a`
    (1) that cites own."""
    world = await make_world(resources, migrated)
    prompts = {
        "a": await add_prompt(migrated, world.project, "Best managed SOC providers?"),
        "b": await add_prompt(migrated, world.project, "How much does a managed SOC cost?"),
    }
    own, rival = world.own_cite(), world.rival_cite()

    async def add(prompt: str, days: float, **kw: Any) -> None:
        await answer(migrated, world, prompts[prompt], days_ago=days, **kw)

    await add(
        "a", 1, fan_out=["Best SOC providers India", "soc pricing"], found=[own, rival], cites=[own]
    )
    await add(
        "a",
        2,
        fan_out=[
            "best  soc providers india ",
            "MSSP list",
            "Eventus Security reviews",
            "CyberNX pricing",
        ],
        found=[rival],
        cites=[rival],
    )
    await add("b", 3, fan_out=["Best SOC providers India"], found=[own], cites=[Cite(WIKI)])
    await add("b", 4, fan_out=[], cites=[own])
    await add(
        "a",
        5,
        extras={"fan_out_queries": ["soc pricing"], "truncated": True, "search_results": 3},
        fanout_count=7,
    )
    await add("a", 2, fan_out=["soc pricing"], valid=False)
    await add("a", 1, engine="gemini_web", cites=[own])
    return Scene(world, prompts)


async def _get(world: World, api: httpx.AsyncClient, **params: Any) -> httpx.Response:
    return await api.get(
        world.url("ai", "fanout-overview"), params=params, headers=world.owner.headers
    )


async def _body(world: World, api: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    response = await _get(world, api, **params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_totals(api: httpx.AsyncClient, scene: Scene) -> None:
    body = await _body(scene.world, api)

    assert body["totals"] == {
        "answers": 5,
        "answers_with_fanout": 4,
        "answers_truncated": 1,
        "fanout_mean": 3.5,
        "fanout_max": 7,
        "distinct_queries": 5,
        "answers_with_retrieval": 3,
        "answers_not_stored": 1,
        "own_retrieved": 2,
        "own_cited": 1,
    }
    meta = body["meta"]
    assert (meta["answers"], meta["answers_with_fanout"], meta["answers_truncated"]) == (5, 4, 1)
    assert meta["engine_codes"] == ["chatgpt_web"]
    assert meta["engines_without_fanout"] == ["gemini_web", "google_ai_mode"]


async def test_no_search_gives_null_mean_not_zero(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world = await make_world(resources, migrated)
    prompt = await add_prompt(migrated, world.project, "Best managed SOC providers?")
    await answer(migrated, world, prompt, days_ago=1, fan_out=[])
    await answer(migrated, world, prompt, days_ago=2, fan_out=[])

    body = await _body(world, api)

    assert body["totals"] == {
        "answers": 2,
        "answers_with_fanout": 0,
        "answers_truncated": 0,
        "fanout_mean": None,
        "fanout_max": None,
        "distinct_queries": 0,
        "answers_with_retrieval": 0,
        "answers_not_stored": 0,
        "own_retrieved": 0,
        "own_cited": 0,
    }
    assert [(b["bucket"], b["answers"]) for b in body["histogram"]][:2] == [("0", 2), ("1", 0)]
    chatgpt = body["engines"][0]
    assert (chatgpt["answers"], chatgpt["answers_with_fanout"], chatgpt["fanout_mean"]) == (
        2,
        0,
        None,
    )
    assert (body["added_words"], body["brands"], body["queries_scanned"]) == ([], [], 0)


async def test_weeks_cover_the_window(api: httpx.AsyncClient, scene: Scene) -> None:
    body = await _body(scene.world, api)

    starts = [date.fromisoformat(week["week_start"]) for week in body["weeks"]]
    assert all(start.weekday() == 0 for start in starts)
    assert [b - a for a, b in pairwise(starts)] == [timedelta(days=7)] * (len(starts) - 1)
    window = body["meta"]["window"]
    assert starts[0] <= date.fromisoformat(window["from"])
    assert starts[-1] + timedelta(days=6) >= date.fromisoformat(window["to"])
    assert sum(week["answers"] for week in body["weeks"]) == 5
    assert sum(week["answers_with_fanout"] for week in body["weeks"]) == 4


async def test_histogram_always_has_six_buckets(api: httpx.AsyncClient, scene: Scene) -> None:
    body = await _body(scene.world, api)

    assert [(b["bucket"], b["answers"]) for b in body["histogram"]] == [
        ("0", 1),
        ("1", 1),
        ("2", 1),
        ("3", 0),
        ("4", 1),
        ("5+", 1),
    ]


async def test_engines_without_fanout_have_null_fanout_columns(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    body = await _body(scene.world, api)

    assert body["engines"] == [
        {
            "engine_code": "chatgpt_web",
            "exposes_fanout": True,
            "answers": 5,
            "answers_with_fanout": 4,
            "fanout_mean": 3.5,
        },
        {
            "engine_code": "gemini_web",
            "exposes_fanout": False,
            "answers": 1,
            "answers_with_fanout": None,
            "fanout_mean": None,
        },
        {
            "engine_code": "google_ai_mode",
            "exposes_fanout": False,
            "answers": 0,
            "answers_with_fanout": None,
            "fanout_mean": None,
        },
    ]


async def test_added_words_and_brands(api: httpx.AsyncClient, scene: Scene) -> None:
    body = await _body(scene.world, api)

    assert [(w["word"], w["queries"], w["observations"]) for w in body["added_words"]] == [
        ("pricing", 2, 3),
        ("india", 1, 3),
        ("cybernx", 1, 1),
        ("eventus", 1, 1),
        ("list", 1, 1),
        ("mssp", 1, 1),
        ("reviews", 1, 1),
        ("security", 1, 1),
    ]
    assert [(b["entity_id"], b["name"], b["role"], b["queries"]) for b in body["brands"]] == [
        (str(scene.world.own), OWN_NAME, "own", 1),
        (str(scene.world.rival), RIVAL_NAME, "competitor", 1),
    ]
    assert body["queries_scanned"] == 5


async def test_queries_scanned_is_capped(
    api: httpx.AsyncClient, scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(fanout_overview_repository, "QUERIES_SCANNED_MAX", 3)

    body = await _body(scene.world, api)

    assert body["queries_scanned"] == 3
    assert body["totals"]["distinct_queries"] == 5
    # The three most issued: "best soc providers india" (3 answers), "soc pricing" (2), then
    # the first of the single ones by text, "cybernx pricing".
    assert {w["word"] for w in body["added_words"]} == {"india", "pricing", "cybernx"}


async def test_unknown_project_is_not_found(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await api.get(
        scene.world.url("ai", "fanout-overview").replace(
            str(scene.world.project.id), "00000000-0000-0000-0000-000000000000"
        ),
        headers=scene.world.owner.headers,
    )

    assert response.status_code == 404


async def test_statement_count(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    """A full project (150 prompts, 3,600 answers, three queries on each ChatGPT answer) reads as
    many statements as the small world."""
    full = await full_project(resources, migrated, fan_out=True)
    await _get(full, api)
    await _get(scene.world, api)
    with statements(resources) as small:
        await _get(scene.world, api)
    with statements(resources) as large:
        response = await _get(full, api)

    assert response.status_code == 200, response.text
    assert response.json()["totals"]["distinct_queries"] == 3
    assert len(large) == len(small), large
