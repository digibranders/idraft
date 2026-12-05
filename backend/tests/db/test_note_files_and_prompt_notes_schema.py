"""Migration 0061: files on keyword notes, and notes on a prompt with their files."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import asyncpg
import pytest

from tests.conftest import PostgresServer
from tests.db.support import Tenant, connection, insert_prompt, scoped, seed_tenant

type Db = asyncpg.Connection[asyncpg.Record]

# Each kind of file has its notes table and the column of what the note is about.
FILES = [
    pytest.param(
        "core.keyword_note_attachments", "core.keyword_notes", "tracked_keyword_id", id="keyword"
    ),
    pytest.param("core.prompt_note_attachments", "core.prompt_notes", "prompt_id", id="prompt"),
]


@asynccontextmanager
async def refused(db: Db, error: type[Exception]) -> AsyncIterator[None]:
    """The statements inside are refused with `error`, and the transaction goes on."""
    with pytest.raises(error):
        async with db.transaction():
            yield


async def _owner(db: Db, tenant: Tenant, column: str) -> uuid.UUID:
    """The tracked keyword the seed made, or a prompt of the tenant's project."""
    if column == "tracked_keyword_id":
        keyword_id: uuid.UUID = await db.fetchval(
            "SELECT tracked_keyword_id FROM core.keyword_notes WHERE project_id = $1",
            tenant.project_id,
        )
        return keyword_id
    prompt_id, _ = await insert_prompt(
        db, tenant.workspace_id, tenant.project_id, f"Which CRM {uuid.uuid4().hex}?"
    )
    return prompt_id


async def _note(db: Db, tenant: Tenant, notes: str, column: str, owner_id: uuid.UUID) -> uuid.UUID:
    note_id: uuid.UUID = await db.fetchval(
        f"INSERT INTO {notes} (workspace_id, project_id, {column}, author_id, body) "
        "VALUES ($1, $2, $3, $4, 'A note') RETURNING id",
        tenant.workspace_id,
        tenant.project_id,
        owner_id,
        tenant.owner_id,
    )
    return note_id


async def _file(
    db: Db,
    tenant: Tenant,
    table: str,
    column: str,
    owner_id: uuid.UUID,
    *,
    name: str = "brief.pdf",
    size: int = 1024,
    content_type: str = "application/pdf",
    note_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
) -> uuid.UUID:
    attachment_id = uuid.uuid4()
    project = project_id or tenant.project_id
    await db.execute(
        f"INSERT INTO {table} (id, workspace_id, project_id, {column}, note_id, uploaded_by, "
        "storage_key, original_name, size_bytes, content_type) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        attachment_id,
        tenant.workspace_id,
        project,
        owner_id,
        note_id,
        tenant.owner_id,
        f"notes/v1/{tenant.workspace_id}/{project}/{attachment_id}.zst",
        name,
        size,
        content_type,
    )
    return attachment_id


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
@pytest.mark.parametrize("size", [1, 10_485_760])
async def test_a_file_of_1_byte_and_of_10_mb_is_stored(
    migrated: PostgresServer, table: str, notes: str, column: str, size: int
) -> None:
    tenant = await seed_tenant(migrated, f"nf-size-{column}-{size}")
    async with connection(migrated) as db:
        await _file(db, tenant, table, column, await _owner(db, tenant, column), size=size)


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("size", 0),
        ("size", 10_485_761),
        ("content_type", "image/svg+xml"),
        ("content_type", "text/html"),
        ("name", ""),
        ("name", "x" * 256),
    ],
)
async def test_a_file_out_of_bounds_is_refused(
    migrated: PostgresServer, table: str, notes: str, column: str, field: str, value: object
) -> None:
    tenant = await seed_tenant(migrated, f"nf-bad-{column}-{field}-{len(str(value))}")
    async with connection(migrated) as db:
        owner_id = await _owner(db, tenant, column)
        with pytest.raises(asyncpg.CheckViolationError):
            await _file(db, tenant, table, column, owner_id, **{field: value})  # type: ignore[arg-type]


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
async def test_removed_at_needs_a_note_and_a_storage_key_is_unique(
    migrated: PostgresServer, table: str, notes: str, column: str
) -> None:
    tenant = await seed_tenant(migrated, f"nf-removed-{column}")
    async with connection(migrated) as db:
        owner_id = await _owner(db, tenant, column)
        file_id = await _file(db, tenant, table, column, owner_id)
        async with refused(db, asyncpg.CheckViolationError):
            await db.execute(f"UPDATE {table} SET removed_at = now() WHERE id = $1", file_id)
        note_id = await _note(db, tenant, notes, column, owner_id)
        await db.execute(
            f"UPDATE {table} SET note_id = $2, removed_at = now() WHERE id = $1", file_id, note_id
        )
        key = await db.fetchval(f"SELECT storage_key FROM {table} WHERE id = $1", file_id)
        async with refused(db, asyncpg.UniqueViolationError):
            await db.execute(
                f"INSERT INTO {table} (workspace_id, project_id, {column}, uploaded_by, "
                "storage_key, original_name, size_bytes, content_type) "
                "VALUES ($1, $2, $3, $4, $5, 'a.txt', 1, 'text/plain')",
                tenant.workspace_id,
                tenant.project_id,
                owner_id,
                tenant.owner_id,
                key,
            )


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
async def test_a_file_cannot_name_an_owner_or_a_note_of_another_workspace(
    migrated: PostgresServer, table: str, notes: str, column: str
) -> None:
    first = await seed_tenant(migrated, f"nf-fk-first-{column}")
    second = await seed_tenant(migrated, f"nf-fk-second-{column}")
    async with connection(migrated) as db:
        mine = await _owner(db, first, column)
        theirs = await _owner(db, second, column)
        their_note = await _note(db, second, notes, column, theirs)
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await _file(db, first, table, column, theirs)
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await _file(db, first, table, column, mine, note_id=their_note)


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
async def test_the_api_attaches_and_removes_but_cannot_delete_or_change_the_rest(
    migrated: PostgresServer, table: str, notes: str, column: str
) -> None:
    tenant = await seed_tenant(migrated, f"nf-grants-{column}")
    async with connection(migrated) as db:
        owner_id = await _owner(db, tenant, column)
        await _file(db, tenant, table, column, owner_id)
        note_id = await _note(db, tenant, notes, column, owner_id)
    async with scoped(migrated, "app_api", workspace_id=tenant.workspace_id) as db:
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute(f"DELETE FROM {table}")
        for field, value in (
            ("storage_key", "'other'"),
            ("size_bytes", "1"),
            ("content_type", "'text/plain'"),
            ("uploaded_by", f"'{tenant.owner_id}'"),
            ("original_name", "'x'"),
            (column, f"'{owner_id}'"),
        ):
            async with refused(db, asyncpg.InsufficientPrivilegeError):
                await db.execute(f"UPDATE {table} SET {field} = {value}")
        attached = await db.execute(f"UPDATE {table} SET note_id = $1, removed_at = now()", note_id)
    assert attached != "UPDATE 0"


@pytest.mark.parametrize(("table", "notes", "column"), FILES)
async def test_the_worker_has_no_access_and_another_workspace_sees_no_file(
    migrated: PostgresServer, table: str, notes: str, column: str
) -> None:
    first = await seed_tenant(migrated, f"nf-iso-first-{column}")
    second = await seed_tenant(migrated, f"nf-iso-second-{column}")
    async with connection(migrated) as db:
        await _file(db, first, table, column, await _owner(db, first, column))
        await _file(db, second, table, column, await _owner(db, second, column))
    async with scoped(migrated, "app_worker", workspace_id=first.workspace_id) as db:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await db.fetch(f"SELECT id FROM {table}")
    async with scoped(migrated, "app_api", workspace_id=second.workspace_id) as db:
        rows = await db.fetch(f"SELECT workspace_id FROM {table}")
    assert rows
    assert {row["workspace_id"] for row in rows} == {second.workspace_id}


async def test_deleting_the_project_removes_the_notes_and_files_of_its_prompts(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "pn-cascade")
    async with connection(migrated) as db:
        # A project of its own: the seeded one has crawl runs and schedules that block a delete.
        project_id: uuid.UUID = await db.fetchval(
            "INSERT INTO core.projects (workspace_id, name, slug, created_by) "
            "VALUES ($1, 'Second', 'second', $2) RETURNING id",
            tenant.workspace_id,
            tenant.owner_id,
        )
        prompt_id, _ = await insert_prompt(
            db, tenant.workspace_id, project_id, f"Which CRM {uuid.uuid4().hex}?"
        )
        note_id: uuid.UUID = await db.fetchval(
            "INSERT INTO core.prompt_notes (workspace_id, project_id, prompt_id, author_id, body) "
            "VALUES ($1, $2, $3, $4, 'A note') RETURNING id",
            tenant.workspace_id,
            project_id,
            prompt_id,
            tenant.owner_id,
        )
        await _file(
            db,
            tenant,
            "core.prompt_note_attachments",
            "prompt_id",
            prompt_id,
            note_id=note_id,
            project_id=project_id,
        )
        count = "SELECT count(*) FROM {} WHERE project_id = $1"
        before = [
            await db.fetchval(count.format(t), project_id)
            for t in ("core.prompt_notes", "core.prompt_note_attachments")
        ]
        await db.execute("DELETE FROM core.projects WHERE id = $1", project_id)
        after = [
            await db.fetchval(count.format(t), project_id)
            for t in ("core.prompt_notes", "core.prompt_note_attachments")
        ]
    assert (before, after) == ([1, 1], [0, 0])


async def test_a_prompt_note_body_may_be_empty_but_not_long_or_untrimmed(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "pn-body")
    insert = (
        "INSERT INTO core.prompt_notes (workspace_id, project_id, prompt_id, author_id, body) "
        "VALUES ($1, $2, $3, $4, $5)"
    )
    async with connection(migrated) as db:
        prompt_id = await _owner(db, tenant, "prompt_id")
        args = (tenant.workspace_id, tenant.project_id, prompt_id, tenant.owner_id)
        for body in ("", "x", "x" * 2000):
            await db.execute(insert, *args, body)
        for body in ("x" * 2001, " x", "x "):
            async with refused(db, asyncpg.CheckViolationError):
                await db.execute(insert, *args, body)


async def test_prompt_notes_have_mentions_capped_at_20_and_deleted_columns_set_together(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "pn-checks")
    async with connection(migrated) as db:
        prompt_id = await _owner(db, tenant, "prompt_id")
        note_id = await _note(db, tenant, "core.prompt_notes", "prompt_id", prompt_id)
        default = await db.fetchval("SELECT mentions FROM core.prompt_notes WHERE id = $1", note_id)
        entry = '{"type": "user", "label": "@a", "target": "t"}'
        await db.execute(
            "UPDATE core.prompt_notes SET mentions = $2::jsonb WHERE id = $1",
            note_id,
            "[" + ",".join([entry] * 20) + "]",
        )
        async with refused(db, asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE core.prompt_notes SET mentions = $2::jsonb WHERE id = $1",
                note_id,
                "[" + ",".join([entry] * 21) + "]",
            )
        async with refused(db, asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE core.prompt_notes SET deleted_at = now() WHERE id = $1", note_id
            )
    assert default == "[]"


async def test_a_prompt_note_belongs_to_a_prompt_of_its_workspace_and_goes_with_it(
    migrated: PostgresServer,
) -> None:
    first = await seed_tenant(migrated, "pn-fk-first")
    second = await seed_tenant(migrated, "pn-fk-second")
    async with connection(migrated) as db:
        theirs = await _owner(db, second, "prompt_id")
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            await _note(db, first, "core.prompt_notes", "prompt_id", theirs)
        mine = await _owner(db, first, "prompt_id")
        await _note(db, first, "core.prompt_notes", "prompt_id", mine)
        await db.execute("DELETE FROM core.prompt_notes WHERE prompt_id = $1", mine)


async def test_the_api_cannot_delete_a_prompt_note_or_change_who_wrote_it(
    migrated: PostgresServer,
) -> None:
    tenant = await seed_tenant(migrated, "pn-grants")
    async with connection(migrated) as db:
        prompt_id = await _owner(db, tenant, "prompt_id")
        await _note(db, tenant, "core.prompt_notes", "prompt_id", prompt_id)
    async with scoped(migrated, "app_api", workspace_id=tenant.workspace_id) as db:
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("DELETE FROM core.prompt_notes")
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE core.prompt_notes SET author_id = $1", tenant.owner_id)
        async with refused(db, asyncpg.InsufficientPrivilegeError):
            await db.execute("UPDATE core.prompt_notes SET prompt_id = $1", uuid.uuid4())
        edited = await db.execute(
            "UPDATE core.prompt_notes SET body = 'Changed', mentions = '[]'::jsonb, "
            "edited_at = now()"
        )
    assert edited != "UPDATE 0"


async def test_another_workspace_sees_no_prompt_note_of_this_one(migrated: PostgresServer) -> None:
    first = await seed_tenant(migrated, "pn-iso-first")
    second = await seed_tenant(migrated, "pn-iso-second")
    async with connection(migrated) as db:
        await _note(
            db, first, "core.prompt_notes", "prompt_id", await _owner(db, first, "prompt_id")
        )
        await _note(
            db, second, "core.prompt_notes", "prompt_id", await _owner(db, second, "prompt_id")
        )
    async with scoped(migrated, "app_api", workspace_id=second.workspace_id) as db:
        rows = await db.fetch("SELECT workspace_id FROM core.prompt_notes")
    assert rows
    assert {row["workspace_id"] for row in rows} == {second.workspace_id}
