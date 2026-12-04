"""The pages an answer's search returned, stored beside its citations (`ai.retrieval_results`).
As `app_worker`, on small ChatGPT answers built for the purpose."""

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any

import pytest

from idraft.collectors.ai_prompt_ingest import ingest
from idraft.collectors.ingest_waits import IngestReport
from tests.api.auth.support import execute, fetch, fetchrow
from tests.collectors.ai_support import (
    OWN_HOST,
    AiWorld,
    add_prompt,
    chatgpt_answer,
    fetched_ai_task,
    make_ai_world,
)
from tests.collectors.rank_support import Ledger
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer

QUESTION = "What are the best managed SOC providers in India?"
TEXT = "Acme SOC runs a 24x7 security operations centre in Mumbai and Pune."
CITED = "https://cited.example/guide/"


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> AiWorld:
    return await make_ai_world(migrated)


def _body(search_results: Sequence[Any] | None, cited: Sequence[str] = (CITED,)) -> bytes:
    """A ChatGPT answer citing `cited` whose search returned `search_results`."""
    document = json.loads(chatgpt_answer(TEXT, cited))
    if search_results is not None:
        document["tasks"][0]["result"][0]["search_results"] = list(search_results)
    return json.dumps(document).encode()


def _hit(url: str | None, title: str = "A page") -> dict[str, Any]:
    return {"type": "chatgpt_search_result", "url": url, "title": title}


async def _ingest(
    worker_db: Ledger, pg: PostgresServer, world: AiWorld, body: bytes
) -> tuple[MemoryStore, int, int]:
    """The answer stored and ingested: the store, the task and the observation ids."""
    store = MemoryStore()
    prompt = await add_prompt(pg, world.project, QUESTION)
    task_id = await fetched_ai_task(worker_db, pg, world.project, prompt, body, store)
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    row = await fetchrow(
        pg, "SELECT id FROM ai.observations WHERE collection_task_id = $1", task_id
    )
    return store, task_id, row["id"]


async def _rows(pg: PostgresServer, observation_id: int) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        "SELECT r.*, u.canonical_url AS url FROM ai.retrieval_results r "
        "JOIN core.urls u ON u.id = r.url_id "
        "WHERE r.observation_id = $1 ORDER BY r.result_index",
        observation_id,
    )
    return [dict(row) for row in rows]


async def test_ingest_writes_retrieved_pages(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    body = _body(
        [_hit("https://a.example/one/", "One"), _hit("https://b.example/two/", "Two"), _hit(None)]
    )

    _, _, observation_id = await _ingest(worker_db, migrated, world, body)

    rows = await _rows(migrated, observation_id)
    assert [(row["result_index"], row["url"], row["title"]) for row in rows] == [
        (1, "https://a.example/one", "One"),
        (2, "https://b.example/two", "Two"),
    ]
    assert {row["project_id"] for row in rows} == {world.project.id}
    assert {row["workspace_id"] for row in rows} == {world.project.workspace_id}
    assert {row["engine_code"] for row in rows} == {"chatgpt_web"}
    assert {row["domain_role"] for row in rows} == {"third_party"}
    assert {row["role_entity_id"] for row in rows} == {None}


async def test_cited_page_is_flagged(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    body = _body([_hit("https://a.example/"), _hit(CITED + "?utm_source=chatgpt.com")])

    _, _, observation_id = await _ingest(worker_db, migrated, world, body)

    rows = await _rows(migrated, observation_id)
    assert [(row["url"], row["was_cited"]) for row in rows] == [
        ("https://a.example/", False),
        ("https://cited.example/guide", True),
    ]


async def test_own_page_gets_the_own_role(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    body = _body([_hit(f"https://{OWN_HOST}/services/"), _hit("https://a.example/")])

    _, _, observation_id = await _ingest(worker_db, migrated, world, body)

    rows = await _rows(migrated, observation_id)
    assert [(row["domain_role"], row["role_entity_id"]) for row in rows] == [
        ("own", world.own),
        ("third_party", None),
    ]


async def test_answer_without_search_results_still_lands(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    _, _, observation_id = await _ingest(worker_db, migrated, world, _body(None))

    assert await _rows(migrated, observation_id) == []
    row = await fetchrow(
        migrated, "SELECT count(*) AS n FROM ai.citations WHERE observation_id = $1", observation_id
    )
    assert row["n"] == 1


async def test_unreadable_result_does_not_fail_the_answer(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    body = _body(
        ["not an object", _hit("javascript:void(0)"), _hit(""), _hit("https://a.example/")]
    )

    _, _, observation_id = await _ingest(worker_db, migrated, world, body)

    assert [row["url"] for row in await _rows(migrated, observation_id)] == ["https://a.example/"]


async def test_second_ingest_writes_nothing_more(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store, task_id, observation_id = await _ingest(
        worker_db, migrated, world, _body([_hit("https://a.example/"), _hit("https://b.example/")])
    )
    await execute(
        migrated, "UPDATE ops.collection_tasks SET status = 'fetched' WHERE id = $1", task_id
    )

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    assert len(await _rows(migrated, observation_id)) == 2
