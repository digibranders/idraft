"""The estimate and the gates in front of a footprint read (WP-78 task 6): every gate has a test
that proves no paid call is made while it is closed."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.footprint_runs import (
    FootprintSettings,
    GateReason,
    estimate,
    footprint_settings,
    gates,
)
from idraft.providers.dataforseo.llm_mentions import (
    CompareResult,
    HistoryResult,
    Market,
    SearchResult,
    TargetTotals,
)
from tests.api.auth.support import Workspace, execute
from tests.collectors.crawl_support import site_project
from tests.collectors.rank_support import _entity
from tests.collectors.support import NOW, Project, make_budget
from tests.conftest import PostgresServer

Sessions = async_sessionmaker[AsyncSession]
BRAND = "example.com"
US_EN = Market(2840, "United States", "en", ("google", "chat_gpt"), 1)


class FakeApi:
    """Records every call; `paid` are the calls that cost money."""

    def __init__(self, markets: Sequence[Market] = (US_EN,)) -> None:
        self.markets = tuple(markets)
        self.free = 0
        self.paid = 0

    async def locations_and_languages(self) -> tuple[Market, ...]:
        self.free += 1
        return self.markets

    async def search_mentions(self, *_a: Any, **_k: Any) -> SearchResult:
        self.paid += 1
        raise AssertionError("a paid call")

    async def target_metrics(self, *_a: Any, **_k: Any) -> TargetTotals:
        self.paid += 1
        raise AssertionError("a paid call")

    async def historical(self, *_a: Any, **_k: Any) -> HistoryResult:
        self.paid += 1
        raise AssertionError("a paid call")

    async def multi_target_metrics(self, *_a: Any, **_k: Any) -> CompareResult:
        self.paid += 1
        raise AssertionError("a paid call")


async def _open_project(pg: PostgresServer) -> tuple[Workspace, uuid.UUID]:
    """A project with a site, a market the provider has, and the project setting on."""
    workspace, project = await site_project(pg)
    await execute(
        pg,
        "UPDATE core.projects SET settings = jsonb_set(settings, '{site_footprint}', "
        "'{\"enabled\": true}') WHERE id = $1",
        project,
    )
    return workspace, project


async def _gates(
    sessions: Sessions,
    api: FakeApi,
    workspace: Workspace,
    project: uuid.UUID,
    *,
    brand: str = BRAND,
    flag: bool = True,
) -> GateReason | None:
    async with sessions() as db, db.begin():
        verdict = await gates(
            db,
            api,
            workspace_id=workspace.id,
            project_id=project,
            brand=brand,
            flag=flag,
            now=NOW,
        )
    return verdict.reason


def test_the_estimate_is_the_worst_case_of_the_row_caps() -> None:
    # Per platform: four paid calls ($0.10 each) and 300 + 70 + 36 + 10 rows at $0.001.
    # Two platforms.
    assert estimate(FootprintSettings()) == Decimal("1.632")
    assert estimate(FootprintSettings(rows_per_platform=100)) == Decimal("1.232")
    assert isinstance(estimate(FootprintSettings()), Decimal)


def test_the_project_setting_defaults_to_off() -> None:
    assert footprint_settings(None).enabled is False
    assert footprint_settings({}).enabled is False
    assert footprint_settings({"site_footprint": {"enabled": True}}).enabled is True
    assert footprint_settings({"site_footprint": {}}).enabled is False


async def test_every_gate_open_lets_the_read_go_ahead_without_a_paid_call(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project) is None
    assert api.paid == 0


async def test_the_global_flag(migrated: PostgresServer, worker_db: Sessions) -> None:
    workspace, project = await _open_project(migrated)
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project, flag=False) is GateReason.FLAG_OFF
    assert (api.free, api.paid) == (0, 0)


async def test_the_project_setting(migrated: PostgresServer, worker_db: Sessions) -> None:
    workspace, project = await site_project(migrated)
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project) is GateReason.PROJECT_OFF
    assert (api.free, api.paid) == (0, 0)


async def test_no_domain(migrated: PostgresServer, worker_db: Sessions) -> None:
    workspace, project = await _open_project(migrated)
    await execute(
        migrated, "UPDATE core.projects SET primary_domain_id = NULL WHERE id = $1", project
    )
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project) is GateReason.NO_DOMAIN
    assert (api.free, api.paid) == (0, 0)


async def test_a_brand_that_is_not_the_site_a_competitor_or_an_added_brand(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    api = FakeApi()
    assert (
        await _gates(worker_db, api, workspace, project, brand="stranger.org")
        is GateReason.BRAND_NOT_ALLOWED
    )
    assert (api.free, api.paid) == (0, 0)


async def test_a_tracked_competitor_an_added_brand_and_the_www_site_are_allowed(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    await _entity(migrated, Project(workspace.id, project), "Rival", "rival.com", "competitor")
    await _entity(migrated, Project(workspace.id, project), "Watched", "watch.com", "watch")
    await execute(
        migrated,
        "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain) "
        "VALUES ($1, $2, 'added.org')",
        workspace.id,
        project,
    )
    await execute(
        migrated,
        "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain, removed_at) "
        "VALUES ($1, $2, 'gone.org', now())",
        workspace.id,
        project,
    )
    api = FakeApi()
    for allowed in ("rival.com", "added.org", BRAND):
        assert await _gates(worker_db, api, workspace, project, brand=allowed) is None, allowed
    for refused in ("watch.com", "gone.org"):
        reason = await _gates(worker_db, api, workspace, project, brand=refused)
        assert reason is GateReason.BRAND_NOT_ALLOWED, refused
    assert api.paid == 0


@pytest.mark.parametrize("missing", ["default_location_id", "default_language_code"])
async def test_no_default_location_or_language(
    migrated: PostgresServer, worker_db: Sessions, missing: str
) -> None:
    workspace, project = await _open_project(migrated)
    await execute(migrated, f"UPDATE core.projects SET {missing} = NULL WHERE id = $1", project)
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project) is GateReason.NO_MARKET
    assert (api.free, api.paid) == (0, 0)


async def test_a_market_the_provider_has_no_data_for(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    # The provider holds the project's location only in another language, or only for ChatGPT.
    for markets in (
        [Market(2840, "United States", "es", ("google",), 1)],
        [Market(2840, "United States", "en", ("chat_gpt",), 1)],
        [],
    ):
        api = FakeApi(markets)
        assert await _gates(worker_db, api, workspace, project) is GateReason.MARKET_UNAVAILABLE
        # The locations call is free; nothing paid is sent.
        assert (api.free, api.paid) == (1, 0)


async def test_a_budget_that_pauses_blocks_and_a_limit_of_zero_blocks(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    budget = await make_budget(
        migrated, Project(workspace.id, project), "0", workload="llm_mentions"
    )
    api = FakeApi()
    assert await _gates(worker_db, api, workspace, project) is GateReason.BUDGET
    assert api.paid == 0
    # A budget that only alerts never blocks.
    await execute(
        migrated, "UPDATE ops.budgets SET action_on_hard = 'alert_only' WHERE id = $1", budget
    )
    assert await _gates(worker_db, api, workspace, project) is None


async def test_headroom_below_the_estimate_blocks(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project = await _open_project(migrated)
    await make_budget(migrated, Project(workspace.id, project), "1.50", workload="llm_mentions")
    api = FakeApi()
    # $1.632 would pass $1.50.
    assert await _gates(worker_db, api, workspace, project) is GateReason.BUDGET
    await execute(
        migrated, "UPDATE ops.budgets SET limit_usd = 2.00 WHERE workload = 'llm_mentions'"
    )
    assert await _gates(worker_db, api, workspace, project) is None
    assert api.paid == 0


ORDER = [
    GateReason.FLAG_OFF,
    GateReason.PROJECT_OFF,
    GateReason.NO_DOMAIN,
    GateReason.BRAND_NOT_ALLOWED,
    GateReason.NO_MARKET,
    GateReason.MARKET_UNAVAILABLE,
    GateReason.BUDGET,
]


def test_the_gates_are_judged_in_a_fixed_order_and_none_is_skipped() -> None:
    assert [reason.value for reason in GateReason] == [reason.value for reason in ORDER]


@pytest.mark.parametrize("first_closed", range(len(ORDER)))
async def test_the_first_closed_gate_wins(
    migrated: PostgresServer, worker_db: Sessions, first_closed: int
) -> None:
    """Gates from `first_closed` on are all closed; the earlier ones are open."""
    workspace, project = await _open_project(migrated)
    closed = set(ORDER[first_closed:])
    if GateReason.PROJECT_OFF in closed:
        await execute(migrated, "UPDATE core.projects SET settings = '{}' WHERE id = $1", project)
    if GateReason.NO_DOMAIN in closed:
        await execute(
            migrated, "UPDATE core.projects SET primary_domain_id = NULL WHERE id = $1", project
        )
    if GateReason.NO_MARKET in closed:
        await execute(
            migrated, "UPDATE core.projects SET default_location_id = NULL WHERE id = $1", project
        )
    if GateReason.BUDGET in closed:
        await make_budget(migrated, Project(workspace.id, project), "0", workload="llm_mentions")
    api = FakeApi([] if GateReason.MARKET_UNAVAILABLE in closed else [US_EN])
    brand = "stranger.org" if GateReason.BRAND_NOT_ALLOWED in closed else BRAND
    reason = await _gates(
        worker_db, api, workspace, project, brand=brand, flag=GateReason.FLAG_OFF not in closed
    )
    assert reason is ORDER[first_closed]
    assert api.paid == 0
