"""The pages ChatGPT retrieved while answering, by domain and by page (WP-57 BE-SOURCES-13),
read from `ai.retrieval_results`. The expected numbers are worked out by hand from the answers."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx
import pytest

from idraft.api.resources import Resources
from tests.api.ai.sources_support import (
    GUIDE,
    GUIDE_TOP,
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
from tests.api.auth.support import execute
from tests.api.entities.support import problem
from tests.collectors.ai_support import OWN_HOST, RIVAL_HOST, add_prompt
from tests.conftest import PostgresServer

ELSEWHERE = "https://other.example.net/x"


@dataclass(frozen=True)
class Scene:
    world: World


@pytest.fixture
async def scene(resources: Resources, migrated: PostgresServer) -> Scene:
    """ChatGPT answers, days before now in brackets; `found` are the pages its search retrieved:

      r1 a (1)  issued "q one", "q two"  found own, guide (title "Guide, new"), guide top,
                rival; cites own, guide, guide top
      r2 b (2)  issued "q one"           found own, guide ("Guide, old"), wiki; cites own
      r3 a (3)  issued "q three"         found guide top ("Top"), rival; cites rival
      r4 a (4)  issued "q one"           the provider listed 2 results, none stored
      r5 b (5)  issued nothing           cites own
    Left out: a superseded answer, a refusal and a branded prompt's answer, each retrieving a
    page of ELSEWHERE; a Gemini answer retrieving it too."""
    world = await make_world(resources, migrated)
    project = world.project
    a = await add_prompt(migrated, project, "Best managed SOC providers?")
    b = await add_prompt(migrated, project, "How much does a managed SOC cost?")
    brand = await add_prompt(migrated, project, "Is Eventus Security any good?", branded=True)
    own, rival = world.own_cite(), world.rival_cite()
    other = [Cite(ELSEWHERE)]

    await answer(
        migrated,
        world,
        a,
        days_ago=1,
        fan_out=["q one", "q two"],
        found=[own, Cite(GUIDE, title="Guide, new"), Cite(GUIDE_TOP), rival],
        cites=[own, Cite(GUIDE), Cite(GUIDE_TOP)],
    )
    await answer(
        migrated,
        world,
        b,
        days_ago=2,
        fan_out=["q one"],
        found=[own, Cite(GUIDE, title="Guide, old"), Cite(WIKI)],
        cites=[own],
    )
    await answer(
        migrated,
        world,
        a,
        days_ago=3,
        fan_out=["q three"],
        found=[Cite(GUIDE_TOP, title="Top"), rival],
        cites=[rival],
    )
    await answer(
        migrated,
        world,
        a,
        days_ago=4,
        fan_out=["q one"],
        found=[Cite(WIKI), Cite(GUIDE)],
        found_stored=False,
    )
    await answer(migrated, world, b, days_ago=5, fan_out=[], cites=[own])
    await answer(migrated, world, a, days_ago=6, fan_out=["q one"], found=other, superseded=True)
    await answer(migrated, world, a, days_ago=7, fan_out=["q one"], found=other, valid=False)
    await answer(migrated, world, brand, days_ago=8, fan_out=["q one"], found=other)
    await answer(migrated, world, a, days_ago=1, engine="gemini_web", found=other)
    return Scene(world)


async def _get(world: World, api: httpx.AsyncClient, **params: Any) -> httpx.Response:
    return await api.get(
        world.url("ai", "retrieval-results"), params=params, headers=world.owner.headers
    )


def _rows(response: httpx.Response) -> list[tuple[Any, ...]]:
    """(domain, role, retrieved, cited, pages, fanout_queries) of each row."""
    assert response.status_code == 200, response.text
    return [
        (
            row["registrable_domain"],
            row["domain_role"],
            row["retrieved"],
            row["cited"],
            row["pages"],
            row["fanout_queries"],
        )
        for row in response.json()["data"]
    ]


def _pages(response: httpx.Response) -> list[tuple[Any, ...]]:
    """(url, retrieved, cited, title) of each row."""
    assert response.status_code == 200, response.text
    return [
        (row["url"], row["retrieved"], row["cited"], row["title"])
        for row in response.json()["data"]
    ]


async def test_domains_by_answers_that_retrieved_them(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene.world, api)

    assert _rows(response) == [
        ("example.org", "third_party", 3, 1, 2, 3),
        (RIVAL_HOST, "competitor", 2, 1, 1, 3),
        (OWN_HOST, "own", 2, 2, 1, 2),
        ("wikipedia.org", "third_party", 1, 0, 1, 1),
    ]
    body = response.json()
    assert body["page"]["total"] == 4
    own = body["data"][2]
    assert own["role_entity_id"] == str(scene.world.own)
    assert own["url"] is own["url_id"] is own["title"] is None
    assert own["first_seen_at"] < own["last_seen_at"]
    assert body["meta"]["level"] == "domain"
    assert body["meta"]["engine_codes"] == ["chatgpt_web"]


async def test_pages_level(api: httpx.AsyncClient, scene: Scene) -> None:
    response = await _get(scene.world, api, level="page", sort="name")

    assert _pages(response) == [
        (RIVAL, 2, 1, None),
        (WIKI, 1, 0, None),
        (OWN, 2, 2, None),
        (GUIDE, 2, 1, "Guide, new"),
        (GUIDE_TOP, 2, 1, "Top"),
    ]
    first = response.json()["data"][0]
    assert first["pages"] is None
    assert first["url_id"] > 0
    assert first["registrable_domain"] == RIVAL_HOST
    assert response.json()["meta"]["level"] == "page"


async def test_cited_counts_an_answer_once(api: httpx.AsyncClient, scene: Scene) -> None:
    """r1 cites both pages of example.org: the domain is cited by one answer, its two pages by
    one answer each."""
    domains = await _get(scene.world, api, **{"filter[domain_role]": "third_party"})
    pages = await _get(scene.world, api, level="page", q="example.org")

    assert _rows(domains)[0] == ("example.org", "third_party", 3, 1, 2, 3)
    assert [row[1:3] for row in _pages(pages)] == [(2, 1), (2, 1)]


async def test_filter_by_role(api: httpx.AsyncClient, scene: Scene) -> None:
    rival = await _get(scene.world, api, **{"filter[domain_role]": "competitor"})
    two = await _get(scene.world, api, **{"filter[domain_role]": "own,competitor"})
    pages = await _get(
        scene.world, api, level="page", sort="name", **{"filter[domain_role]": "competitor"}
    )

    assert [row[:2] for row in _rows(rival)] == [(RIVAL_HOST, "competitor")]
    assert [row[0] for row in _rows(two)] == [RIVAL_HOST, OWN_HOST]
    assert [row[0] for row in _pages(pages)] == [RIVAL]


async def test_never_cited(api: httpx.AsyncClient, scene: Scene) -> None:
    domains = await _get(scene.world, api, **{"filter[cited]": "never"})
    pages = await _get(scene.world, api, level="page", **{"filter[cited]": "never"})
    refused = await _get(scene.world, api, **{"filter[cited]": "always"})

    assert _rows(domains) == [("wikipedia.org", "third_party", 1, 0, 1, 1)]
    assert [row[0] for row in _pages(pages)] == [WIKI]
    assert domains.json()["page"]["total"] == 1
    assert refused.status_code == 422


async def test_search_and_sort(api: httpx.AsyncClient, scene: Scene) -> None:
    world = scene.world

    def names(response: httpx.Response) -> list[str]:
        return [row[0] for row in _rows(response)]

    assert names(await _get(world, api, q="EXAMPLE")) == ["example.org"]
    # `_` and `%` are text, not wildcards: "e_a" would match "example" as a pattern.
    assert names(await _get(world, api, q="e_a")) == []
    assert names(await _get(world, api, q="%")) == []
    # A page is searched by its URL.
    top = await _get(world, api, level="page", q="/top")
    assert [row[0] for row in _pages(top)] == [GUIDE_TOP]
    assert (await _get(world, api, q="")).status_code == 422
    everything = ["example.org", RIVAL_HOST, OWN_HOST, "wikipedia.org"]
    assert names(await _get(world, api)) == everything
    assert names(await _get(world, api, sort="retrieved")) == [
        "wikipedia.org",
        RIVAL_HOST,
        OWN_HOST,
        "example.org",
    ]
    assert names(await _get(world, api, sort="-cited")) == [
        OWN_HOST,
        "example.org",
        RIVAL_HOST,
        "wikipedia.org",
    ]
    assert names(await _get(world, api, sort="cited")) == [
        "wikipedia.org",
        "example.org",
        RIVAL_HOST,
        OWN_HOST,
    ]
    assert names(await _get(world, api, sort="-fanout_queries")) == [
        "example.org",
        RIVAL_HOST,
        OWN_HOST,
        "wikipedia.org",
    ]
    assert names(await _get(world, api, sort="fanout_queries")) == [
        "wikipedia.org",
        OWN_HOST,
        "example.org",
        RIVAL_HOST,
    ]
    assert names(await _get(world, api, sort="name")) == [
        RIVAL_HOST,
        OWN_HOST,
        "example.org",
        "wikipedia.org",
    ]
    assert names(await _get(world, api, sort="-name")) == [
        "wikipedia.org",
        "example.org",
        OWN_HOST,
        RIVAL_HOST,
    ]
    assert (await _get(world, api, sort="volume")).status_code == 422
    second = await _get(world, api, limit=1, offset=1)
    assert names(second) == [RIVAL_HOST]
    assert second.json()["page"]["total"] == 4


async def test_fanout_queries_are_counted_distinct(api: httpx.AsyncClient, scene: Scene) -> None:
    """example.org was retrieved by r1 ("q one", "q two"), r2 ("q one") and r3 ("q three"): 4
    issued, 3 different. A page of r1 alone counts r1's queries."""
    domains = await _get(scene.world, api)
    wiki = await _get(scene.world, api, level="page", q="wikipedia")

    assert {row[0]: row[5] for row in _rows(domains)}["example.org"] == 3
    assert [row[1:3] for row in _pages(wiki)] == [(1, 0)]
    assert wiki.json()["data"][0]["fanout_queries"] == 1


async def test_answers_not_stored(api: httpx.AsyncClient, scene: Scene) -> None:
    """r4's provider listed 2 results and none is stored: it is counted as not stored, not as an
    answer that retrieved nothing. r5 never searched."""
    meta = (await _get(scene.world, api)).json()["meta"]

    assert (
        meta["answers"],
        meta["answers_with_fanout"],
        meta["answers_with_retrieval"],
        meta["answers_not_stored"],
    ) == (5, 4, 3, 1)
    assert meta["engines_without_fanout"]
    assert "chatgpt_web" not in meta["engines_without_fanout"]


async def test_engine_without_fanout_is_422(api: httpx.AsyncClient, scene: Scene) -> None:
    gemini = await _get(scene.world, api, **{"filter[engine_code_in]": "gemini_web"})
    mixed = await _get(scene.world, api, **{"filter[engine_code_in]": "chatgpt_web,google_ai_mode"})

    assert problem(gemini) == problem(mixed) == (422, "engine_has_no_fanout")
    assert gemini.json()["engine_codes"] == ["gemini_web"]


async def test_statement_count(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, scene: Scene
) -> None:
    """A full project's ChatGPT answers, each retrieving the pages it cites, read in as many
    statements as the small scene, at both levels."""
    full = await full_project(resources, migrated, fan_out=True)
    await execute(
        migrated,
        "INSERT INTO ai.retrieval_results (observation_id, observed_at, result_index, "
        "workspace_id, project_id, engine_code, url_id, domain_id, title, was_cited, "
        "domain_role, role_entity_id) SELECT observation_id, observed_at, citation_index, "
        "workspace_id, project_id, engine_code, url_id, domain_id, title, true, domain_role, "
        "role_entity_id FROM ai.citations WHERE project_id = $1 AND engine_code = 'chatgpt_web'",
        full.project.id,
    )
    for level in ("domain", "page"):
        await _get(scene.world, api, level=level)
        await _get(full, api, level=level, limit=200)
        with statements(resources) as small:
            await _get(scene.world, api, level=level)
        with statements(resources) as large:
            response = await _get(full, api, level=level, limit=200)

        assert response.status_code == 200, response.text
        assert response.json()["page"]["total"] > 0
        assert response.json()["meta"]["answers_not_stored"] == 0
        assert len(large) == len(small), large
