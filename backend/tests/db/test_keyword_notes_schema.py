"""Migration 0057: notes on a tracked keyword."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import asyncpg
import pytest

from tests.conftest import PostgresServer
from tests.db.support import Tenant, connection, scoped, seed_tenant

type Db = asyncpg.Connection[asyncpg.Record]

_INSERT = (
    "INSERT INTO core.keyword_notes (workspace_id, project_id, tracked_keyword_id, author_id, "
    "body) VALUES ($1, $2, $3, $4, $5)"
)


@asynccontextmanager
async def refused(db: Db, error: type[Exception]) -> AsyncIterator[None]:
    """The statements inside are refused with `error`, and the transaction goes on."""
    with pytest.raises(error):
        async with db.transaction():
            yield


async def _tracked(db: Db, tenant: Tenant) -> uuid.UUID:
    """The tracked keyword the seed made, and the note the seed put on it."""
    tracked_id: uuid.UUID = await db.fetchval(
        "SELECT tracked_keyword_id FROM core.keyword_notes WHERE project_id = $1",
        tenant.project_id,
    )
    return tracked_id


async def _note_id(db: Db, tenant: Tenant, tracked_id: uuid.UUID) -> uuid.UUID:
    note_id: uuid.UUID = await db.fetchval(
        _INSERT + " RETURNING id",
        tenant.workspace_id,
        tenant.project_id,
        tracked_id,
        tenant.owner_id,
        "A note",
    )
    return note_id


async def _seeded(pg: PostgresServer, label: str) -> Tenant:
    tenant = await seed_tenant(pg, label)
    async with connection(pg) as db:
        assert await db.fetchval("SELECT count(*) FROM core.keyword_notes") >= 1
    return tenant


async def test_a_body_of_1_and_of_2000_characters_is_stored(migrated: PostgresServer) -> None:
    tenant = await _seeded(migrated, "knotes-length")
    async with connection(migrated) as db:
        tracked_id = await _tracked(db, tenant)
        for body in ("x", "x" * 2000):
            await db.execute(
                _INSERT, tenant.workspace_id, tenant.project_id, tracked_id, tenant.owner_id, body
            )
        stored = await db.fetchval(
            "SELECT count(*) FROM core.keyword_notes WHERE tracked_keyword_id = $1", tracked_id
        )
    assert stored == 3


async def test_an_empty_body_is_stored_because_a_note_may_hold_only_files(
    migrated: PostgresServer,
) -> None:
    tenant = await _seeded(migrated, "knotes-empty")
    async with connection(migrated) as db:
        tracked_id = await _tracked(db, tenant)
        await db.execute(
            _INSERT, tenant.workspace_id, tenant.project_id, tracked_id, tenant.owner_id, ""
        )


@pytest.mark.parametrize("body", ["x" * 2001, " x", "x "])
async def test_a_too_long_or_untrimmed_body_is_refused(migrated: PostgresServer, body: str) -> None:
    tenant = await _seeded(migrated, "knotes-body")
    async with connection(migrated) as db:
        tracked_id = await _tracked(db, tenant)
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                _INSERT, tenant.workspace_id, tenant.project_id, tracked_id, tenant.owner_id, body
            )


async def test_deleted_at_and_deleted_by_are_set_together(migrated: PostgresServer) -> None:
    tenant = await _seeded(migrated, "knotes-deleted")
    async with connection(migrated) as db:
        note_id = await _note_id(db, tenant, await _tracked(db, tenant))
        async with refused(db, asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE core.keyword_notes SET deleted_at = now() WHERE id = $1", note_id
            )
        async with refused(db, asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE core.keyword_notes SET deleted_by = $2 WHERE id = $1",
                note_id,
                tenant.owner_id,
            )
        await db.execute(
            "UPDATE core.keyword_notes SET deleted_at = now(), deleted_by = $2 WHERE id = $1",
            note_id,
            tenant.owner_id,
        )


async def test_mentions_default_to_an_empty_list_and_hold_at_most_20(
    migrated: PostgresServer,
) -> None:
    tenant = await _seeded(migrated, "knotes-mentions")
    entry = '{"type": "page", "label": "@/a", "target": "1"}'
    async with connection(migrated) as db:
        note_id = await _note_id(db, tenant, await _tracked(db, tenant))
        assert (
            await db.fetchval(
                "SELECT mentions::text FROM core.keyword_notes WHERE id = $1", note_id
            )
            == "[]"
        )
        for count in (1, 20):
            await db.execute(
                "UPDATE core.keyword_notes SET mentions = $2::jsonb WHERE id = $1",
                note_id,
                "[" + ", ".join([entry] * count) + "]",
            )
        for refused_value in ('"text"', '{"type": "page"}', "[" + ", ".join([entry] * 21) + "]"):
            async with refused(db, asyncpg.CheckViolationError):
                await db.execute(
                    "UPDATE core.keyword_notes SET mentions = $2::jsonb WHERE id = $1",
                    note_id,
                    refused_value,
                )


async def test_a_note_for_a_keyword_that_does_not_exist_is_refused(
    migrated: PostgresServer,
) -> None:
    tenant = await _seeded(migrated, "knotes-missing")
    async with connection(migrated) as db:
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await db.execute(
                _INSERT,
                tenant.workspace_id,
                tenant.project_id,
                uuid.uuid4(),
                tenant.owner_id,
                "Note",
            )


async def test_a_note_cannot_name_a_keyword_of_another_project(migrated: PostgresServer) -> None:
    tenant = await _seeded(migrated, "knotes-project")
    async with connection(migrated) as db:
        tracked_id = await _tracked(db, tenant)
        other_project: uuid.UUID = await db.fetchval(
            "INSERT INTO core.projects (workspace_id, name, slug, created_by) "
            "VALUES ($1, 'Second', 'second', $2) RETURNING id",
            tenant.workspace_id,
            tenant.owner_id,
        )
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await db.execute(
                _INSERT, tenant.workspace_id, other_project, tracked_id, tenant.owner_id, "Note"
            )


async def test_a_hard_delete_of_the_tracked_keyword_removes_its_notes(
    migrated: PostgresServer,
) -> None:
    tenant = await _seeded(migrated, "knotes-cascade")
    async with connection(migrated) as db:
        tracked_id = await _tracked(db, tenant)
        before = await db.fetchval(
            "SELECT count(*) FROM core.keyword_notes WHERE tracked_keyword_id = $1", tracked_id
        )
        await db.execute("DELETE FROM seo.tracked_keywords WHERE id = $1", tracked_id)
        after = await db.fetchval(
            "SELECT count(*) FROM core.keyword_notes WHERE tracked_keyword_id = $1", tracked_id
        )
    assert before >= 1
    assert after == 0


async def test_the_api_cannot_delete_a_row_or_change_who_wrote_it(
    migrated: PostgresServer,
) -> None:
    tenant = await _seeded(migrated, "knotes-grants")
    async with scoped(migrated, "app_api", workspace_id=tenant.workspace_id) as db:
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("DELETE FROM core.keyword_notes")
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE core.keyword_notes SET author_id = $1", tenant.owner_id)
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE core.keyword_notes SET created_at = now()")
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE core.keyword_notes SET tracked_keyword_id = $1", uuid.uuid4())
        edited = await db.execute(
            "UPDATE core.keyword_notes SET body = 'Changed', mentions = '[]'::jsonb, "
            "edited_at = now()"
        )
    assert edited != "UPDATE 0"


async def test_another_workspace_sees_no_note_of_this_one(migrated: PostgresServer) -> None:
    first = await _seeded(migrated, "knotes-first")
    second = await _seeded(migrated, "knotes-second")
    async with scoped(migrated, "app_api", workspace_id=second.workspace_id) as db:
        rows = await db.fetch("SELECT workspace_id FROM core.keyword_notes")
    assert rows
    assert {row["workspace_id"] for row in rows} == {second.workspace_id}
    assert first.workspace_id not in {row["workspace_id"] for row in rows}
