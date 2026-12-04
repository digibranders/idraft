"""Statements the reads of the Fan-out queries page share: what each counted answer retrieved and
whether it reached the project's own site, and the names a fan-out query can name a brand by.

Each read keeps its own statements in its own module and builds on these and on
`source_repository` (`counted_answers`, `_issued`, `page_of`). Every function runs inside
`workspace_transaction`, and every statement names the workspace as well.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import and_, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.ai.source_repository import SourceScope, citation_bounds, counted_answers
from idraft.db.tables import (
    ai_citations,
    ai_retrieval_results,
    entities,
    entity_aliases,
    project_entities,
)

OWN = "own"
BRAND_ROLES = (OWN, "competitor")


def retrieval_bounds(scope: SourceScope) -> list[Any]:
    """The conditions that keep `ai.retrieval_results` to the project and the window's
    partitions, as `citation_bounds` does for citations."""
    r = ai_retrieval_results.c
    return [
        r.workspace_id == scope.workspace_id,
        r.project_id == scope.project_id,
        r.observed_at >= scope.since,
        r.observed_at < scope.until,
    ]


def answer_reach(scope: SourceScope) -> Any:
    """One row per counted answer: `observation_id`, `observed_at`, `prompt_id`, `engine_code`,
    `pages_retrieved` (its stored retrieved pages), `own_retrieved` and `own_cited`.

    An answer cited the project's own site when it has a counted citation of the `own` role, and
    retrieved it when a retrieved page has that role or it cited it: a cited page was read,
    whether or not the provider listed it among the search results. An answer with no stored
    retrieved pages has `pages_retrieved` 0, which says nothing of whether it searched."""
    answers = counted_answers(scope)
    r, c = ai_retrieval_results.c, ai_citations.c
    retrieved = (
        select(
            r.observation_id,
            r.observed_at,
            func.count().label("pages"),
            func.bool_or(r.domain_role == OWN).label("own"),
        )
        .where(*retrieval_bounds(scope))
        .group_by(r.observation_id, r.observed_at)
        .subquery("retrieved")
    )
    cited = (
        select(c.observation_id, c.observed_at)
        .where(*citation_bounds(scope), c.domain_role == OWN)
        .group_by(c.observation_id, c.observed_at)
        .subquery("own_cited")
    )
    own_cited = cited.c.observation_id.is_not(None)
    return (
        select(
            answers.c.observation_id,
            answers.c.observed_at,
            answers.c.prompt_id,
            answers.c.engine_code,
            func.coalesce(retrieved.c.pages, 0).label("pages_retrieved"),
            or_(func.coalesce(retrieved.c.own, false()), own_cited).label("own_retrieved"),
            own_cited.label("own_cited"),
        )
        .select_from(
            answers.outerjoin(
                retrieved,
                and_(
                    retrieved.c.observation_id == answers.c.observation_id,
                    retrieved.c.observed_at == answers.c.observed_at,
                ),
            ).outerjoin(
                cited,
                and_(
                    cited.c.observation_id == answers.c.observation_id,
                    cited.c.observed_at == answers.c.observed_at,
                ),
            )
        )
        .subquery("reach")
    )


@dataclass(frozen=True, slots=True)
class Brand:
    entity_id: UUID
    name: str
    role: str
    # The canonical name first, then the aliases that name the brand, each once.
    names: tuple[str, ...]


async def brands(db: AsyncSession, scope: SourceScope) -> list[Brand]:
    """The project's own brand and its competitors, own first, then by name, each with the names
    a text can name it by: its canonical name and its aliases, without the negative ones (an
    alias that says a text is not about the brand). One statement."""
    p, e, a = project_entities.c, entities.c, entity_aliases.c
    rows = await db.execute(
        select(
            e.id,
            e.canonical_name,
            p.role,
            func.array_remove(func.array_agg(a.alias.distinct()), None).label("aliases"),
        )
        .select_from(
            project_entities.join(
                entities, and_(e.id == p.entity_id, e.workspace_id == p.workspace_id)
            ).outerjoin(
                entity_aliases,
                and_(
                    a.entity_id == e.id,
                    a.workspace_id == e.workspace_id,
                    a.is_negative.is_(False),
                ),
            )
        )
        .where(
            p.workspace_id == scope.workspace_id,
            p.project_id == scope.project_id,
            p.removed_at.is_(None),
            p.role.in_(BRAND_ROLES),
        )
        .group_by(e.id, e.canonical_name, p.role)
        .order_by((p.role != OWN), e.canonical_name, e.id)
    )
    return [
        Brand(
            entity_id=row.id,
            name=row.canonical_name,
            role=row.role,
            names=tuple(dict.fromkeys([row.canonical_name, *sorted(row.aliases)])),
        )
        for row in rows
    ]
