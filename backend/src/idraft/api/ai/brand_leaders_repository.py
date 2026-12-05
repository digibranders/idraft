"""What the brand leaders read counts: the valid answers of a scope that name or recommend a brand.

The scope is the one the prompts summary reads (`summary_repository.scope_facts`), so the period,
the platforms, the group and the country hold here as they do there. Two statements, one for the
tracked entities (`ai.entity_mentions`, the mentions that are in the share of voice set) and one
for the names no tracked entity claims (`ai.observation_brands`).
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.summary_repository import AioKeywords, scope_facts
from idraft.db.tables import ai_derivations, ai_entity_mentions, ai_observation_brands


@dataclass(frozen=True, slots=True)
class TrackedRow:
    entity_id: UUID
    answers: int
    recommended: int


@dataclass(frozen=True, slots=True)
class FoundRow:
    brand_key: str
    name: str
    answers: int
    recommended: int
    prompts: int
    listed: bool


async def tracked_rows(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    prompt_ids: Collection[UUID],
    *,
    since: datetime,
    until: datetime,
    engine_codes: Sequence[str] | None,
    aio_keywords: AioKeywords | None,
) -> list[TrackedRow]:
    """Per tracked entity: the valid answers whose share of voice set holds it, and how many of
    those recommend it. An answer an older extractor derived has no verdict (null) and counts in
    the first number only."""
    if not prompt_ids:
        return []
    facts = scope_facts(
        workspace_id, project_id, prompt_ids, since, until, engine_codes, aio_keywords
    )
    c, m = facts.c, ai_entity_mentions.c
    rows = await db.execute(
        select(
            m.entity_id,
            func.count().label("answers"),
            func.count().filter(m.is_recommended.is_(True)).label("recommended"),
        )
        .select_from(
            facts.join(
                ai_entity_mentions,
                and_(
                    m.observation_id == c.observation_id,
                    m.observed_at == c.observed_at,
                    m.derivation_id == c.derivation_id,
                    m.workspace_id == c.workspace_id,
                ),
            )
        )
        .where(
            c.is_valid,
            m.project_id == project_id,
            m.is_current,
            m.observed_at >= since,
            m.observed_at < until,
            m.mention_order.is_not(None),
        )
        .group_by(m.entity_id)
    )
    return [TrackedRow(row.entity_id, row.answers, row.recommended) for row in rows]


async def found_rows(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    prompt_ids: Collection[UUID],
    *,
    since: datetime,
    until: datetime,
    engine_codes: Sequence[str] | None,
    aio_keywords: AioKeywords | None,
) -> list[FoundRow]:
    """Per name no tracked entity claims: the valid answers that name it, those that recommend it,
    the prompts they answer, and whether a list rule found it. The name shown is the spelling
    most answers use."""
    if not prompt_ids:
        return []
    facts = scope_facts(
        workspace_id, project_id, prompt_ids, since, until, engine_codes, aio_keywords
    )
    c, b = facts.c, ai_observation_brands.c
    rows = await db.execute(
        select(
            b.brand_key,
            # The spelling most answers use; on a tie the first in sort order, so it is stable
            func.mode().within_group(b.display_name).label("name"),
            func.count().label("answers"),
            func.count().filter(b.is_recommended.is_(True)).label("recommended"),
            func.count(func.distinct(c.prompt_id)).label("prompts"),
            func.bool_or(b.rule == "list_lead").label("listed"),
        )
        .select_from(
            facts.join(
                ai_observation_brands,
                and_(
                    b.observation_id == c.observation_id,
                    b.observed_at == c.observed_at,
                    b.derivation_id == c.derivation_id,
                    b.workspace_id == c.workspace_id,
                ),
            )
        )
        .where(
            c.is_valid,
            b.project_id == project_id,
            b.is_current,
            b.observed_at >= since,
            b.observed_at < until,
        )
        .group_by(b.brand_key)
    )
    return [
        FoundRow(row.brand_key, row.name, row.answers, row.recommended, row.prompts, row.listed)
        for row in rows
    ]


async def read_answers(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    prompt_ids: Collection[UUID],
    *,
    since: datetime,
    until: datetime,
    engine_codes: Sequence[str] | None,
    aio_keywords: AioKeywords | None,
    min_version: int,
) -> tuple[int, int]:
    """The valid answers of the scope, and how many of them an extractor of at least
    `min_version` derived: the ones that can hold names no tracked entity claims (3) and
    verdicts for every brand (4)."""
    if not prompt_ids:
        return 0, 0
    facts = scope_facts(
        workspace_id, project_id, prompt_ids, since, until, engine_codes, aio_keywords
    )
    c, d = facts.c, ai_derivations.c
    row = (
        await db.execute(
            select(
                func.count().label("answers"),
                func.count().filter(d.extractor_version >= min_version).label("read"),
            )
            .select_from(
                facts.join(
                    ai_derivations,
                    and_(d.id == c.derivation_id, d.workspace_id == c.workspace_id),
                )
            )
            .where(c.is_valid)
        )
    ).one()
    return row.answers, row.read
