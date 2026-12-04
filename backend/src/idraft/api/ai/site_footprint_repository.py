"""Reads of the site footprint tables under the caller's row-level-security session (WP-78).

Every read is for one (project, brand): the latest `done` read of that brand and the rows behind
it. One brand's rows never reach another's, since each query names the brand's domain."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.db.tables import (
    footprint_answers,
    footprint_brands,
    footprint_competitors,
    footprint_history,
    footprint_reads,
    footprint_totals,
)
from idraft.domain.footprint import Answer, HistoryRow, Platform, Source


@dataclass(frozen=True, slots=True)
class ReadRow:
    id: UUID
    trigger: str
    finished_at: datetime
    cost_usd: Decimal | None


@dataclass(frozen=True, slots=True)
class TotalsRow:
    platform: Platform
    market_location: int
    market_language: str
    answers_total: int
    volume_total: int
    responses_in_market: int | None
    answers_stored: int


@dataclass(frozen=True, slots=True)
class StoredAnswer:
    answer: Answer
    excerpt: str


@dataclass(frozen=True, slots=True)
class CompetitorRow:
    platform: Platform
    domain: str
    answers: int
    volume: int


@dataclass(frozen=True, slots=True)
class ReadRows:
    read: ReadRow
    totals: list[TotalsRow]
    answers: list[StoredAnswer]
    history: list[HistoryRow]
    competitors: list[CompetitorRow]


@dataclass(frozen=True, slots=True)
class BrandRead:
    last_read_at: datetime
    answers: int


async def latest_read(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, brand: str
) -> ReadRow | None:
    row = (
        await db.execute(
            select(
                footprint_reads.c.id,
                footprint_reads.c.trigger,
                footprint_reads.c.finished_at,
                footprint_reads.c.cost_usd,
            )
            .where(
                footprint_reads.c.workspace_id == workspace_id,
                footprint_reads.c.project_id == project_id,
                footprint_reads.c.site_domain == brand,
                footprint_reads.c.state == "done",
            )
            .order_by(footprint_reads.c.finished_at.desc(), footprint_reads.c.id.desc())
            .limit(1)
        )
    ).one_or_none()
    if row is None:
        return None
    return ReadRow(row.id, row.trigger, row.finished_at, row.cost_usd)


@dataclass(frozen=True, slots=True)
class FailedRead:
    finished_at: datetime | None
    kind: str | None
    cost_usd: Decimal | None


async def latest_failure(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, brand: str
) -> FailedRead | None:
    """The brand's newest read, when it failed: a later queued, posted or done read hides it."""
    row = (
        await db.execute(
            select(
                footprint_reads.c.state,
                footprint_reads.c.finished_at,
                footprint_reads.c.failure_kind,
                footprint_reads.c.cost_usd,
            )
            .where(
                footprint_reads.c.workspace_id == workspace_id,
                footprint_reads.c.project_id == project_id,
                footprint_reads.c.site_domain == brand,
            )
            .order_by(footprint_reads.c.created_at.desc(), footprint_reads.c.id.desc())
            .limit(1)
        )
    ).one_or_none()
    if row is None or row.state != "failed":
        return None
    return FailedRead(row.finished_at, row.failure_kind, row.cost_usd)


async def read_under_way(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, brand: str
) -> bool:
    found = (
        await db.execute(
            select(footprint_reads.c.id).where(
                footprint_reads.c.workspace_id == workspace_id,
                footprint_reads.c.project_id == project_id,
                footprint_reads.c.site_domain == brand,
                footprint_reads.c.state.in_(("queued", "posted")),
            )
        )
    ).first()
    return found is not None


def _sources(value: object) -> tuple[Source, ...]:
    items = value if isinstance(value, list) else []
    return tuple(
        Source(url=str(item["url"]), title=str(item.get("title") or ""))
        for item in items
        if isinstance(item, dict) and item.get("url")
    )


async def read_rows(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, read: ReadRow
) -> ReadRows:
    scope = footprint_totals.c.workspace_id == workspace_id
    totals = [
        TotalsRow(
            r.platform,
            r.market_location,
            r.market_language,
            r.answers_total,
            r.volume_total,
            r.responses_in_market,
            r.answers_stored,
        )
        for r in await db.execute(
            select(footprint_totals).where(scope, footprint_totals.c.read_id == read.id)
        )
    ]
    a = footprint_answers.c
    answers = [
        StoredAnswer(
            Answer(
                id=str(r.id),
                platform=r.platform,
                question=r.question,
                ai_search_volume=r.ai_search_volume,
                first_seen=r.first_seen,
                last_seen=r.last_seen,
                sources=_sources(r.sources),
                fan_out=tuple(r.fan_out) if r.fan_out else None,
            ),
            r.answer_excerpt,
        )
        for r in await db.execute(
            select(footprint_answers)
            .where(a.workspace_id == workspace_id, a.read_id == read.id)
            .order_by(a.platform, a.id)
        )
    ]
    history = [
        HistoryRow(r.platform, r.year, r.month, r.answers, r.volume)
        for r in await db.execute(
            select(footprint_history).where(
                footprint_history.c.workspace_id == workspace_id,
                footprint_history.c.read_id == read.id,
            )
        )
    ]
    competitors = [
        CompetitorRow(r.platform, r.domain, r.answers, r.volume)
        for r in await db.execute(
            select(footprint_competitors).where(
                footprint_competitors.c.workspace_id == workspace_id,
                footprint_competitors.c.read_id == read.id,
            )
        )
    ]
    return ReadRows(read, totals, answers, history, competitors)


async def brand_reads(
    db: AsyncSession, workspace_id: UUID, project_id: UUID
) -> dict[str, BrandRead]:
    """The latest finished read of every brand of the project, with the answers it counted."""
    latest = (
        select(
            footprint_reads.c.id,
            footprint_reads.c.site_domain,
            footprint_reads.c.finished_at,
            func.row_number()
            .over(
                partition_by=footprint_reads.c.site_domain,
                order_by=(footprint_reads.c.finished_at.desc(), footprint_reads.c.id.desc()),
            )
            .label("rank"),
        )
        .where(
            footprint_reads.c.workspace_id == workspace_id,
            footprint_reads.c.project_id == project_id,
            footprint_reads.c.state == "done",
        )
        .subquery()
    )
    rows = await db.execute(
        select(
            latest.c.site_domain,
            latest.c.finished_at,
            func.coalesce(func.sum(footprint_totals.c.answers_total), 0).label("answers"),
        )
        .outerjoin(footprint_totals, footprint_totals.c.read_id == latest.c.id)
        .where(latest.c.rank == 1)
        .group_by(latest.c.site_domain, latest.c.finished_at)
    )
    return {r.site_domain: BrandRead(r.finished_at, int(r.answers)) for r in rows}


async def known_competitor_answers(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, own: str, domain: str
) -> int | None:
    """The answers already stored for `domain` by the own site's latest read (its comparison
    call), summed over the platforms; None when the own site has no read or does not list it."""
    read = await latest_read(db, workspace_id, project_id, own)
    if read is None:
        return None
    total = (
        await db.execute(
            select(func.sum(footprint_competitors.c.answers)).where(
                footprint_competitors.c.workspace_id == workspace_id,
                footprint_competitors.c.read_id == read.id,
                footprint_competitors.c.domain == domain,
            )
        )
    ).scalar_one()
    return None if total is None else int(total)


async def added_count(db: AsyncSession, workspace_id: UUID, project_id: UUID) -> int:
    count: int = (
        await db.execute(
            select(func.count()).where(
                footprint_brands.c.workspace_id == workspace_id,
                footprint_brands.c.project_id == project_id,
                footprint_brands.c.removed_at.is_(None),
            )
        )
    ).scalar_one()
    return count
