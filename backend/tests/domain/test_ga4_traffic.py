"""The sums the GA4 pull stores for every channel (GA4 all traffic, spec 2026-12-01 section 6.2)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from idraft.domain.ai_referrals import SessionRow
from idraft.domain.ga4_traffic import TrafficRow, data_state_of, traffic_totals

DAY = date(2026, 11, 24)
NEXT = date(2026, 11, 25)


def _row(
    day: date,
    source: str,
    medium: str,
    channel: str,
    sessions: int,
    engaged: int,
    *,
    manual: str = "(not set)",
    key_events: str = "0",
    revenue: str = "0",
) -> SessionRow:
    return SessionRow(
        day=day,
        source=source,
        medium=medium,
        manual_source=manual,
        channel_group=channel,
        sessions=sessions,
        engaged_sessions=engaged,
        key_events=Decimal(key_events),
        revenue=Decimal(revenue),
    )


def test_rows_that_differ_only_by_manual_source_are_added_together() -> None:
    rows = [
        _row(DAY, "(direct)", "(none)", "Direct", 300, 200, key_events="2", revenue="10.50"),
        _row(DAY, "(direct)", "(none)", "Direct", 2, 1, manual="chatgpt.com", revenue="-0.50"),
    ]

    assert traffic_totals(rows) == [
        TrafficRow(DAY, "Direct", "(direct)", "(none)", 302, 201, Decimal(2), Decimal("10.00"))
    ]


def test_a_day_a_channel_a_source_and_a_medium_each_make_a_row_in_a_fixed_order() -> None:
    rows = [
        _row(NEXT, "google", "organic", "Organic Search", 5, 4),
        _row(DAY, "google", "organic", "Organic Search", 9, 6),
        _row(DAY, "google", "cpc", "Paid Search", 3, 1),
        _row(DAY, "bing", "organic", "Organic Search", 2, 2),
    ]

    found = traffic_totals(rows)

    assert [(r.day, r.channel_group, r.source, r.medium, r.sessions) for r in found] == [
        (DAY, "Organic Search", "bing", "organic", 2),
        (DAY, "Organic Search", "google", "organic", 9),
        (DAY, "Paid Search", "google", "cpc", 3),
        (NEXT, "Organic Search", "google", "organic", 5),
    ]


def test_no_row_is_no_total() -> None:
    assert traffic_totals([]) == []


def test_only_the_property_current_day_is_partial() -> None:
    assert data_state_of(NEXT, today=NEXT) == "partial"
    assert data_state_of(DAY, today=NEXT) == "final"
