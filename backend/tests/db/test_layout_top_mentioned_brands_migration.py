"""Migration 0056: the Share of voice card of a stored layout becomes Top mentioned brands, in its
place, without options; the headline number of the same name and every other card stay."""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

import asyncpg
from alembic import command

from idraft.db.migrate import alembic_config
from tests.conftest import PostgresServer

_OLD = {
    "schema": 1,
    "numbers": [{"metric": "ai.share_of_voice", "engine": "chatgpt_web"}],
    "cards": [
        {"id": "visibility-split", "type": "ai.visibility_split", "width": "full"},
        {
            "id": "share-of-voice",
            "type": "ai.share_of_voice",
            "width": "half",
            "options": {"rows": "5"},
        },
        {"id": "top-domains", "type": "sources.top_domains", "width": "half"},
    ],
}
_ALREADY_NEW = {
    "schema": 1,
    "cards": [
        {"id": "top-mentioned-brands", "type": "ai.top_mentioned_brands", "width": "third"},
        {"id": "share-of-voice", "type": "ai.share_of_voice", "width": "half"},
    ],
}
_WITHOUT = {"schema": 1, "cards": [{"id": "a", "type": "ai.visibility_split", "width": "full"}]}


async def _layout(
    db: asyncpg.Connection[Any],
    workspace: uuid.UUID,
    user: uuid.UUID,
    screen: str,
    document: object,
) -> uuid.UUID:
    row_id: uuid.UUID = await db.fetchval(
        "INSERT INTO core.layouts (workspace_id, owner_user_id, screen, document, schema_version, "
        "updated_by) VALUES ($1, NULL, $2, $3::jsonb, 1, $4) RETURNING id",
        workspace,
        screen,
        json.dumps(document),
        user,
    )
    return row_id


def test_the_old_card_becomes_the_new_one_and_other_documents_are_left_alone(
    pg: PostgresServer,
) -> None:
    name = f"layouts_{uuid.uuid4().hex[:8]}"
    asyncio.run(pg.create_database(name))
    url = pg.url("migrator", name)
    config = alembic_config(url)
    command.upgrade(config, "0055")

    async def seed() -> dict[str, uuid.UUID]:
        db = await asyncpg.connect(url)
        try:
            user: uuid.UUID = await db.fetchval(
                "INSERT INTO auth.users (email, name, password_hash) "
                "VALUES ($1, 'x', 'argon2id$test') RETURNING id",
                f"{name}@example.test",
            )
            ids: dict[str, uuid.UUID] = {}
            for label, document in (("old", _OLD), ("new", _ALREADY_NEW), ("none", _WITHOUT)):
                workspace: uuid.UUID = await db.fetchval(
                    "INSERT INTO auth.workspaces (name, slug) VALUES ($1::text, $1::text) "
                    "RETURNING id",
                    f"{name}-{label}",
                )
                ids[label] = await _layout(db, workspace, user, "ai_overview", document)
            return ids
        finally:
            await db.close()

    ids = asyncio.run(seed())
    command.upgrade(config, "0056")

    async def read() -> dict[str, Any]:
        db = await asyncpg.connect(url)
        try:
            rows = await db.fetch(
                "SELECT id, document FROM core.layouts WHERE id = ANY($1::uuid[])",
                list(ids.values()),
            )
            return {str(row["id"]): json.loads(row["document"]) for row in rows}
        finally:
            await db.close()

    after = asyncio.run(read())
    old = after[str(ids["old"])]
    assert old["cards"] == [
        {"id": "visibility-split", "type": "ai.visibility_split", "width": "full"},
        {"id": "top-mentioned-brands", "type": "ai.top_mentioned_brands", "width": "half"},
        {"id": "top-domains", "type": "sources.top_domains", "width": "half"},
    ]
    # The headline number keeps its name
    assert old["numbers"] == _OLD["numbers"]
    # A document that has the new card, or no old one, is not touched
    assert after[str(ids["new"])] == _ALREADY_NEW
    assert after[str(ids["none"])] == _WITHOUT

    command.downgrade(config, "0055")
    restored = asyncio.run(read())[str(ids["old"])]
    assert restored["cards"][1] == {
        "id": "share-of-voice",
        "type": "ai.share_of_voice",
        "width": "half",
    }
