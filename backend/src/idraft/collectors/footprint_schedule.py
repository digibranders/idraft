"""When a project's monthly footprint read is due (WP-78, D-1 and D-7).

Each project has its own slot in the month, picked from its id so reads spread out: a day of the
month from 1 to 28 and, as for the site crawl, a start in the night (from 01:00 for three hours)
of the project's time zone. A read is due from its slot until the end of that day, once a month:
a project that turns the feature on after its slot day waits for next month's slot, and a read
queued this month is not queued again.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Final
from uuid import UUID
from zoneinfo import ZoneInfo

from idraft.crawl.schedule import NIGHT_START, slot_offset

DAYS_IN_SLOT_MONTH: Final = 28


def slot_day(project_id: UUID) -> int:
    """The day of the month, 1 to 28, a project's reads are due on."""
    return (project_id.int >> 8) % DAYS_IN_SLOT_MONTH + 1


def slot_start(project_id: UUID, year: int, month: int, timezone: str) -> datetime:
    zone = ZoneInfo(timezone)
    return datetime.combine(
        date(year, month, slot_day(project_id)), NIGHT_START, tzinfo=zone
    ) + slot_offset(project_id)


def due(
    *, project_id: UUID, timezone: str, last_monthly_at: datetime | None, now: datetime
) -> bool:
    """Whether a brand of the project is due its monthly read: on or after the slot, on the slot
    day, and with no monthly read queued yet this month (in the project's time zone)."""
    if now.tzinfo is None or (last_monthly_at is not None and last_monthly_at.tzinfo is None):
        raise ValueError("times must be aware")
    local = now.astimezone(ZoneInfo(timezone))
    start = slot_start(project_id, local.year, local.month, timezone)
    if local < start or local.date() != start.date():
        return False
    if last_monthly_at is not None:
        last = last_monthly_at.astimezone(local.tzinfo)
        if (last.year, last.month) == (local.year, local.month):
            return False
    return True
