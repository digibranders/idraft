"""The day of the month a project's monthly collection runs on (spec 2026-12-05, section 4.1).

One value per project, `core.projects.collection_anchor_day`: rank checks, keyword metrics and the
site crawl all read it. It is set when the website is added (so the crawl has a day before any
keyword exists) and again when the first tracked keyword is written, to the project-local day of
the month at that moment, clamped to 28 (a monthly rule has no 29th, 30th or 31st). It is never
moved by a later change of cadence.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.db.tables import projects
from idraft.domain.schedules import MONTH_DAY_MAX


async def ensure_anchor_day(
    db: AsyncSession, *, workspace_id: UUID, project_id: UUID, now: datetime, reset: bool = False
) -> int:
    """The project's anchor day, set to today's project-local day (at most 28) when it has none,
    or always with `reset` (the first tracked keyword). Raises `LookupError` for a project that
    does not exist."""
    p = projects.c
    local_day = func.extract("day", func.timezone(p.timezone, now)).cast(
        p.collection_anchor_day.type
    )
    await db.execute(
        update(projects)
        .where(
            p.workspace_id == workspace_id,
            p.id == project_id,
            true() if reset else p.collection_anchor_day.is_(None),
        )
        .values(collection_anchor_day=func.least(MONTH_DAY_MAX, local_day))
    )
    day = (
        await db.execute(
            select(p.collection_anchor_day).where(
                p.workspace_id == workspace_id, p.id == project_id
            )
        )
    ).scalar_one_or_none()
    if day is None:
        raise LookupError(f"no project {project_id}")
    return int(day)
