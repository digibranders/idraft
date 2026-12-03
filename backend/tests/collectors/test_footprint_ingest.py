"""The ingest of a footprint read (WP-78 task 7), replayed with the two real reads the design
preview was built from: its numbers must come out of the stored rows, through the counting rules."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.footprint_ingest import PlatformRead, provider_key, store_read
from idraft.domain.footprint import Answer, Brand, Source, own_pages, summary
from idraft.providers.dataforseo.llm_mentions import (
    CompareResult,
    DomainCount,
    HistoryResult,
    MentionAnswer,
    MonthPoint,
    Platform,
    SearchResult,
    SourceLink,
    TargetTotals,
)
from tests.api.auth.support import Workspace, execute, fetch, fetchrow
from tests.collectors.footprint_support import captured, open_project
from tests.collectors.support import NOW
from tests.conftest import PostgresServer

Sessions = async_sessionmaker[AsyncSession]


def _day(text: str) -> date:
    return date.fromisoformat(text)


def _read_of(raw: dict[str, Any], platform: Platform) -> PlatformRead:
    prompts = [p for p in raw["prompts"] if p["p"] == platform]
    answers = tuple(
        MentionAnswer(
            platform=platform,
            question=p["q"],
            answer=p["a"],
            ai_search_volume=p["v"],
            first_seen=_day(p["f"]),
            last_seen=_day(p["l"]),
            sources=tuple(SourceLink(u, t) for u, t in p["s"]),
            fan_out=tuple(p["fo"]) if p["fo"] else None,
        )
        for p in prompts
    )
    points = tuple(MonthPoint(y, m, a, v) for y, m, a, v in raw["history"][platform])
    compare = (
        CompareResult(tuple(DomainCount(d, a, v) for d, a, v in raw["competitors"]), 0, None)
        if platform == "google"
        else CompareResult((), 0, None)
    )
    return PlatformRead(
        platform=platform,
        location_code=2356 if platform == "google" else 2840,
        language_code="en",
        responses_in_market=raw["coverage"][
            "India|en" if platform == "google" else "United States|en"
        ]["responses"],
        search=SearchResult(answers, 0, len(answers), None),
        totals=TargetTotals(len(prompts), sum(p["v"] for p in prompts), None),
        history=HistoryResult(points, 0, None),
        compare=compare,
    )


async def _store(
    pg: PostgresServer,
    sessions: Sessions,
    workspace: Workspace,
    project: uuid.UUID,
    raw: dict[str, Any],
) -> uuid.UUID:
    row = await fetchrow(
        pg,
        "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
        "location_code, language_code, estimate_usd) "
        "VALUES ($1, $2, 'manual', 'posted', $3, 2356, 'en', 1.632) RETURNING id",
        workspace.id,
        project,
        raw["site"],
    )
    read_id: uuid.UUID = row["id"]
    async with sessions() as db, db.begin():
        await store_read(
            db,
            read_id=read_id,
            workspace_id=workspace.id,
            reads=[_read_of(raw, "google"), _read_of(raw, "chat_gpt")],
            cost_usd=Decimal(str(raw["cost"])),
            now=NOW,
        )
    return read_id


async def _answers(pg: PostgresServer, read_id: uuid.UUID) -> list[Answer]:
    rows = await fetch(
        pg,
        "SELECT id, platform, question, ai_search_volume, first_seen, last_seen, sources, fan_out "
        "FROM ai.footprint_answers WHERE read_id = $1 ORDER BY platform, question",
        read_id,
    )
    import json

    def sources(value: Any) -> tuple[Source, ...]:
        loaded = json.loads(value) if isinstance(value, str) else value
        return tuple(Source(s["url"], s["title"]) for s in loaded)

    return [
        Answer(
            id=str(r["id"]),
            platform=r["platform"],
            question=r["question"],
            ai_search_volume=r["ai_search_volume"],
            first_seen=r["first_seen"],
            last_seen=r["last_seen"],
            sources=sources(r["sources"]),
            fan_out=None,
        )
        for r in rows
    ]


async def test_the_captured_read_of_eventussecurity_comes_out_of_the_stored_rows(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    raw = captured()
    read_id = await _store(migrated, worker_db, workspace, project, raw)

    row = await fetchrow(
        migrated,
        "SELECT state, cost_usd, finished_at FROM ai.footprint_reads WHERE id = $1",
        read_id,
    )
    assert (row["state"], row["cost_usd"]) == ("done", Decimal("1.177000"))
    totals = {
        r["platform"]: r
        for r in await fetch(
            migrated, "SELECT * FROM ai.footprint_totals WHERE read_id = $1", read_id
        )
    }
    assert (totals["google"]["answers_total"], totals["google"]["volume_total"]) == (82, 108930)
    assert (totals["chat_gpt"]["answers_total"], totals["chat_gpt"]["volume_total"]) == (12, 1645)
    assert (totals["google"]["answers_stored"], totals["chat_gpt"]["answers_stored"]) == (82, 12)
    assert totals["google"]["market_location"] == 2356
    history = await fetch(
        migrated,
        "SELECT platform, count(*) AS n FROM ai.footprint_history WHERE read_id = $1 GROUP BY 1",
        read_id,
    )
    assert {r["platform"]: r["n"] for r in history} == {"google": 16, "chat_gpt": 16}
    competitors = await fetch(
        migrated,
        "SELECT domain, answers, volume FROM ai.footprint_competitors "
        "WHERE read_id = $1 ORDER BY answers DESC",
        read_id,
    )
    assert [(r["domain"], r["answers"], r["volume"]) for r in competitors] == [
        tuple(c) for c in raw["competitors"]
    ]

    # The counting rules over the stored rows give the numbers of the preview's self-check.
    answers = await _answers(migrated, read_id)
    brand = Brand("eventussecurity.com", frozenset({"cybernx.com", "netnxt.com", "nxgsecure.com"}))
    day = date(2026, 12, 2)
    google = summary(answers, brand, "google", read_day=day)
    chat = summary(answers, brand, "chat_gpt", read_day=day)
    assert (google.answers, google.volume) == (82, 108930)
    assert (chat.answers, chat.volume) == (12, 1645)
    assert google.pages == 19
    assert own_pages(answers, brand, "google")[0].answers == 20
    assert summary(answers, brand, "all", read_day=day).volume is None
    assert len(own_pages(answers, brand, "all")) == 26
    # The strip equals the rows behind it.
    assert google.answers == sum(1 for a in answers if a.platform == "google")


async def test_the_captured_read_of_cleanstart_comes_out_of_the_stored_rows(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    raw = captured("fp-raw-cleanstart.js")
    read_id = await _store(migrated, worker_db, workspace, project, raw)

    answers = await _answers(migrated, read_id)
    brand = Brand("cleanstart.com", frozenset())
    day = date(2026, 12, 3)
    google = summary(answers, brand, "google", read_day=day)
    chat = summary(answers, brand, "chat_gpt", read_day=day)
    assert (google.answers, google.volume) == (9, 7710)
    assert (chat.answers, chat.volume) == (4, 17)
    assert (raw["totals"]["google"], raw["totals"]["chat_gpt"]) == (9, 4)
    none = await fetchrow(
        migrated, "SELECT count(*) AS n FROM ai.footprint_competitors WHERE read_id = $1", read_id
    )
    assert none["n"] == 0


async def test_an_answer_stored_twice_keeps_the_higher_demand_and_a_long_answer_is_cut(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await open_project(migrated)
    row = await fetchrow(
        migrated,
        "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
        "location_code, language_code, estimate_usd) "
        "VALUES ($1, $2, 'manual', 'posted', 'example.com', 2356, 'en', 1) RETURNING id",
        workspace.id,
        project,
    )
    base = MentionAnswer("google", "Same question", "x" * 900, 5, None, None, (), None)
    higher = MentionAnswer("google", " same QUESTION ", "short", 50, None, None, (), None)
    assert provider_key("google", base.question) == provider_key("google", higher.question)
    read = PlatformRead(
        "google",
        2356,
        "en",
        None,
        SearchResult((base, higher), 0, 2, None),
        TargetTotals(2, 55, None),
        HistoryResult((), 0, None),
        CompareResult((), 0, None),
    )
    async with worker_db() as db, db.begin():
        await store_read(
            db,
            read_id=row["id"],
            workspace_id=workspace.id,
            reads=[read],
            cost_usd=Decimal(1),
            now=NOW,
        )
    stored = await fetch(
        migrated,
        "SELECT ai_search_volume, length(answer_excerpt) AS n FROM ai.footprint_answers"
        " WHERE read_id = $1",
        row["id"],
    )
    assert [(r["ai_search_volume"], r["n"]) for r in stored] == [(50, 5)]


@pytest.fixture(autouse=True)
async def _clean(migrated: PostgresServer) -> None:
    await execute(migrated, "TRUNCATE ai.footprint_reads CASCADE")
