"""`backfill-retrieval-results`: the retrieved pages of answers stored before `ai.retrieval_results`
existed, read again from their stored bodies. As `app_worker`, with no provider."""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import Sequence
from typing import Any

import pytest

from idraft import cli
from idraft.collectors.ai_prompt_ingest import ingest
from idraft.collectors.retrieval_backfill import RetrievalBackfillReport, backfill_retrieved
from idraft.storage.raw import compress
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
from tests.collectors.support import Project, another_project
from tests.collectors.test_fetching import MemoryStore
from tests.conftest import PostgresServer
from tests.test_cli import _run

CITED = "https://cited.example/guide/"


@pytest.fixture
async def world(migrated: PostgresServer, worker_db: Ledger) -> AiWorld:
    return await make_ai_world(migrated)


def _body(text: str, pages: Sequence[str]) -> bytes:
    """A ChatGPT answer citing `CITED` whose search returned `pages`."""
    document = json.loads(chatgpt_answer(text, [CITED]))
    document["tasks"][0]["result"][0]["search_results"] = [
        {"type": "chatgpt_search_result", "url": url, "title": f"Title of {url}"} for url in pages
    ]
    return json.dumps(document).encode()


async def _ingested(
    worker_db: Ledger,
    pg: PostgresServer,
    project: Project,
    store: MemoryStore,
    text: str,
    pages: Sequence[str],
) -> int:
    """One answer stored and ingested; returns its observation id."""
    prompt = await add_prompt(pg, project, f"Question for {text}")
    task_id = await fetched_ai_task(worker_db, pg, project, prompt, _body(text, pages), store)
    await ingest(worker_db, store)
    row = await fetchrow(
        pg, "SELECT id FROM ai.observations WHERE collection_task_id = $1", task_id
    )
    return int(row["id"])


async def _rows(pg: PostgresServer, observation_id: int) -> list[dict[str, Any]]:
    rows = await fetch(
        pg,
        "SELECT * FROM ai.retrieval_results WHERE observation_id = $1 ORDER BY result_index",
        observation_id,
    )
    return [dict(row) for row in rows]


async def _forget(pg: PostgresServer, observation_id: int) -> None:
    await execute(pg, "DELETE FROM ai.retrieval_results WHERE observation_id = $1", observation_id)


async def test_backfill_fills_an_answer_ingested_before_the_table(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store = MemoryStore()
    observation_id = await _ingested(
        worker_db,
        migrated,
        world.project,
        store,
        "Acme runs a SOC.",
        [f"https://{OWN_HOST}/soc/", CITED, "https://other.example/"],
    )
    before = await _rows(migrated, observation_id)
    assert len(before) == 3
    await _forget(migrated, observation_id)

    report = await backfill_retrieved(worker_db, store)

    assert report == RetrievalBackfillReport(candidates=1, written=1, skipped=0)
    assert await _rows(migrated, observation_id) == before
    assert [(row["domain_role"], row["was_cited"]) for row in before] == [
        ("own", False),
        ("third_party", True),
        ("third_party", False),
    ]


async def test_backfill_is_safe_to_run_twice(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store = MemoryStore()
    observation_id = await _ingested(
        worker_db, migrated, world.project, store, "Acme runs a SOC.", ["https://a.example/"]
    )
    await _forget(migrated, observation_id)

    first = await backfill_retrieved(worker_db, store)
    second = await backfill_retrieved(worker_db, store)

    assert first.written == 1
    assert second == RetrievalBackfillReport(candidates=0, written=0, skipped=0)
    assert len(await _rows(migrated, observation_id)) == 1


async def test_backfill_keeps_to_one_project(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store = MemoryStore()
    other = await another_project(migrated, world.project)
    mine = await _ingested(
        worker_db, migrated, world.project, store, "Mine runs a SOC.", ["https://a.example/"]
    )
    theirs = await _ingested(
        worker_db, migrated, other, store, "Theirs runs a SOC.", ["https://b.example/"]
    )
    await _forget(migrated, mine)
    await _forget(migrated, theirs)

    report = await backfill_retrieved(worker_db, store, project_id=world.project.id)

    assert report == RetrievalBackfillReport(candidates=1, written=1, skipped=0)
    assert len(await _rows(migrated, mine)) == 1
    assert await _rows(migrated, theirs) == []


async def test_unreadable_body_is_skipped_and_the_rest_are_filled(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store = MemoryStore()
    ruined = await _ingested(
        worker_db, migrated, world.project, store, "Ruined runs a SOC.", ["https://a.example/"]
    )
    kept = await _ingested(
        worker_db, migrated, world.project, store, "Kept runs a SOC.", ["https://b.example/"]
    )
    await _forget(migrated, ruined)
    await _forget(migrated, kept)
    key = (
        await fetchrow(
            migrated,
            "SELECT p.object_key FROM ai.observations o JOIN ops.raw_payloads p "
            "ON p.id = o.raw_payload_id WHERE o.id = $1",
            ruined,
        )
    )["object_key"]
    store.objects[key] = compress(b'{"another": "payload"}')

    report = await backfill_retrieved(worker_db, store)

    assert report == RetrievalBackfillReport(candidates=2, written=1, skipped=1)
    assert await _rows(migrated, ruined) == []
    assert len(await _rows(migrated, kept)) == 1


async def test_answer_of_another_shape_is_skipped(
    worker_db: Ledger, migrated: PostgresServer, world: AiWorld
) -> None:
    store = MemoryStore()
    observation_id = await _ingested(
        worker_db, migrated, world.project, store, "Odd runs a SOC.", ["https://a.example/"]
    )
    await _forget(migrated, observation_id)
    key = (
        await fetchrow(
            migrated,
            "SELECT p.object_key, p.sha256 FROM ai.observations o JOIN ops.raw_payloads p "
            "ON p.id = o.raw_payload_id WHERE o.id = $1",
            observation_id,
        )
    )["object_key"]
    odd = json.dumps({"tasks": "not a list"}).encode()
    await execute(
        migrated,
        "UPDATE ops.raw_payloads SET sha256 = $2 WHERE object_key = $1",
        key,
        hashlib.sha256(odd).digest(),
    )
    store.objects[key] = compress(odd)

    report = await backfill_retrieved(worker_db, store)

    assert report == RetrievalBackfillReport(candidates=1, written=0, skipped=1)


def test_cli_reports_the_counts(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    project = uuid.uuid4()
    seen: list[uuid.UUID | None] = []

    async def fake(settings: object, project_id: uuid.UUID | None) -> RetrievalBackfillReport:
        seen.append(project_id)
        return RetrievalBackfillReport(candidates=7, written=5, skipped=2)

    monkeypatch.setattr(cli, "backfill_retrieval_results", fake)
    monkeypatch.setattr(cli, "load_settings", lambda: object())

    code, out, _ = _run(
        monkeypatch,
        capsys,
        ["backfill-retrieval-results", "--project", str(project)],
        database_url=None,
    )

    assert code == 0
    assert out == "answers to read: 7\nanswers filled: 5\nleft as they were: 2\n"
    assert seen == [project]
