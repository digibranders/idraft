"""Brands no tracked entity claims: written when an answer is ingested, replaced when its facts
are derived again, and only reported on a dry run."""

from __future__ import annotations

from typing import Any

import pytest

from idraft import cli
from idraft.collectors.ai_prompt_ingest import ingest
from idraft.config.settings import to_sqlalchemy_url
from tests.api.auth.support import execute, fetch
from tests.collectors.ai_support import (
    AiWorld,
    add_prompt,
    chatgpt_answer,
    fetched_ai_task,
    make_ai_world,
)
from tests.collectors.rank_support import Ledger
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

# Eventus Security is the own brand of the world; the other two names are nobody's.
TEXT = (
    "Top managed SOC providers:\n\n"
    "1. **Eventus Security** - 24/7 monitoring.\n"
    "2. **Zeta Guard** - fast onboarding.\n"
    "3. **Orbit Shield** - low cost.\n"
)


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> AiWorld:
    return await make_ai_world(migrated)


async def _ingested(worker_db: Ledger, pg: PostgresServer, world: AiWorld) -> int:
    store = MemoryStore()
    prompt = await add_prompt(pg, world.project, "Which managed SOC providers are best?")
    await fetched_ai_task(worker_db, pg, world.project, prompt, chatgpt_answer(TEXT, []), store)
    await ingest(worker_db, store)
    rows = await fetch(pg, "SELECT id FROM ai.observations WHERE project_id = $1", world.project.id)
    assert len(rows) == 1
    observation_id: int = rows[0]["id"]
    return observation_id


async def _brands(pg: PostgresServer, observation_id: int) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        "SELECT brand_key, display_name, mention_count, rule, is_current, derivation_id, "
        "is_recommended "
        "FROM ai.observation_brands WHERE observation_id = $1 "
        "ORDER BY derivation_id, first_char_offset",
        observation_id,
    )
    return [dict(row) for row in rows]


async def _stale(pg: PostgresServer, world: AiWorld) -> None:
    await execute(
        pg,
        "UPDATE ai.derivations SET extractor_version = 2 WHERE project_id = $1",
        world.project.id,
    )


async def test_ingest_writes_the_names_no_tracked_entity_claims(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)

    brands = await _brands(migrated, observation_id)

    # The own brand is tracked, so it is not a brand here; the two others are, in text order.
    assert [(b["brand_key"], b["display_name"], b["rule"]) for b in brands] == [
        ("zeta guard", "Zeta Guard", "list_lead"),
        ("orbit shield", "Orbit Shield", "list_lead"),
    ]
    assert all(b["is_current"] and b["mention_count"] == 1 for b in brands)


async def test_a_dry_run_reports_the_brands_and_writes_nothing(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)
    await _stale(migrated, world)
    before = await _brands(migrated, observation_id)

    report = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=True
    )

    assert report is not None
    assert report.brands == 2
    assert dict(report.top_brands) == {"Zeta Guard": 1, "Orbit Shield": 1}
    assert await _brands(migrated, observation_id) == before


async def test_a_run_replaces_the_brands_and_keeps_the_old_rows_as_history(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)
    await _stale(migrated, world)

    report = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=False
    )

    assert report is not None
    brands = await _brands(migrated, observation_id)
    old = [b for b in brands if not b["is_current"]]
    new = [b for b in brands if b["is_current"]]
    assert [b["brand_key"] for b in old] == [b["brand_key"] for b in new]
    assert {b["derivation_id"] for b in old}.isdisjoint({b["derivation_id"] for b in new})
    assert len(new) == 2

    again = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=False
    )
    assert again is not None
    assert again.candidates == 0
    assert await _brands(migrated, observation_id) == brands


async def test_the_recommendation_of_each_brand_is_stored_and_reported(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    observation_id = await _ingested(worker_db, migrated, world)

    brands = await _brands(migrated, observation_id)
    own = await fetch(
        migrated,
        "SELECT is_recommended FROM ai.entity_mentions WHERE observation_id = $1 AND role = 'own'",
        observation_id,
    )

    # The three names are the first places of a numbered list a suggestion line introduces
    assert [b["is_recommended"] for b in brands] == [True, True]
    assert [row["is_recommended"] for row in own] == [True]

    await _stale(migrated, world)
    report = await cli.rederive_facts(
        to_sqlalchemy_url(migrated.url("migrator")), world.project.id, dry_run=True
    )
    assert report is not None
    assert dict(report.recommended_brands) == {"Zeta Guard": 1, "Orbit Shield": 1}
