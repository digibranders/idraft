"""Migration 0050: the state of a page day, final or fresh (Search Console fresh days, spec
2026-12-01 decision D14)."""

from __future__ import annotations

import asyncpg
import pytest
from alembic import command

from idraft.db.migrate import alembic_config, upgrade_to_head
from tests.conftest import PostgresServer
from tests.db.support import connection, seed_tenant
from tests.db.test_migrations import _fresh_database, _query


async def test_a_page_day_stored_without_a_state_is_final(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "page-state")
    async with connection(migrated) as db:
        state = await db.fetchval(
            "SELECT data_state FROM fp.gsc_page_daily WHERE workspace_id = $1",
            tenant.workspace_id,
        )
    assert state == "final"


async def test_a_state_other_than_final_or_all_is_refused(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "page-state-bad")
    async with connection(migrated) as db:
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE fp.gsc_page_daily SET data_state = 'hourly' WHERE workspace_id = $1",
                tenant.workspace_id,
            )


def test_walking_down_to_0049_removes_the_column_and_walking_up_restores_it(
    pg: PostgresServer,
) -> None:
    url = _fresh_database(pg, "page_state_walk")
    upgrade_to_head(url)
    column = (
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'fp' "
        "AND table_name = 'gsc_page_daily' AND column_name = 'data_state'"
    )
    assert _query(url, column) == ["data_state"]

    command.downgrade(alembic_config(url), "0049")
    assert _query(url, column) == []

    upgrade_to_head(url)
    assert _query(url, column) == ["data_state"]
