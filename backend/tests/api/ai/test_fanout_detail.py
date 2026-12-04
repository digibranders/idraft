"""One fan-out query in detail (`GET .../ai/fanout-queries/detail`): the answers that issued the
text, the prompts and the other queries beside it, the pages those answers retrieved, whether they
reached the project's own site, the weeks, the words it adds and the brands it names. The expected
numbers are worked out by hand from the answers."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.ai.sources_support import (
    GUIDE,
    OWN,
    RIVAL,
    WIKI,
    Cite,
    World,
    answer,
    full_project,
    make_world,
    statements,
)
from tests.api.entities.support import member, problem
from tests.collectors.ai_support import Prompt, add_prompt
from tests.conftest import PostgresServer

BEST = "best soc providers india"


@dataclass(frozen=True)
class Scene:
    world: World
    prompts: dict[str, Prompt]


@pytest.fixture
async def scene(resources: Resources, migrated: PostgresServer) -> Scene:
    """ChatGPT answers, days before now in brackets; `found` are the retrieved pages:

      a1 (1)  "Best SOC providers India", "soc pricing"   found own, guide, rival; cites own
      a2 (2)  "best  soc providers india ", "MSSP list"   found guide, rival; cites rival
      b3 (3)  "Best SOC providers India"                  found wiki; cites own, wiki
      b4 (4)  "Best SOC providers India"                  nothing stored; cites nothing
      a5 (5)  "soc pricing"
      a6 (6)  "Eventus Security vs CyberNX"
      a10 (10) "Best SOC providers India", "best soc providers india" (twice: once)  found guide
    Left out: an invalid answer of `a` (2), the branded prompt's answer (2), a Gemini answer (1),
    each issuing the best query."""
    world = await make_world(resources, migrated)
    prompts = {
        "a": await add_prompt(migrated, world.project, "Best managed SOC providers?"),
        "b": await add_prompt(migrated, world.project, "How much does a managed SOC cost?"),
        "brand": await add_prompt(
            migrated, world.project, "Is Eventus Security any good?", branded=True
        ),
    }
    own, rival = world.own_cite(), world.rival_cite()
    guide, wiki = Cite(GUIDE), Cite(WIKI)

    async def add(prompt: str, days: float, **kw: Any) -> None:
        await answer(migrated, world, prompts[prompt], days_ago=days, **kw)

    await add(
        "a",
        1,
        fan_out=["Best SOC providers India", "soc pricing"],
        cites=[own],
        found=[own, guide, rival],
    )
    await add(
        "a",
        2,
        fan_out=["best  soc providers india ", "MSSP list"],
        cites=[rival],
        found=[guide, rival],
    )
    await add("b", 3, fan_out=["Best SOC providers India"], cites=[own, wiki], found=[wiki])
    await add("b", 4, fan_out=["Best SOC providers India"], found_stored=False)
    await add("a", 5, fan_out=["soc pricing"])
    await add("a", 6, fan_out=["Eventus Security vs CyberNX"])
    await add(
        "a", 10, fan_out=["Best SOC providers India", "best soc providers india"], found=[guide]
    )
    await add("a", 2, fan_out=[BEST], valid=False)
    await add("brand", 2, fan_out=[BEST])
    await add("a", 1, engine="gemini_web", fan_out=[BEST])
    return Scene(world, prompts)


async def _get(
    world: World, api: httpx.AsyncClient, text: str = BEST, **params: Any
) -> httpx.Response:
    return await api.get(
        world.url("ai", "fanout-queries", "detail"),
        params={"normalized_text": text, **params},
        headers=world.owner.headers,
    )


async def _data(world: World, api: httpx.AsyncClient, text: str = BEST) -> dict[str, Any]:
    response = await _get(world, api, text)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_detail_of_a_query(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene.world, api)
    assert response.status_code == 200, response.text
    data, meta = response.json()["data"], response.json()["meta"]

    assert data["query_text"] == "Best SOC providers India"
    assert data["normalized_text"] == BEST
    assert data["engine_code"] == "chatgpt_web"
    assert data["observations"] == 5
    assert data["first_seen_at"] < data["last_seen_at"]
    assert data["added_words"] == ["india"]
    assert data["brands"] == []
    assert (meta["answers"], meta["answers_with_fanout"], meta["answers_truncated"]) == (7, 7, 0)
    assert meta["engine_codes"] == ["chatgpt_web"]


async def test_the_wording_names_the_brands_and_adds_words(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    data = await _data(scene.world, api, "eventus security vs cybernx")

    assert data["observations"] == 1
    assert data["added_words"] == ["eventus", "security", "cybernx"]
    assert data["brands"] == [
        {"entity_id": str(scene.world.own), "name": "Eventus Security", "role": "own"},
        {"entity_id": str(scene.world.rival), "name": "CyberNX", "role": "competitor"},
    ]


async def test_prompts_and_co_issued_are_ordered_and_capped(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    """51 prompts each have one answer issuing the query; the first also issued 12 others."""
    world = await make_world(resources, migrated)
    for number in range(51):
        prompt = await add_prompt(migrated, world.project, f"Prompt {number:02d} about SOC?")
        others = [f"other {n:02d}" for n in range(1, 13)] if number == 0 else []
        await answer(
            migrated, world, prompt, days_ago=1, fan_out=["capped query", *others], cites=[]
        )

    data = await _data(world, api, "capped query")

    assert data["observations"] == 51
    assert [p["text"] for p in data["prompts"]] == [
        f"Prompt {number:02d} about SOC?" for number in range(50)
    ]
    assert {p["observations"] for p in data["prompts"]} == {1}
    assert [c["normalized_text"] for c in data["co_issued"]] == [
        f"other {n:02d}" for n in range(1, 11)
    ]
    assert {c["observations"] for c in data["co_issued"]} == {1}


async def test_prompts_and_co_issued_most_answers_first(
    api: httpx.AsyncClient, scene: Scene
) -> None:
    data = await _data(scene.world, api)

    assert [(p["text"], p["observations"]) for p in data["prompts"]] == [
        ("Best managed SOC providers?", 3),
        ("How much does a managed SOC cost?", 2),
    ]
    assert data["prompts"][0]["prompt_id"] == str(scene.prompts["a"].id)
    assert [
        (c["query_text"], c["normalized_text"], c["observations"]) for c in data["co_issued"]
    ] == [
        ("MSSP list", "mssp list", 1),
        ("soc pricing", "soc pricing", 1),
    ]


async def test_pages_count_retrieved_and_cited(api: httpx.AsyncClient, scene: Scene) -> None:
    data = await _data(scene.world, api)

    assert [
        (p["url"], p["registrable_domain"], p["domain_role"], p["retrieved"], p["cited"])
        for p in data["pages"]
    ] == [
        (GUIDE, "example.org", "third_party", 3, 0),
        (RIVAL, "cybernx.com", "competitor", 2, 1),
        (WIKI, "wikipedia.org", "third_party", 1, 1),
        (OWN, "eventussecurity.com", "own", 1, 1),
    ]
    assert all(isinstance(page["url_id"], int) for page in data["pages"])
    # Answers a1 and b3 reached the own site (b3 cited it without listing it); a1 and b3 cited it.
    # b4 stored no pages and cited nothing: it is not read as an answer that did not retrieve it.
    assert data["own"] == {"answers": 5, "retrieved": 2, "cited": 2, "answers_with_retrieval": 4}


async def test_pages_are_capped_at_twenty(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world = await make_world(resources, migrated)
    prompt = await add_prompt(migrated, world.project, "Best managed SOC providers?")
    found = [Cite(f"https://pages.example.net/p{number:02d}") for number in range(25)]
    await answer(migrated, world, prompt, days_ago=1, fan_out=["wide"], found=found)

    data = await _data(world, api, "wide")

    assert len(data["pages"]) == 20
    assert {page["retrieved"] for page in data["pages"]} == {1}


async def test_weeks_cover_the_window(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene.world, api)
    data, window = response.json()["data"], response.json()["meta"]["window"]
    first, last = date.fromisoformat(window["from"]), date.fromisoformat(window["to"])
    monday = first - timedelta(days=first.weekday())
    expected = [monday + timedelta(weeks=n) for n in range((last - monday).days // 7 + 1)]

    assert [date.fromisoformat(week["week_start"]) for week in data["weeks"]] == expected
    assert sum(week["observations"] for week in data["weeks"]) == 5
    assert sum(week["answers"] for week in data["weeks"]) == 7
    assert all(week["observations"] <= week["answers"] for week in data["weeks"])


async def test_unknown_text_is_404(api: httpx.AsyncClient, scene: Scene) -> None:
    unknown = await _get(scene.world, api, "no such query")
    other = scene.world.url("ai", "fanout-queries", "detail").replace(
        str(scene.world.project.id), str(uuid.uuid4())
    )
    missing = await api.get(
        other, params={"normalized_text": BEST}, headers=scene.world.owner.headers
    )

    assert problem(unknown) == problem(missing) == (404, "not_found")


async def test_text_is_required(api: httpx.AsyncClient, scene: Scene) -> None:
    blank = await _get(scene.world, api, "")
    absent = await api.get(
        scene.world.url("ai", "fanout-queries", "detail"), headers=scene.world.owner.headers
    )

    assert problem(blank) == problem(absent) == (422, "validation_failed")


async def test_engine_without_fanout_is_422(api: httpx.AsyncClient, scene: Scene) -> None:
    gemini = await _get(scene.world, api, **{"filter[engine_code_in]": "gemini_web"})

    assert problem(gemini) == (422, "engine_has_no_fanout")
    assert gemini.json()["engine_codes"] == ["gemini_web"]


async def test_the_scope_narrows_the_answers(api: httpx.AsyncClient, scene: Scene) -> None:
    one = await _get(scene.world, api, **{"filter[prompt_id]": str(scene.prompts["b"].id)})
    branded = await _get(scene.world, api, include_branded="true")
    market = await _get(scene.world, api, **{"filter[country_iso]": "DE"})

    assert one.json()["data"]["observations"] == 2
    assert branded.json()["data"]["observations"] == 6
    assert problem(market) == (404, "not_found")


async def test_a_viewer_may_read_it(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    viewer = await member(resources, migrated, scene.world.workspace, "viewer")
    response = await api.get(
        scene.world.url("ai", "fanout-queries", "detail"),
        params={"normalized_text": BEST},
        headers=viewer.headers,
    )

    assert response.status_code == 200, response.text


async def test_a_full_project_reads_as_many_statements_as_a_small_one(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    """Every aggregate is one grouped statement, so more answers, prompts and pages read the same
    number of statements."""
    full = await full_project(resources, migrated, fan_out=True)
    # A first request of a caller also touches its session: read once before counting.
    await _get(scene.world, api, "soc pricing")
    await _get(full, api, "soc pricing")
    with statements(resources) as small:
        await _get(scene.world, api, "soc pricing")
    with statements(resources) as large:
        response = await _get(full, api, "soc pricing")

    assert response.status_code == 200, response.text
    assert response.json()["data"]["observations"] > 900
    assert len(large) == len(small), large
