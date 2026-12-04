"""The Fan-out queries page's reads by prompt and by answer (plan D2 Task 5; docs/16 F1 and F2).
The expected numbers are worked out by hand from the answers seeded below."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.ai.sources_support import (
    GUIDE,
    Cite,
    World,
    answer,
    full_project,
    make_world,
    statements,
)
from tests.api.entities.support import problem
from tests.collectors.ai_support import Prompt, add_prompt
from tests.conftest import PostgresServer

BEST = "best soc providers india"
PRICING = "soc pricing"
MSSP = "mssp list"


@dataclass(frozen=True)
class Scene:
    world: World
    prompts: dict[str, Prompt]


@pytest.fixture
async def scene(resources: Resources, migrated: PostgresServer) -> Scene:
    """ChatGPT answers, days before now in brackets (q1 best, q2 pricing, q3 mssp):

      a (1)  q1 q2   retrieved own, cited own
      a (2)  q1 q3   retrieved the rival, cited the rival
      a (3)  none    no search
      a (4)  q1      retrieved own, cited nothing
      b (1)  q1      b (2)  q2
      c (1)  none    d (1)  q1
    Left out: a refusal of `a`, the branded prompt's answer and a Gemini answer of `a`."""
    world = await make_world(resources, migrated)
    prompts = {
        "a": await add_prompt(migrated, world.project, "Best managed SOC providers?"),
        "b": await add_prompt(migrated, world.project, "How much does a managed SOC cost?"),
        "c": await add_prompt(migrated, world.project, "Is SOC 2 worth it?"),
        "d": await add_prompt(migrated, world.project, "Who offers a SOC in Pune?"),
        "brand": await add_prompt(
            migrated, world.project, "Is Eventus Security any good?", branded=True
        ),
    }
    own, rival = world.own_cite(), world.rival_cite()

    async def add(prompt: str, days: float, **kw: Any) -> None:
        await answer(migrated, world, prompts[prompt], days_ago=days, **kw)

    await add("a", 1, fan_out=["Best SOC providers India", PRICING], found=[own], cites=[own])
    await add("a", 2, fan_out=["Best SOC providers India", MSSP], found=[rival], cites=[rival])
    await add("a", 3, fan_out=[])
    await add("a", 4, fan_out=[BEST], found=[own])
    await add("b", 1, fan_out=[BEST])
    await add("b", 2, fan_out=[PRICING])
    await add("c", 1, fan_out=[])
    await add("d", 1, fan_out=[BEST])
    await add("a", 2, fan_out=[BEST], valid=False)
    await add("brand", 2, fan_out=[BEST])
    await add("a", 1, engine="gemini_web", cites=[own])
    return Scene(world, prompts)


async def _prompts(world: World, api: httpx.AsyncClient, **params: Any) -> httpx.Response:
    return await api.get(
        world.url("ai", "fanout-prompts"), params=params, headers=world.owner.headers
    )


async def _answers(world: World, api: httpx.AsyncClient, **params: Any) -> httpx.Response:
    return await api.get(
        world.url("ai", "fanout-answers"), params=params, headers=world.owner.headers
    )


def _by_text(response: httpx.Response) -> dict[str, dict[str, Any]]:
    assert response.status_code == 200, response.text
    return {row["text"]: row for row in response.json()["data"]}


def _texts(response: httpx.Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [row["text"] for row in response.json()["data"]]


A, B, C, D = (
    "Best managed SOC providers?",
    "How much does a managed SOC cost?",
    "Is SOC 2 worth it?",
    "Who offers a SOC in Pune?",
)


async def test_prompt_rows_count_answers_and_searches(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _prompts(scene.world, api)

    rows = _by_text(response)
    assert _texts(response) == [A, B, D, C]
    assert [(r["answers"], r["answers_with_fanout"]) for r in rows.values()] == [
        (4, 3),
        (2, 2),
        (1, 1),
        (1, 0),
    ]
    assert rows[A]["prompt_id"] == str(scene.prompts["a"].id)
    assert (rows[A]["own_retrieved"], rows[A]["own_cited"]) == (2, 1)
    assert (rows[B]["own_retrieved"], rows[B]["own_cited"]) == (0, 0)
    assert response.json()["page"] == {"offset": 0, "limit": 50, "total": 4}
    meta = response.json()["meta"]
    assert (meta["answers"], meta["answers_with_fanout"]) == (8, 6)


async def test_mean_is_null_without_a_search(api: httpx.AsyncClient, scene: Scene) -> None:
    rows = _by_text(await _prompts(scene.world, api))

    assert rows[C]["fanout_mean"] is None
    assert rows[A]["fanout_mean"] == pytest.approx(5 / 3)
    assert rows[D]["fanout_mean"] == 1.0


async def test_stable_queries_need_two_searching_answers(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    rows = _by_text(await _prompts(scene.world, api))

    assert rows[A]["stable_queries"] == 1
    assert rows[B]["stable_queries"] == 0
    assert rows[D]["stable_queries"] is None
    assert rows[C]["stable_queries"] is None
    assert [rows[t]["distinct_queries"] for t in (A, B, D, C)] == [3, 2, 1, 0]


async def test_top_query_is_the_most_issued(api: httpx.AsyncClient, scene: Scene) -> None:
    rows = _by_text(await _prompts(scene.world, api))

    assert (rows[A]["top_query"], rows[A]["top_query_observations"]) == (
        "Best SOC providers India",
        3,
    )
    # A tie goes to the first normalized text.
    assert (rows[B]["top_query"], rows[B]["top_query_observations"]) == (BEST, 1)
    assert (rows[C]["top_query"], rows[C]["top_query_observations"]) == (None, None)


async def test_sort_and_search(api: httpx.AsyncClient, scene: Scene) -> None:
    world = scene.world

    assert _texts(await _prompts(world, api, sort="-distinct_queries")) == [A, B, D, C]
    assert _texts(await _prompts(world, api, sort="distinct_queries")) == [C, D, B, A]
    assert _texts(await _prompts(world, api, sort="answers_with_fanout")) == [C, D, B, A]
    # A prompt with no search has no mean: it is last whichever way the mean is ordered.
    assert (await _prompts(world, api, sort="-fanout_mean")).json()["data"][0]["text"] == A
    assert _texts(await _prompts(world, api, sort="-fanout_mean"))[-1] == C
    ascending = _texts(await _prompts(world, api, sort="fanout_mean"))
    assert ascending[-2:] == [A, C]
    assert _texts(await _prompts(world, api, sort="text")) == sorted([A, B, C, D])
    assert _texts(await _prompts(world, api, sort="-text")) == sorted([A, B, C, D], reverse=True)

    assert _texts(await _prompts(world, api, **{"filter[q]": "MANAGED"})) == [A, B]
    page = await _prompts(world, api, **{"filter[q]": "managed"}, limit=1, offset=1)
    assert _texts(page) == [B]
    assert page.json()["page"]["total"] == 2
    for literal in ("%", "_", "\\"):
        assert _texts(await _prompts(world, api, **{"filter[q]": literal})) == []
    assert problem(await _prompts(world, api, sort="-nope")) == (422, "validation_failed")


async def test_gemini_is_refused(api: httpx.AsyncClient, scene: Scene) -> None:
    refused = await _prompts(scene.world, api, **{"filter[engine_code_in]": "gemini_web"})

    assert problem(refused) == (422, "engine_has_no_fanout")


async def test_answers_of_a_prompt_newest_first(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _answers(scene.world, api, **{"filter[prompt_id]": str(scene.prompts["a"].id)})

    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert [row["fanout_count"] for row in rows] == [2, 2, 0, 1]
    assert [row["observed_at"] for row in rows] == sorted(
        (row["observed_at"] for row in rows), reverse=True
    )
    assert rows[0]["queries"] == ["Best SOC providers India", PRICING]
    assert rows[1]["queries"] == ["Best SOC providers India", MSSP]
    assert rows[2]["queries"] == []
    assert [(r["retrieved"], r["own_retrieved"], r["own_cited"]) for r in rows] == [
        (1, True, True),
        (1, False, False),
        (0, False, False),
        (1, True, False),
    ]
    assert {r["engine_code"] for r in rows} == {"chatgpt_web"}
    assert all(r["observation_id"].isdigit() for r in rows)
    assert response.json()["page"] == {"offset": 0, "limit": 50, "total": 4}
    page = await _answers(
        scene.world, api, **{"filter[prompt_id]": str(scene.prompts["a"].id)}, limit=2, offset=3
    )
    assert [r["fanout_count"] for r in page.json()["data"]] == [1]
    assert page.json()["page"]["total"] == 4


async def test_answers_need_a_prompt(api: httpx.AsyncClient, scene: Scene) -> None:
    world = scene.world
    prompt = {"filter[prompt_id]": str(scene.prompts["a"].id)}

    assert problem(await _answers(world, api)) == (422, "validation_failed")
    assert problem(await _answers(world, api, **prompt, limit=51)) == (422, "validation_failed")
    assert problem(await _answers(world, api, **prompt, offset=-1)) == (422, "validation_failed")


async def test_truncated_answer_is_flagged(
    api: httpx.AsyncClient, migrated: PostgresServer, scene: Scene
) -> None:
    cut = await add_prompt(migrated, scene.world.project, "What does a SOC analyst do?")
    await answer(
        migrated,
        scene.world,
        cut,
        days_ago=1,
        extras={"fan_out_queries": [PRICING], "truncated": True},
        fanout_count=4,
        found=[Cite(GUIDE)],
    )

    (row,) = (await _answers(scene.world, api, **{"filter[prompt_id]": str(cut.id)})).json()["data"]

    assert (row["fanout_count"], row["queries"], row["truncated"]) == (4, [PRICING], True)
    assert (row["retrieved"], row["own_retrieved"]) == (1, False)
    complete = await _answers(scene.world, api, **{"filter[prompt_id]": str(scene.prompts["a"].id)})
    assert [r["truncated"] for r in complete.json()["data"]] == [False] * 4


async def test_prompt_statement_count(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    full = await full_project(resources, migrated, fan_out=True)
    await _prompts(scene.world, api)
    await _prompts(full, api, limit=200)
    with statements(resources) as small:
        await _prompts(scene.world, api)
    with statements(resources) as large:
        response = await _prompts(full, api, limit=200)

    assert response.status_code == 200, response.text
    assert response.json()["page"]["total"] == 150
    assert len(large) == len(small), large


async def test_answers_statement_count(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    full = await full_project(resources, migrated, fan_out=True)
    prompt = (await _prompts(full, api, limit=1)).json()["data"][0]["prompt_id"]
    await _answers(scene.world, api, **{"filter[prompt_id]": str(scene.prompts["a"].id)})
    await _answers(full, api, **{"filter[prompt_id]": prompt})
    with statements(resources) as small:
        await _answers(scene.world, api, **{"filter[prompt_id]": str(scene.prompts["a"].id)})
    with statements(resources) as large:
        response = await _answers(full, api, **{"filter[prompt_id]": prompt})

    assert response.status_code == 200, response.text
    assert response.json()["page"]["total"] > 0
    assert len(large) == len(small), large
