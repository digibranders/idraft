"""Migration 0052: the site footprint tables, the cost workload and the budget group (WP-78
task 3)."""

from __future__ import annotations

import asyncio
from typing import Any

import asyncpg
import pytest
from alembic import command

from idraft.db.migrate import alembic_config, upgrade_to_head
from tests.conftest import PostgresServer
from tests.db.support import Tenant, connection, scoped, seed_tenant
from tests.db.test_migrations import _fresh_database, _query

TABLES = (
    "footprint_reads",
    "footprint_totals",
    "footprint_answers",
    "footprint_history",
    "footprint_competitors",
    "footprint_brands",
)
_READ = (
    "INSERT INTO ai.footprint_reads (workspace_id, project_id, trigger, state, site_domain, "
    "location_code, language_code, estimate_usd) VALUES ($1, $2, 'manual', $3, $4, 2356, 'en', 1)"
)
_BRAND = "INSERT INTO ai.footprint_brands (workspace_id, project_id, domain) VALUES ($1, $2, $3)"


async def _read(db: asyncpg.Connection[Any], tenant: Tenant, state: str, domain: str) -> None:
    await db.execute(_READ, tenant.workspace_id, tenant.project_id, state, domain)


async def test_the_tables_have_row_security_and_a_tenant_policy(migrated: PostgresServer) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT c.relname, c.relrowsecurity, "
            "(SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'ai' "
            " AND p.tablename = c.relname AND p.policyname = 'tenant_isolation') AS policies "
            "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = 'ai' AND c.relname = ANY($1)",
            list(TABLES),
        )
    assert {row["relname"] for row in rows} == set(TABLES)
    assert all(row["relrowsecurity"] and row["policies"] == 1 for row in rows)


async def test_the_api_sees_only_its_own_workspace(migrated: PostgresServer) -> None:
    mine = await seed_tenant(migrated, "footprint-mine")
    other = await seed_tenant(migrated, "footprint-other")
    async with scoped(migrated, "app_api", workspace_id=mine.workspace_id) as db:
        for table in TABLES:
            seen = await db.fetch(f"SELECT workspace_id FROM ai.{table}")
            assert seen, table
            assert {row["workspace_id"] for row in seen} == {mine.workspace_id}, table
    assert other.workspace_id != mine.workspace_id


async def test_the_workload_and_the_budget_group_are_accepted(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "footprint-cost")
    async with connection(migrated) as db:
        await db.execute(
            "INSERT INTO ops.budgets (workspace_id, workload, limit_usd) "
            "VALUES ($1, 'llm_mentions', 5)",
            tenant.workspace_id,
        )
        columns = {
            row["column_name"]
            for row in await db.fetch(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'ops' AND table_name = 'provider_cost_events'"
            )
        }
        assert {"workload", "workspace_id", "project_id", "cost_usd"} <= columns
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                "INSERT INTO ops.budgets (workspace_id, workload, limit_usd) "
                "VALUES ($1, 'no_such_group', 5)",
                tenant.workspace_id,
            )


async def test_the_price_book_has_the_request_and_the_row_price(migrated: PostgresServer) -> None:
    async with connection(migrated) as db:
        rows = await db.fetch(
            "SELECT endpoint, price_unit, unit_price_usd::text AS price "
            "FROM ops.provider_price_book "
            "WHERE endpoint LIKE 'llm_mentions/%' ORDER BY endpoint"
        )
    assert [(r["endpoint"], r["price_unit"], r["price"]) for r in rows] == [
        ("llm_mentions/request", "request", "0.10000000"),
        ("llm_mentions/row", "row", "0.00100000"),
    ]


async def test_a_second_active_read_of_one_brand_is_refused_and_another_brand_is_allowed(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "footprint-active")
    async with connection(migrated) as db:
        await _read(db, tenant, "queued", "active.example")
        with pytest.raises(asyncpg.UniqueViolationError):
            await _read(db, tenant, "posted", "active.example")
        await _read(db, tenant, "queued", "other.example")
        await _read(db, tenant, "done", "active.example")
        await _read(db, tenant, "done", "active.example")


async def test_a_sixth_live_brand_is_refused_and_a_removed_one_does_not_count(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "footprint-six")
    async with connection(migrated) as db:
        # seed_tenant already holds one live brand.
        for number in range(4):
            await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, f"b{number}.example")
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, "six.example")
        await db.execute(
            "UPDATE ai.footprint_brands SET removed_at = now() WHERE domain = 'b0.example'"
        )
        await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, "six.example")
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE ai.footprint_brands SET removed_at = NULL WHERE domain = 'b0.example'"
            )


async def test_two_adds_racing_cannot_make_a_sixth(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "footprint-race")
    async with connection(migrated) as db:
        for number in range(3):
            await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, f"b{number}.example")

    async def add(domain: str) -> bool:
        async with connection(migrated) as db:
            try:
                await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, domain)
            except asyncpg.CheckViolationError:
                return False
            return True

    # Four live now (one from the seed): room for exactly one more.
    results = await asyncio.gather(add("r1.example"), add("r2.example"), add("r3.example"))
    assert sorted(results) == [False, False, True]
    async with connection(migrated) as db:
        live: int = await db.fetchval(
            "SELECT count(*) FROM ai.footprint_brands WHERE project_id = $1 AND removed_at IS NULL",
            tenant.project_id,
        )
    assert live == 5


async def test_a_brand_is_unique_per_project_and_domain(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "footprint-unique")
    async with connection(migrated) as db:
        await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, "dup.example")
        with pytest.raises(asyncpg.UniqueViolationError):
            await db.execute(_BRAND, tenant.workspace_id, tenant.project_id, "dup.example")


def test_the_downgrade_restores_the_old_constraints_and_walking_up_restores_them_again(
    pg: PostgresServer,
) -> None:
    url = _fresh_database(pg, "footprint_walk")
    upgrade_to_head(url)
    tables = "SELECT tablename FROM pg_tables WHERE tablename LIKE 'footprint_%'"
    checks = (
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conname IN ('budgets_workload_check', 'provider_cost_events_workload_check')"
    )
    assert len(_query(url, tables)) == len(TABLES)

    command.downgrade(alembic_config(url), "0051")
    assert _query(url, tables) == []
    assert all("llm_mentions" not in check for check in _query(url, checks))

    upgrade_to_head(url)
    assert len(_query(url, tables)) == len(TABLES)
    assert all("llm_mentions" in check for check in _query(url, checks))
