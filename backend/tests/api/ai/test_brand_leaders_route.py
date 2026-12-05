"""`GET .../ai/brands/leaders`: the brands named or recommended most, over the scope the
prompts summary reads. Answers are written straight into the tables with the tracked entities
each names, and the names no tracked entity claims beside them, so every number is worked by
hand."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

import httpx

from idraft.api.resources import Resources
from tests.api.ai.summary_support import Summary
from tests.api.ai.test_summary_comentions import _at
from tests.api.ai.test_summary_entity_series import Named, _write_named
from tests.api.ai.test_summary_pooling import _base_week, _project, _span
from tests.api.auth.support import execute
from tests.api.keywords.support import project_url
from tests.conftest import PostgresServer


def _window() -> dict[str, str]:
    week = _base_week()
    return _span(week, week + timedelta(days=6))


async def _leaders(world: Summary, api: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    response = await api.get(
        project_url(world.workspace, world.project.id, "ai", "brands", "leaders"),
        params={**_window(), **params},
        headers=world.owner.headers,
    )
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _found(
    migrated: PostgresServer,
    world: Summary,
    prompts: Sequence[str],
    key: str,
    name: str,
    *,
    rule: str = "list_lead",
    recommended: bool | None = None,
) -> None:
    """The name `key` on every answer of the prompts."""
    await execute(
        migrated,
        "INSERT INTO ai.observation_brands (observation_id, observed_at, brand_key, "
        "derivation_id, workspace_id, project_id, engine_code, display_name, mention_count, "
        "first_char_offset, rule, is_recommended) SELECT f.observation_id, f.observed_at, $2, "
        "f.derivation_id, f.workspace_id, f.project_id, f.engine_code, $3, 1, 0, $4, $5 "
        "FROM ai.observation_facts f WHERE f.project_id = $1 AND f.prompt_id = ANY($6::uuid[])",
        world.project.id,
        key,
        name,
        rule,
        recommended,
        [world.prompts[prompt].id for prompt in prompts],
    )


async def _three_answers(
    resources: Resources, migrated: PostgresServer
) -> tuple[Summary, datetime]:
    """Prompt `a` names the own brand and the rival, `b` the own brand, `c` nobody."""
    world = await _project(resources, migrated, ["a", "b", "c"])
    await _write_named(
        migrated,
        world,
        [
            Named("a", _at(), (world.own, world.rival)),
            Named("b", _at(1), (world.own,)),
            Named("c", _at(2)),
        ],
    )
    return world, _at()


def _rows(body: dict[str, Any]) -> list[tuple[str, int, int]]:
    return [(row["kind"], row["count"], row["rank"]) for row in body["data"]]


async def test_tracked_and_found_brands_are_ranked_in_one_list_with_shares_of_the_total(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world, _ = await _three_answers(resources, migrated)
    await _found(migrated, world, ["a", "b", "c"], "wipro", "Wipro")
    # Named once, by no list rule: not a brand yet
    await _found(migrated, world, ["a"], "noise", "Noise", rule="proper_noun")

    body = await _leaders(world, api)

    assert _rows(body) == [("other", 3, 1), ("own", 2, 2), ("competitor", 1, 3)]
    assert body["data"][0]["name"] == "Wipro"
    assert [round(row["share"], 4) for row in body["data"]] == [0.5, 0.3333, 0.1667]
    meta = body["meta"]
    assert (meta["measure"], meta["total"], meta["ranked"]) == ("mentions", 6, 3)
    assert (meta["own"]["rank"], meta["own"]["count"]) == (2, 2)


async def test_the_list_is_cut_to_the_limit_and_the_own_brand_keeps_its_rank(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world, _ = await _three_answers(resources, migrated)
    await _found(migrated, world, ["a", "b", "c"], "wipro", "Wipro")
    await _found(migrated, world, ["a", "b", "c"], "tcs", "TCS")

    body = await _leaders(world, api, limit=1)

    assert len(body["data"]) == 1
    assert (body["meta"]["own"]["rank"], body["meta"]["ranked"], body["meta"]["total"]) == (
        3,
        4,
        9,
    )


async def test_recommendations_count_the_answers_that_recommend_each_brand(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world, _ = await _three_answers(resources, migrated)
    await _found(migrated, world, ["a", "b"], "wipro", "Wipro", recommended=True)
    await _found(migrated, world, ["c"], "wipro", "Wipro", recommended=False)
    # The own brand is recommended in the answer of prompt `a`
    await execute(
        migrated,
        "UPDATE ai.entity_mentions SET is_recommended = (prompt_id_of.id = $3) "
        "FROM (SELECT f.observation_id AS oid, f.prompt_id AS id FROM ai.observation_facts f "
        "WHERE f.project_id = $1) AS prompt_id_of WHERE ai.entity_mentions.observation_id = "
        "prompt_id_of.oid AND ai.entity_mentions.project_id = $1 "
        "AND ai.entity_mentions.entity_id = $2",
        world.project.id,
        world.own,
        world.prompts["a"].id,
    )

    body = await _leaders(world, api, measure="recommendations")

    assert _rows(body) == [("other", 2, 1), ("own", 1, 2)]
    assert body["meta"]["total"] == 3


async def test_an_invalid_answer_names_and_recommends_nobody(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world = await _project(resources, migrated, ["a", "b"])
    await _write_named(
        migrated,
        world,
        [Named("a", _at(), (world.rival,)), Named("b", _at(1), (world.rival,), valid=False)],
    )
    await _found(migrated, world, ["a", "b"], "wipro", "Wipro")

    body = await _leaders(world, api)

    # One valid answer each: a tie, ranked by name
    assert sorted(row[:2] for row in _rows(body)) == [("competitor", 1), ("other", 1)]
    assert body["meta"]["total"] == 2


async def test_coverage_says_how_many_answers_an_extractor_that_reads_names_derived(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world, _ = await _three_answers(resources, migrated)

    before = await _leaders(world, api)
    await execute(
        migrated,
        "UPDATE ai.derivations SET extractor_version = 4 WHERE project_id = $1",
        world.project.id,
    )
    after = await _leaders(world, api)

    assert before["meta"]["coverage"] == {"answers": 3, "read": 0}
    assert after["meta"]["coverage"] == {"answers": 3, "read": 3}


async def test_a_scope_with_no_answer_still_returns_the_own_brand_with_nothing(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world = await _project(resources, migrated, ["a"])

    body = await _leaders(world, api)

    assert body["data"] == []
    assert (body["meta"]["total"], body["meta"]["ranked"]) == (0, 0)
    assert body["meta"]["own"]["count"] == 0
    assert uuid.UUID(body["meta"]["own"]["entity_id"]) == world.own


async def test_a_brand_is_shown_under_the_spelling_most_answers_use(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    world, _ = await _three_answers(resources, migrated)
    # One answer wrote a longer spelling, which sorts last: the two that agree win, not the sort
    await _found(migrated, world, ["a"], "wipro", "Wipro\\")
    await _found(migrated, world, ["b", "c"], "wipro", "Wipro")

    body = await _leaders(world, api)

    assert [row["name"] for row in body["data"] if row["kind"] == "other"] == ["Wipro"]
