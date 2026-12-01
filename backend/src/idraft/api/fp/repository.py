"""Reads of the AI referral route: the project's live GA4 integration, and the classified sessions
of one or two windows in one grouped statement. Row-level security keeps every read in the
caller's workspace; each statement names the workspace and the project as well."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.db.tables import ai_referral_daily, ga4_traffic_daily, integrations, urls

_D, _I = ai_referral_daily.c, integrations.c


@dataclass(frozen=True, slots=True)
class Ga4Integration:
    id: UUID
    last_success_at: datetime | None
    backfill_state: dict[str, Any]


@dataclass(frozen=True, slots=True)
class Sums:
    """One classifier and key over one window: the rows read, and their sums over rows of unit
    `sessions`. A sum is None when the rows hold no count at all (a sum of nothing is not 0)."""

    rows: int
    sessions: int | None
    engaged_sessions: int | None
    key_events: Decimal | None


@dataclass(frozen=True, slots=True)
class ReferralGroup:
    classifier: str
    key: str
    rules_version: int
    current: Sums
    previous: Sums | None


async def live_ga4_integration(
    db: AsyncSession, workspace_id: UUID, project_id: UUID
) -> Ga4Integration | None:
    """The project's GA4 integration that is not disabled: an active one first, then the one
    that last succeeded."""
    row = (
        await db.execute(
            select(_I.id, _I.last_success_at, _I.backfill_state)
            .where(
                _I.workspace_id == workspace_id,
                _I.project_id == project_id,
                _I.kind == "ga4",
                _I.status != "disabled",
            )
            .order_by((_I.status == "active").desc(), _I.last_success_at.desc().nulls_last(), _I.id)
            .limit(1)
        )
    ).one_or_none()
    return None if row is None else Ga4Integration(row.id, row.last_success_at, row.backfill_state)


def _sums(rows: int, sessions: int | None, engaged: int | None, key_events: Decimal | None) -> Sums:
    return Sums(rows=rows, sessions=sessions, engaged_sessions=engaged, key_events=key_events)


async def referral_groups(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    integration_id: UUID,
    *,
    window: tuple[date, date],
    compared: tuple[date, date] | None,
    classifiers: tuple[str, ...],
    group_by: Literal["assistant", "origin"],
) -> list[ReferralGroup]:
    """The sums of each classifier and key over `window` and over `compared`, from the current
    rows of all pages, in one statement. A key with no row in `window` is left out."""
    key = _D.assistant_code if group_by == "assistant" else _D.origin
    in_window: ColumnElement[bool] = _D.metric_date.between(*window)
    in_compared: ColumnElement[bool] | None = (
        None if compared is None else _D.metric_date.between(*compared)
    )

    def columns(within: ColumnElement[bool], name: str) -> list[ColumnElement[Any]]:
        return [
            func.count().filter(within).label(f"{name}_rows"),
            func.sum(_D.sessions).filter(within).label(f"{name}_sessions"),
            func.sum(_D.engaged_sessions).filter(within).label(f"{name}_engaged"),
            func.sum(_D.key_events).filter(within).label(f"{name}_key_events"),
        ]

    wanted = [columns(in_window, "current")]
    if in_compared is not None:
        wanted.append(columns(in_compared, "previous"))
    rows = await db.execute(
        select(
            _D.classifier,
            key.label("key"),
            # Of the window alone: the compared one may hold rows of another rule set.
            func.max(_D.rules_version).filter(in_window).label("rules_version"),
            *(column for group in wanted for column in group),
        )
        .where(
            _D.workspace_id == workspace_id,
            _D.project_id == project_id,
            _D.integration_id == integration_id,
            _D.is_current,
            _D.landing_url_id == 0,
            _D.unit == "sessions",
            _D.classifier.in_(classifiers),
            in_window if in_compared is None else or_(in_window, in_compared),
        )
        .group_by(_D.classifier, key)
        .having(func.count().filter(in_window) > 0)
    )
    return [
        ReferralGroup(
            classifier=row.classifier,
            key=row.key,
            rules_version=row.rules_version,
            current=_sums(
                row.current_rows,
                row.current_sessions,
                row.current_engaged,
                row.current_key_events,
            ),
            previous=None
            if in_compared is None
            else _sums(
                row.previous_rows,
                row.previous_sessions,
                row.previous_engaged,
                row.previous_key_events,
            ),
        )
        for row in rows
    ]


_G = ga4_traffic_daily.c
FINAL = "final"


@dataclass(frozen=True, slots=True)
class TrafficSums:
    """One key over one period, over final days: the rows read and their sums."""

    rows: int
    sessions: int
    engaged_sessions: int
    key_events: Decimal
    revenue: Decimal


@dataclass(frozen=True, slots=True)
class TrafficDayRow:
    day: date
    channel_group: str
    sessions: int
    partial: bool


@dataclass(frozen=True, slots=True)
class TrafficGroupRow:
    channel_group: str | None
    source: str | None
    medium: str | None
    url_id: int | None
    url: str | None
    groups_total: int
    current: TrafficSums
    previous: TrafficSums | None


def _scope(workspace_id: UUID, project_id: UUID, integration_id: UUID) -> list[ColumnElement[bool]]:
    return [
        _G.workspace_id == workspace_id,
        _G.project_id == project_id,
        _G.integration_id == integration_id,
    ]


def _final_in(window: tuple[date, date]) -> ColumnElement[bool]:
    return and_(_G.metric_date.between(*window), _G.data_state == FINAL)


def _sum_columns(within: ColumnElement[bool], name: str) -> list[ColumnElement[Any]]:
    def total(column: ColumnElement[Any], label: str) -> ColumnElement[Any]:
        return func.coalesce(func.sum(column).filter(within), 0).label(f"{name}_{label}")

    return [
        func.count().filter(within).label(f"{name}_rows"),
        total(_G.sessions, "sessions"),
        total(_G.engaged_sessions, "engaged"),
        total(_G.key_events, "key_events"),
        total(_G.revenue, "revenue"),
    ]


def _traffic_sums(row: Any, name: str) -> TrafficSums:
    return TrafficSums(
        rows=getattr(row, f"{name}_rows"),
        sessions=int(getattr(row, f"{name}_sessions")),
        engaged_sessions=int(getattr(row, f"{name}_engaged")),
        key_events=Decimal(getattr(row, f"{name}_key_events")),
        revenue=Decimal(getattr(row, f"{name}_revenue")),
    )


async def traffic_totals(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    integration_id: UUID,
    *,
    window: tuple[date, date],
    compared: tuple[date, date] | None,
) -> tuple[TrafficSums, TrafficSums | None]:
    """The final days of `window` and of `compared` over all pages (`landing_url_id = 0`), in
    one statement. Pages are never added to the totals."""
    in_window = _final_in(window)
    in_compared = None if compared is None else _final_in(compared)
    wanted = _sum_columns(in_window, "current")
    if in_compared is not None:
        wanted += _sum_columns(in_compared, "previous")
    row = (
        await db.execute(
            select(*wanted).where(
                *_scope(workspace_id, project_id, integration_id),
                _G.landing_url_id == 0,
                in_window if in_compared is None else or_(in_window, in_compared),
            )
        )
    ).one()
    return (
        _traffic_sums(row, "current"),
        None if in_compared is None else _traffic_sums(row, "previous"),
    )


async def traffic_series(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    integration_id: UUID,
    *,
    window: tuple[date, date],
) -> list[TrafficDayRow]:
    """Visits per day and channel over all pages, whatever the state; `partial` is read from the
    stored `data_state`, never from a clock."""
    rows = await db.execute(
        select(
            _G.metric_date,
            _G.channel_group,
            func.sum(_G.sessions).label("sessions"),
            func.bool_or(_G.data_state != FINAL).label("partial"),
        )
        .where(
            *_scope(workspace_id, project_id, integration_id),
            _G.landing_url_id == 0,
            _G.metric_date.between(*window),
        )
        .group_by(_G.metric_date, _G.channel_group)
        .order_by(_G.metric_date, _G.channel_group)
    )
    return [
        TrafficDayRow(
            day=row.metric_date,
            channel_group=row.channel_group,
            sessions=int(row.sessions),
            partial=bool(row.partial),
        )
        for row in rows
    ]


async def traffic_groups(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    integration_id: UUID,
    *,
    window: tuple[date, date],
    compared: tuple[date, date] | None,
    group_by: Literal["channel", "source", "landing_page"],
    limit: int,
) -> list[TrafficGroupRow]:
    """The `limit` largest groups by visits over the final days of `window`, each with the sums
    over `compared`, and how many groups the window has. A group with no row in the window is
    left out."""
    in_window = _final_in(window)
    in_compared = None if compared is None else _final_in(compared)
    columns = _sum_columns(in_window, "current")
    if in_compared is not None:
        columns += _sum_columns(in_compared, "previous")
    source: Any = ga4_traffic_daily
    if group_by == "landing_page":
        keys: list[ColumnElement[Any]] = [_G.landing_url_id, urls.c.canonical_url]
        names = ["landing_url_id", "canonical_url"]
        source = ga4_traffic_daily.join(urls, urls.c.id == _G.landing_url_id)
        pages = _G.landing_url_id > 0
    elif group_by == "source":
        keys = [_G.source, _G.medium]
        names = ["source", "medium"]
        pages = _G.landing_url_id == 0
    else:
        keys = [_G.channel_group]
        names = ["channel_group"]
        pages = _G.landing_url_id == 0
    grouped = (
        select(*keys, *columns)
        .select_from(source)
        .where(
            *_scope(workspace_id, project_id, integration_id),
            pages,
            in_window if in_compared is None else or_(in_window, in_compared),
        )
        .group_by(*keys)
        .having(func.count().filter(in_window) > 0)
        .subquery()
    )
    ordered = (
        select(grouped, func.count().over().label("groups_total"))
        .order_by(grouped.c.current_sessions.desc(), *(grouped.c[name] for name in names))
        .limit(limit)
    )
    result = await db.execute(ordered)
    return [
        TrafficGroupRow(
            channel_group=row.channel_group if group_by == "channel" else None,
            source=row.source if group_by == "source" else None,
            medium=row.medium if group_by == "source" else None,
            url_id=row.landing_url_id if group_by == "landing_page" else None,
            url=row.canonical_url if group_by == "landing_page" else None,
            groups_total=row.groups_total,
            current=_traffic_sums(row, "current"),
            previous=None if in_compared is None else _traffic_sums(row, "previous"),
        )
        for row in result
    ]
