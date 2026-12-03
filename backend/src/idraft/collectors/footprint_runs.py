"""Site footprint reads in the worker (WP-78): what one read costs at most, and the gates that
stand in front of every paid call.

A read of one brand of one project is a handful of LLM Mentions calls (docs/spikes/
2026-12-03-llm-mentions-contract.md). Nothing is spent unless five gates are open, judged in a
fixed order so the first closed one is the reason given: the global flag, the project setting,
the brand, the market, and the budget. While any is closed no paid call is made.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any, Final
from uuid import UUID

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.collectors import budget
from idraft.db.tables import (
    domains,
    entity_domains,
    footprint_brands,
    project_entities,
    projects,
)
from idraft.domain.workloads import CostWorkload
from idraft.providers.dataforseo.llm_mentions import REQUEST_PRICE, ROW_PRICE, LlmMentionsApi

# The platforms a read covers: Google AI Overview in the project's market, ChatGPT in the one
# market the source has it for (D-2).
PLATFORM_COUNT: Final = 2
# Paid calls per platform: search_mentions, target_metrics, historical, multi_target_metrics.
CALLS_PER_PLATFORM: Final = 4
# `target_metrics` returns at most 7 groups of `internal_list_limit` (10) entries.
TARGET_METRICS_ROWS_MAX: Final = 70
# Monthly points the history call may return: the data starts 2025-08 and a read asks for the
# months since; three years is the cap the estimate allows for.
HISTORY_ROWS_MAX: Final = 36
COMPARE_ROWS_MAX: Final = 10
CHATGPT_LOCATION: Final = 2840
CHATGPT_LANGUAGE: Final = "en"


@dataclass(frozen=True, slots=True)
class FootprintSettings:
    """The caps one read is bounded by (D-4, D-5). The estimate and the calls both read them."""

    rows_per_platform: int = 300


@dataclass(frozen=True, slots=True)
class ProjectFootprint:
    """The project's `site_footprint` setting with its defaults."""

    enabled: bool


def footprint_settings(stored: Mapping[str, Any] | None) -> ProjectFootprint:
    part = (stored or {}).get("site_footprint") or {}
    return ProjectFootprint(enabled=part.get("enabled") is True)


def estimate(settings: FootprintSettings) -> Decimal:
    """The most one read can cost: every call at its request price and every row its caps allow
    at the row price, for both platforms (D-4). Never a typical size: a budget that assumed a
    small site would let a large one overspend."""
    rows = (
        settings.rows_per_platform + TARGET_METRICS_ROWS_MAX + HISTORY_ROWS_MAX + COMPARE_ROWS_MAX
    )
    per_platform = CALLS_PER_PLATFORM * REQUEST_PRICE + rows * ROW_PRICE
    return PLATFORM_COUNT * per_platform


class GateReason(StrEnum):
    """Why a read may not go ahead, in the order the gates are judged."""

    FLAG_OFF = "flag_off"
    PROJECT_OFF = "project_off"
    NO_DOMAIN = "no_domain"
    BRAND_NOT_ALLOWED = "brand_not_allowed"
    NO_MARKET = "no_market"
    MARKET_UNAVAILABLE = "market_unavailable"
    BUDGET = "budget"


@dataclass(frozen=True, slots=True)
class GateVerdict:
    reason: GateReason | None
    # The budget that stopped the read, when the reason is `budget`.
    budget_id: UUID | None = None

    @property
    def open(self) -> bool:
        return self.reason is None


_OPEN: Final = GateVerdict(None)


@dataclass(frozen=True, slots=True)
class _Project:
    enabled: bool
    own_domain: str | None
    location_code: int | None
    language_code: str | None


async def _project(db: AsyncSession, workspace_id: UUID, project_id: UUID) -> _Project | None:
    row = (
        await db.execute(
            select(
                projects.c.settings,
                domains.c.host,
                projects.c.default_location_id,
                projects.c.default_language_code,
            )
            .select_from(projects.outerjoin(domains, domains.c.id == projects.c.primary_domain_id))
            .where(
                projects.c.workspace_id == workspace_id,
                projects.c.id == project_id,
                projects.c.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        return None
    return _Project(
        enabled=footprint_settings(row.settings).enabled,
        own_domain=None if row.host is None else row.host.removeprefix("www."),
        location_code=row.default_location_id,
        language_code=row.default_language_code,
    )


async def brands_of(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, own_domain: str | None
) -> frozenset[str]:
    """The domains a read may be made for: the own site, the competitors the project tracks and
    the live brands added on the page."""
    tracked = (
        select(domains.c.host)
        .select_from(
            project_entities.join(
                entity_domains,
                and_(
                    entity_domains.c.entity_id == project_entities.c.entity_id,
                    entity_domains.c.workspace_id == project_entities.c.workspace_id,
                ),
            ).join(domains, domains.c.id == entity_domains.c.domain_id)
        )
        .where(
            project_entities.c.workspace_id == workspace_id,
            project_entities.c.project_id == project_id,
            project_entities.c.role == "competitor",
            project_entities.c.removed_at.is_(None),
        )
    )
    live = select(footprint_brands.c.domain).where(
        footprint_brands.c.workspace_id == workspace_id,
        footprint_brands.c.project_id == project_id,
        footprint_brands.c.removed_at.is_(None),
    )
    competitors: list[str] = list((await db.execute(tracked)).scalars())
    added: list[str] = list((await db.execute(live)).scalars())
    names = {host.removeprefix("www.") for host in competitors} | set(added)
    if own_domain is not None:
        names.add(own_domain)
    return frozenset(names)


async def gates(
    db: AsyncSession,
    api: LlmMentionsApi,
    *,
    workspace_id: UUID,
    project_id: UUID,
    brand: str,
    flag: bool,
    now: datetime,
    settings: FootprintSettings = FootprintSettings(),  # noqa: B008
) -> GateVerdict:
    """The first closed gate for a read of `brand`, or an open verdict. Each gate is judged only
    when the ones before it are open, so a closed gate before the market makes no call at all;
    the market gate makes the one free call (`locations_and_languages`), never a paid one."""
    if not flag:
        return GateVerdict(GateReason.FLAG_OFF)
    project = await _project(db, workspace_id, project_id)
    if project is None or not project.enabled:
        return GateVerdict(GateReason.PROJECT_OFF)
    if project.own_domain is None:
        return GateVerdict(GateReason.NO_DOMAIN)
    if brand not in await brands_of(db, workspace_id, project_id, project.own_domain):
        return GateVerdict(GateReason.BRAND_NOT_ALLOWED)
    if project.location_code is None or project.language_code is None:
        return GateVerdict(GateReason.NO_MARKET)
    markets = await api.locations_and_languages()
    if not any(
        m.location_code == project.location_code
        and m.language_code == project.language_code
        and "google" in m.platforms
        for m in markets
    ):
        return GateVerdict(GateReason.MARKET_UNAVAILABLE)
    verdict = await budget.check(
        db,
        workspace_id=workspace_id,
        project_id=project_id,
        workload=CostWorkload.LLM_MENTIONS,
        now=now,
        estimate=estimate(settings),
    )
    if not verdict.allowed:
        return GateVerdict(GateReason.BUDGET, verdict.blocked_by)
    return _OPEN
