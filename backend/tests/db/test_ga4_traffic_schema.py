"""Migration 0051: every GA4 channel per day, and the pages a project knows (GA4 all traffic,
spec 2026-12-01 section 6.1)."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

import asyncpg
import pytest

from tests.conftest import PostgresServer
from tests.db.support import Tenant, connection, scoped, seed_tenant

COLUMNS = {
    "integration_id",
    "metric_date",
    "channel_group",
    "source",
    "medium",
    "landing_url_id",
    "workspace_id",
    "project_id",
    "sessions",
    "engaged_sessions",
    "key_events",
    "revenue",
    "data_state",
    "ingested_at",
}
DAY = date(2026, 11, 20)
_INSERT = (
    "INSERT INTO fp.ga4_traffic_daily (integration_id, metric_date, channel_group, source, "
    "medium, landing_url_id, workspace_id, project_id, sessions, engaged_sessions, key_events, "
    "revenue, data_state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 4, 3, 1, 9.50, $9)"
)


async def _integration(pg: PostgresServer, tenant: Tenant) -> uuid.UUID:
    async with connection(pg) as db:
        found: uuid.UUID = await db.fetchval(
            "SELECT id FROM fp.integrations WHERE workspace_id = $1", tenant.workspace_id
        )
    return found


async def _insert(
    db: asyncpg.Connection[Any],
    tenant: Tenant,
    integration_id: uuid.UUID,
    *,
    channel: str = "Organic Search",
    source: str = "google",
    medium: str = "organic",
    landing: int = 0,
    state: str = "final",
    day: date = DAY,
) -> None:
    await db.execute(
        _INSERT,
        integration_id,
        day,
        channel,
        source,
        medium,
        landing,
        tenant.workspace_id,
        tenant.project_id,
        state,
    )


async def test_the_table_has_the_documented_columns(migrated: PostgresServer) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'fp' AND table_name = 'ga4_traffic_daily'"
        )
    assert {row["column_name"] for row in rows} == COLUMNS


async def test_a_row_defaults_to_all_pages_final_and_stamped(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "traffic-defaults")
    integration_id = await _integration(migrated, tenant)
    async with connection(migrated) as db:
        await db.execute(
            "INSERT INTO fp.ga4_traffic_daily (integration_id, metric_date, channel_group, "
            "source, medium, workspace_id, project_id, sessions, engaged_sessions, key_events, "
            "revenue) VALUES ($1, $2, 'Direct', '(direct)', '(none)', $3, $4, 1, 1, 0, 0)",
            integration_id,
            DAY,
            tenant.workspace_id,
            tenant.project_id,
        )
        row = await db.fetchrow(
            "SELECT landing_url_id, data_state, ingested_at FROM fp.ga4_traffic_daily "
            "WHERE integration_id = $1 AND channel_group = 'Direct'",
            integration_id,
        )
    assert row is not None
    assert (row["landing_url_id"], row["data_state"]) == (0, "final")
    assert row["ingested_at"] is not None


async def test_a_state_other_than_final_or_partial_is_refused(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "traffic-state")
    integration_id = await _integration(migrated, tenant)
    async with connection(migrated) as db:
        await _insert(db, tenant, integration_id, state="partial")
        with pytest.raises(asyncpg.CheckViolationError):
            await _insert(db, tenant, integration_id, channel="Direct", state="all")


async def test_a_count_below_zero_is_refused(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "traffic-negative")
    integration_id = await _integration(migrated, tenant)
    async with connection(migrated) as db:
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                "INSERT INTO fp.ga4_traffic_daily (integration_id, metric_date, channel_group, "
                "source, medium, workspace_id, project_id, sessions, engaged_sessions, "
                "key_events, revenue) VALUES ($1, $2, 'Direct', 'a', 'b', $3, $4, -1, 0, 0, 0)",
                integration_id,
                DAY,
                tenant.workspace_id,
                tenant.project_id,
            )


async def test_a_row_is_one_per_key_and_a_page_row_has_its_own(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "traffic-unique")
    integration_id = await _integration(migrated, tenant)
    async with connection(migrated) as db:
        await _insert(db, tenant, integration_id)
        with pytest.raises(asyncpg.UniqueViolationError):
            await _insert(db, tenant, integration_id)
        # The same channel on a page is another row, and a negative page is not one
        await _insert(db, tenant, integration_id, landing=7, source="", medium="")
        with pytest.raises(asyncpg.CheckViolationError):
            await _insert(db, tenant, integration_id, landing=-1, source="x")


async def test_a_row_names_an_integration_and_a_project_of_its_own_workspace(
    migrated: PostgresServer,
) -> None:
    first = await seed_tenant(migrated, "traffic-owner-a")
    second = await seed_tenant(migrated, "traffic-owner-b")
    async with connection(migrated) as db:
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await _insert(db, second, await _integration(migrated, first))


async def test_deleting_the_integration_deletes_its_rows(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "traffic-cascade")
    integration_id = await _integration(migrated, tenant)
    async with connection(migrated) as db:
        await _insert(db, tenant, integration_id)
        await db.execute("DELETE FROM fp.integrations WHERE id = $1", integration_id)
        after = await db.fetchval(
            "SELECT count(*) FROM fp.ga4_traffic_daily WHERE integration_id = $1", integration_id
        )
    assert after == 0


async def test_each_workspace_sees_only_its_own_rows(migrated: PostgresServer) -> None:
    alpha = await seed_tenant(migrated, "traffic-rls-a")
    beta = await seed_tenant(migrated, "traffic-rls-b")
    async with connection(migrated) as db:
        await _insert(db, alpha, await _integration(migrated, alpha), channel="Alpha")
        await _insert(db, beta, await _integration(migrated, beta), channel="Beta")
    async with scoped(migrated, "app_api") as db:
        assert await db.fetchval("SELECT count(*) FROM fp.ga4_traffic_daily") == 0
    async with scoped(migrated, "app_api", workspace_id=alpha.workspace_id) as db:
        seen = {
            row["channel_group"] for row in await db.fetch("SELECT * FROM fp.ga4_traffic_daily")
        }
        assert "Alpha" in seen
        assert "Beta" not in seen
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await _insert(db, alpha, await _integration(migrated, alpha), channel="Api")
    async with scoped(migrated, "app_worker", workspace_id=beta.workspace_id) as db:
        await _insert(db, beta, await _integration(migrated, beta), channel="Worker")
        await db.execute(
            "DELETE FROM fp.ga4_traffic_daily WHERE workspace_id = $1 AND channel_group = $2",
            beta.workspace_id,
            "Worker",
        )
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE fp.ga4_traffic_daily SET sessions = 0")


async def test_the_project_and_date_index_exists(migrated: PostgresServer) -> None:
    async with connection(migrated) as db:
        definition = await db.fetchval(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = 'fp' "
            "AND tablename = 'ga4_traffic_daily' AND indexdef LIKE '%(project_id, metric_date)%'"
        )
    assert definition is not None
