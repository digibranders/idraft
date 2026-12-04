"""The project's AI answer schedule (spec 2026-11-11 section 4.3; docs/21-scheduler-workers.md
section 2; plan decision A4; owner decision 2026-12-04).

The base plan asks every active prompt once every `BASE_PLAN.run_every_days` days: one schedule
with the cadence `every_two_days`, anchored on the local day it is made. Started on a Monday it
has a window on Monday, Wednesday, Friday, Sunday, Tuesday and so on, whatever the weekday. The
window opens at 01:00 project time for eight hours (doc 21 section 2; doc 07 section 4.3 keeps
eight hours after the spike), on the plan's queue, for every active prompt of the project, so a
prompt added between two windows is asked in the next one with all the others.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time
from typing import Final
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.db.tables import projects, schedules
from idraft.domain.ai_engines import BASE_PLAN
from idraft.domain.schedules import Cadence, ScheduleRule, next_occurrence
from idraft.domain.workloads import TaskWorkload

# One schedule per project: the cadence is the project's, not a prompt's.
AI_SCHEDULES_MAX: Final = 1


@dataclass(frozen=True, slots=True)
class AiScheduleRule:
    name: str
    window_start_local: time
    window_hours: int


AI_SCHEDULE: Final = AiScheduleRule(
    name="AI answers, every other day", window_start_local=time(1, 0), window_hours=8
)


async def ensure_ai_schedule(
    db: AsyncSession, *, workspace_id: UUID, project_id: UUID, now: datetime
) -> None:
    """The project's AI answer schedule, made when an engine is turned on, so answers start by
    themselves. The anchor day is the local day it is made on, and the first window is the first
    01:00 on the every second day grid after now. A project with any live `ai_prompt` schedule,
    one a person paused or changed included, is left as it is. A project whose schedules were all
    deleted gets a new one (the deleted rows stay, runs name them). The caller holds the project
    row, so two of these never run at once for one project."""
    found = await db.execute(
        select(schedules.c.id)
        .where(
            schedules.c.workspace_id == workspace_id,
            schedules.c.project_id == project_id,
            schedules.c.workload == TaskWorkload.AI_PROMPT.value,
            schedules.c.deleted_at.is_(None),
        )
        .limit(1)
    )
    if found.first() is not None:
        return
    timezone: str = (
        await db.execute(
            select(projects.c.timezone).where(
                projects.c.workspace_id == workspace_id, projects.c.id == project_id
            )
        )
    ).scalar_one()
    anchor_date = now.astimezone(ZoneInfo(timezone)).date()
    rule = ScheduleRule(
        cadence=Cadence.EVERY_TWO_DAYS,
        timezone=timezone,
        window_start_local=AI_SCHEDULE.window_start_local,
        anchor_date=anchor_date,
    )
    await db.execute(
        insert(schedules).values(
            workspace_id=workspace_id,
            project_id=project_id,
            workload=TaskWorkload.AI_PROMPT.value,
            name=AI_SCHEDULE.name,
            cadence=rule.cadence.value,
            anchor_date=anchor_date,
            timezone=timezone,
            window_start_local=AI_SCHEDULE.window_start_local,
            window_hours=AI_SCHEDULE.window_hours,
            provider_mode=BASE_PLAN.provider_mode,
            selector={"all": True},
            next_run_at=next_occurrence(rule, now),
        )
    )
