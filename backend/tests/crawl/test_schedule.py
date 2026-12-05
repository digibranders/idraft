"""When a scheduled crawl is due (plan decision D4)."""

import uuid
from datetime import UTC, datetime, time, timedelta

import pytest

from idraft.crawl.schedule import (
    NIGHT_HOURS,
    NIGHT_START,
    SLOT_LENGTH,
    CrawlSchedule,
    crawl_due,
    slot_offset,
)

PROJECT = uuid.UUID("00000000-0000-0000-0000-000000000000")  # slot at 00:00 sharp
LONDON = "Europe/London"


def _at(day: int, hour: int, minute: int = 0) -> datetime:
    # November: London is on UTC.
    return datetime(2026, 11, day, hour, minute, tzinfo=UTC)


def test_the_slot_is_inside_the_night_and_stable_per_project() -> None:
    other = uuid.uuid4()
    assert slot_offset(PROJECT) == timedelta(0)
    assert slot_offset(other) == slot_offset(other)
    assert timedelta(0) <= slot_offset(other) <= timedelta(hours=NIGHT_HOURS) - SLOT_LENGTH


def _first_crawl_due(now: datetime) -> bool:
    return crawl_due(
        schedule=CrawlSchedule.WEEKLY,
        last_started=None,
        timezone=LONDON,
        project_id=PROJECT,
        now=now,
    )


def test_a_project_with_no_crawl_is_due_in_its_next_slot_only() -> None:
    assert _first_crawl_due(_at(17, 0, 10))
    assert not _first_crawl_due(_at(16, 23, 59))
    assert not _first_crawl_due(_at(17, 1, 0))


@pytest.mark.parametrize(
    ("schedule", "days_since", "due"),
    [
        (CrawlSchedule.WEEKLY, 7, True),
        (CrawlSchedule.WEEKLY, 6, True),  # a day of slack keeps the same night each week
        (CrawlSchedule.WEEKLY, 5, False),
        (CrawlSchedule.EVERY_TWO_WEEKS, 13, True),
        (CrawlSchedule.EVERY_TWO_WEEKS, 12, False),
        (CrawlSchedule.OFF, 400, False),
    ],
)
def test_the_interval_since_the_last_crawl(
    schedule: CrawlSchedule, days_since: int, due: bool
) -> None:
    now = _at(30, 0, 5)
    assert (
        crawl_due(
            schedule=schedule,
            last_started=now - timedelta(days=days_since, minutes=5),
            timezone=LONDON,
            project_id=PROJECT,
            now=now,
        )
        is due
    )


def test_the_slot_is_read_in_the_project_time_zone() -> None:
    # 00:05 in New York is 05:05 UTC in November.
    now = datetime(2026, 11, 17, 5, 5, tzinfo=UTC)
    assert crawl_due(
        schedule=CrawlSchedule.WEEKLY,
        last_started=None,
        timezone="America/New_York",
        project_id=PROJECT,
        now=now,
    )


def test_a_naive_time_is_refused() -> None:
    with pytest.raises(ValueError, match="aware"):
        crawl_due(
            schedule=CrawlSchedule.WEEKLY,
            last_started=None,
            timezone=LONDON,
            project_id=PROJECT,
            now=datetime(2026, 11, 17, 1, 5),
        )


def _monthly(now: datetime, *, anchor: int | None, last: datetime | None = None) -> bool:
    return crawl_due(
        schedule=CrawlSchedule.MONTHLY,
        last_started=last,
        timezone=LONDON,
        project_id=PROJECT,
        now=now,
        anchor_day=anchor,
    )


def test_monthly_is_due_on_the_anchor_day_inside_its_slot_only() -> None:
    assert _monthly(_at(24, 0, 10), anchor=24)
    assert not _monthly(_at(23, 0, 10), anchor=24)
    assert not _monthly(_at(25, 0, 10), anchor=24)
    assert not _monthly(_at(24, 1, 0), anchor=24)


def test_monthly_without_an_anchor_is_never_due() -> None:
    assert not _monthly(_at(24, 0, 10), anchor=None)


def test_monthly_does_not_start_twice_on_the_anchor_day() -> None:
    assert not _monthly(_at(24, 0, 10), anchor=24, last=_at(24, 0, 5))
    assert _monthly(_at(24, 0, 10), anchor=24, last=_at(23, 23, 0))


def test_the_slot_lies_in_the_nine_hour_window_from_midnight() -> None:
    assert time(0, 0) == NIGHT_START
    assert NIGHT_HOURS == 9
    for _ in range(50):
        offset = slot_offset(uuid.uuid4())
        assert timedelta(0) <= offset <= timedelta(hours=NIGHT_HOURS) - SLOT_LENGTH
