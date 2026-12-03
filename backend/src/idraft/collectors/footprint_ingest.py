"""Store one finished footprint read (WP-78): totals, answers, monthly history and competitor
counts per platform, in the caller's transaction, and mark the read done."""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Final
from uuid import UUID

from sqlalchemy import insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.db.tables import (
    footprint_answers,
    footprint_competitors,
    footprint_history,
    footprint_reads,
    footprint_totals,
)
from idraft.providers.dataforseo.llm_mentions import (
    CompareResult,
    HistoryResult,
    MentionAnswer,
    Platform,
    SearchResult,
    TargetTotals,
)

# How much of an answer is kept: enough for the drawer's excerpt, not the whole text.
EXCERPT_MAX: Final = 500
QUESTION_MAX: Final = 2000


@dataclass(frozen=True, slots=True)
class PlatformRead:
    """What the provider returned for one platform of one read."""

    platform: Platform
    location_code: int
    language_code: str
    # Responses the provider holds for this market, when it says (for the page's denominator).
    responses_in_market: int | None
    search: SearchResult
    totals: TargetTotals
    history: HistoryResult
    compare: CompareResult


def provider_key(platform: Platform, question: str) -> str:
    """The key an answer is stored under: the provider gives no id, so the question is it."""
    return hashlib.sha256(f"{platform}|{question.strip().lower()}".encode()).hexdigest()[:40]


async def store_read(
    db: AsyncSession,
    *,
    read_id: UUID,
    workspace_id: UUID,
    reads: Sequence[PlatformRead],
    cost_usd: Decimal,
    now: datetime,
) -> None:
    for platform_read in reads:
        platform = platform_read.platform
        # One row per question: a repeated one keeps the higher modeled demand.
        kept: dict[str, MentionAnswer] = {}
        for answer in platform_read.search.answers:
            key = provider_key(platform, answer.question)
            if key not in kept or answer.ai_search_volume > kept[key].ai_search_volume:
                kept[key] = answer
        await db.execute(
            insert(footprint_totals).values(
                read_id=read_id,
                platform=platform,
                workspace_id=workspace_id,
                market_location=platform_read.location_code,
                market_language=platform_read.language_code,
                answers_total=platform_read.totals.mentions,
                volume_total=platform_read.totals.ai_search_volume,
                responses_in_market=platform_read.responses_in_market,
                answers_stored=len(kept),
            )
        )
        if kept:
            await db.execute(
                insert(footprint_answers),
                [
                    {
                        "read_id": read_id,
                        "workspace_id": workspace_id,
                        "platform": platform,
                        "provider_key": key,
                        "question": answer.question[:QUESTION_MAX],
                        "answer_excerpt": answer.answer[:EXCERPT_MAX],
                        "ai_search_volume": answer.ai_search_volume,
                        "first_seen": answer.first_seen,
                        "last_seen": answer.last_seen,
                        "sources": [{"url": s.url, "title": s.title} for s in answer.sources],
                        "fan_out": list(answer.fan_out) if answer.fan_out else None,
                    }
                    for key, answer in kept.items()
                ],
            )
        history = {(p.year, p.month): p for p in platform_read.history.points}
        if history:
            await db.execute(
                insert(footprint_history),
                [
                    {
                        "read_id": read_id,
                        "platform": platform,
                        "year": p.year,
                        "month": p.month,
                        "workspace_id": workspace_id,
                        "answers": p.mentions,
                        "volume": p.ai_search_volume,
                    }
                    for p in history.values()
                ],
            )
        counts = {c.domain: c for c in platform_read.compare.counts}
        if counts:
            await db.execute(
                insert(footprint_competitors),
                [
                    {
                        "read_id": read_id,
                        "platform": platform,
                        "domain": c.domain,
                        "workspace_id": workspace_id,
                        "answers": c.mentions,
                        "volume": c.ai_search_volume,
                    }
                    for c in counts.values()
                ],
            )
    await db.execute(
        update(footprint_reads)
        .where(footprint_reads.c.workspace_id == workspace_id, footprint_reads.c.id == read_id)
        .values(state="done", cost_usd=cost_usd, finished_at=now, failure_kind=None)
    )
