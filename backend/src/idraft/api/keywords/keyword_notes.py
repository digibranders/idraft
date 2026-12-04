"""Notes on a tracked keyword: what was decided and changed for it. The shape and the rules are
those of the notes on a page (`api/internal_links/page_notes.py`): only the author changes a note;
the author, an owner or an admin deletes it; a delete is soft and the one who deleted can bring the
note back. A keyword note allows `user` and `page` mentions only. Every write is audited, with ids
and never the body of a note that was not changed."""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Row, Select, exists, func, insert, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api import audit
from idraft.api.ai.engine_service import live_project
from idraft.api.internal_links.mention_sources import NoIssueChecks
from idraft.api.internal_links.page_note_mentions import (
    StoredMention,
    as_snapshot,
    check_mentions,
    of_row,
    paths_of,
    stored_in_text,
)
from idraft.api.pagination import cursor_instant, decode_cursor, encode_cursor, invalid_cursor
from idraft.api.permissions import Permission, Role
from idraft.api.problems import FieldError, ForbiddenError, NotFoundError, invalid_fields
from idraft.api.request_info import RequestInfo
from idraft.api.schemas.keyword_notes import (
    KeywordNote,
    KeywordNoteList,
    KeywordNoteListMeta,
    KeywordNoteWrite,
)
from idraft.api.schemas.page_notes import PageNoteAuthor, PageNoteMention, PageNoteMentionIn
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.engine import workspace_transaction
from idraft.db.tables import keyword_notes, tracked_keywords, users

ALLOWED_MENTIONS = frozenset({"user", "page"})


def _of_keyword(workspace_id: UUID, project_id: UUID, tracked_keyword_id: UUID) -> tuple[Any, ...]:
    return (
        keyword_notes.c.workspace_id == workspace_id,
        keyword_notes.c.project_id == project_id,
        keyword_notes.c.tracked_keyword_id == tracked_keyword_id,
    )


async def keyword_notes_count(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, tracked_keyword_id: UUID
) -> int:
    """The notes of a tracked keyword that are not deleted."""
    count: int = (
        await db.execute(
            select(func.count())
            .select_from(keyword_notes)
            .where(
                *_of_keyword(workspace_id, project_id, tracked_keyword_id),
                keyword_notes.c.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    return count


async def _require_keyword(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, tracked_keyword_id: UUID
) -> None:
    """The project is live and holds the tracked keyword, paused or archived included: its notes
    are kept."""
    await live_project(db, access, project_id)
    found: bool = (
        await db.execute(
            select(
                exists().where(
                    tracked_keywords.c.workspace_id == access.workspace_id,
                    tracked_keywords.c.project_id == project_id,
                    tracked_keywords.c.id == tracked_keyword_id,
                )
            )
        )
    ).scalar_one()
    if not found:
        raise NotFoundError


def _notes(access: WorkspaceAccess, project_id: UUID, tracked_keyword_id: UUID) -> Select[Any]:
    """The keyword's notes that are not deleted, each with its author's name."""
    return (
        select(
            keyword_notes.c.id,
            keyword_notes.c.author_id,
            users.c.name.label("author_name"),
            keyword_notes.c.body,
            keyword_notes.c.mentions,
            keyword_notes.c.created_at,
            keyword_notes.c.edited_at,
        )
        .join(users, users.c.id == keyword_notes.c.author_id)
        .where(
            *_of_keyword(access.workspace_id, project_id, tracked_keyword_id),
            keyword_notes.c.deleted_at.is_(None),
        )
    )


def _may_delete(access: WorkspaceAccess, author_id: UUID) -> bool:
    return author_id == access.user_id or access.role in (Role.OWNER, Role.ADMIN)


def _refuse_other_types(mentions: Sequence[PageNoteMentionIn]) -> None:
    """Only `user` and `page`: an issue belongs to a page, and a keyword note has no use for a
    keyword."""
    refused = [
        FieldError(
            f"mentions[{index}].type",
            "mention_not_allowed",
            f"A {mention.type} cannot be mentioned in a keyword note.",
        )
        for index, mention in enumerate(mentions)
        if mention.type not in ALLOWED_MENTIONS
    ]
    if refused:
        raise invalid_fields(refused)


async def _views(
    db: AsyncSession, access: WorkspaceAccess, rows: Sequence[Row[Any]]
) -> list[KeywordNote]:
    """The notes as the API shows them. A page chip shows the address's current path, read once
    for the whole list and never taken from what the client sent."""
    stored = [of_row(row.mentions) for row in rows]
    paths = await paths_of(db, [mention for mentions in stored for mention in mentions])
    writes = access.holds(Permission.NOTES_WRITE)
    return [
        KeywordNote(
            id=row.id,
            author=PageNoteAuthor(id=row.author_id, name=row.author_name),
            body=row.body,
            mentions=[
                PageNoteMention(
                    **mention,
                    path=paths.get(mention["target"]) if mention["type"] == "page" else None,
                )
                for mention in mentions
            ],
            created_at=row.created_at,
            edited_at=row.edited_at,
            can_edit=writes and row.author_id == access.user_id,
            can_delete=writes and _may_delete(access, row.author_id),
        )
        for row, mentions in zip(rows, stored, strict=True)
    ]


def _after(cursor: str, scope: dict[str, object]) -> tuple[datetime, UUID]:
    key = decode_cursor(cursor, scope=scope)
    if len(key) != 2 or not isinstance(key[1], str):
        raise invalid_cursor()
    try:
        return cursor_instant(key[0]), UUID(key[1])
    except ValueError:
        raise invalid_cursor() from None


async def _locked(
    db: AsyncSession,
    access: WorkspaceAccess,
    project_id: UUID,
    tracked_keyword_id: UUID,
    note_id: UUID,
    *,
    deleted: bool,
) -> Row[Any]:
    """The note of this keyword, locked for a write: one that is deleted, or one that is not."""
    state = (
        keyword_notes.c.deleted_at.is_not(None) if deleted else keyword_notes.c.deleted_at.is_(None)
    )
    row = (
        await db.execute(
            select(
                keyword_notes.c.author_id,
                keyword_notes.c.body,
                keyword_notes.c.mentions,
                keyword_notes.c.deleted_by,
            )
            .where(
                *_of_keyword(access.workspace_id, project_id, tracked_keyword_id),
                keyword_notes.c.id == note_id,
                state,
            )
            .with_for_update()
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError
    return row


async def _change(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, note_id: UUID, **values: object
) -> None:
    await db.execute(
        update(keyword_notes)
        .where(
            keyword_notes.c.workspace_id == access.workspace_id,
            keyword_notes.c.project_id == project_id,
            keyword_notes.c.id == note_id,
        )
        .values(**values)
    )


class KeywordNoteService:
    def __init__(self, *, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    def _transaction(self, access: WorkspaceAccess) -> AbstractAsyncContextManager[AsyncSession]:
        return workspace_transaction(self._sessions, access.workspace_id, user_id=access.user_id)

    @staticmethod
    async def _one(
        db: AsyncSession,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        note_id: UUID,
    ) -> KeywordNote:
        row = (
            await db.execute(
                _notes(access, project_id, tracked_keyword_id).where(keyword_notes.c.id == note_id)
            )
        ).one()
        return (await _views(db, access, [row]))[0]

    @staticmethod
    async def _audit(
        db: AsyncSession,
        access: WorkspaceAccess,
        action: audit.AuditAction,
        note_id: UUID,
        info: RequestInfo,
        *,
        before: audit.Snapshot | None = None,
        after: audit.Snapshot | None = None,
    ) -> None:
        await audit.record(
            db,
            workspace_id=access.workspace_id,
            actor_id=access.user_id,
            action=action,
            target_type="keyword_note",
            target_id=note_id,
            info=info,
            before=before,
            after=after,
        )

    async def list(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        *,
        cursor: str | None,
        limit: int,
    ) -> KeywordNoteList:
        """Newest first."""
        scope: dict[str, object] = {
            "list": "keyword-notes",
            "project_id": str(project_id),
            "tracked_keyword_id": str(tracked_keyword_id),
        }
        async with self._transaction(access) as db:
            await _require_keyword(db, access, project_id, tracked_keyword_id)
            statement = _notes(access, project_id, tracked_keyword_id)
            if cursor is not None:
                created, note_id = _after(cursor, scope)
                statement = statement.where(
                    tuple_(keyword_notes.c.created_at, keyword_notes.c.id)
                    < tuple_(created, note_id)
                )
            rows = (
                await db.execute(
                    statement.order_by(
                        keyword_notes.c.created_at.desc(), keyword_notes.c.id.desc()
                    ).limit(limit + 1)
                )
            ).all()
            total = await keyword_notes_count(
                db, access.workspace_id, project_id, tracked_keyword_id
            )
            shown = rows[:limit]
            views = await _views(db, access, shown)
        next_cursor = (
            encode_cursor([shown[-1].created_at.isoformat(), str(shown[-1].id)], scope=scope)
            if len(rows) > limit
            else None
        )
        return KeywordNoteList(
            data=views,
            meta=KeywordNoteListMeta(
                limit=limit, next_cursor=next_cursor, has_more=next_cursor is not None, total=total
            ),
        )

    async def create(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        body: KeywordNoteWrite,
        info: RequestInfo,
    ) -> KeywordNote:
        async with self._transaction(access) as db:
            await _require_keyword(db, access, project_id, tracked_keyword_id)
            _refuse_other_types(body.mentions or [])
            mentions = await check_mentions(
                db, access, project_id, body.body, body.mentions or [], NoIssueChecks()
            )
            note_id: UUID = (
                await db.execute(
                    insert(keyword_notes)
                    .values(
                        workspace_id=access.workspace_id,
                        project_id=project_id,
                        tracked_keyword_id=tracked_keyword_id,
                        author_id=access.user_id,
                        body=body.body,
                        mentions=mentions,
                    )
                    .returning(keyword_notes.c.id)
                )
            ).scalar_one()
            await self._audit(
                db,
                access,
                "keyword_note.created",
                note_id,
                info,
                after={
                    "tracked_keyword_id": str(tracked_keyword_id),
                    "mentions": as_snapshot(mentions),
                },
            )
            return await self._one(db, access, project_id, tracked_keyword_id, note_id)

    async def update(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        note_id: UUID,
        body: KeywordNoteWrite,
        info: RequestInfo,
    ) -> KeywordNote:
        async with self._transaction(access) as db:
            await _require_keyword(db, access, project_id, tracked_keyword_id)
            note = await _locked(db, access, project_id, tracked_keyword_id, note_id, deleted=False)
            if note.author_id != access.user_id:
                raise ForbiddenError("Only the one who wrote a note can change it.")
            before = of_row(note.mentions)
            _refuse_other_types(body.mentions or [])
            kept: list[StoredMention] = (
                stored_in_text(body.body, before)
                if body.mentions is None
                else await check_mentions(
                    db, access, project_id, body.body, body.mentions, NoIssueChecks()
                )
            )
            if note.body != body.body or kept != before:
                await _change(
                    db,
                    access,
                    project_id,
                    note_id,
                    body=body.body,
                    mentions=kept,
                    edited_at=func.now(),
                )
                await self._audit(
                    db,
                    access,
                    "keyword_note.updated",
                    note_id,
                    info,
                    before={"mentions": as_snapshot(before)},
                    after={"mentions": as_snapshot(kept)},
                )
            return await self._one(db, access, project_id, tracked_keyword_id, note_id)

    async def delete(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        note_id: UUID,
        info: RequestInfo,
    ) -> None:
        """Soft: the row stays, so the one who deleted can bring the note back."""
        async with self._transaction(access) as db:
            await _require_keyword(db, access, project_id, tracked_keyword_id)
            note = await _locked(db, access, project_id, tracked_keyword_id, note_id, deleted=False)
            if not _may_delete(access, note.author_id):
                raise ForbiddenError(
                    "Only the one who wrote a note, an owner or an admin can delete it."
                )
            await _change(
                db,
                access,
                project_id,
                note_id,
                deleted_at=func.now(),
                deleted_by=access.user_id,
            )
            await self._audit(
                db,
                access,
                "keyword_note.deleted",
                note_id,
                info,
                before={
                    "tracked_keyword_id": str(tracked_keyword_id),
                    "author_id": str(note.author_id),
                },
            )

    async def restore(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        tracked_keyword_id: UUID,
        note_id: UUID,
        info: RequestInfo,
    ) -> KeywordNote:
        async with self._transaction(access) as db:
            await _require_keyword(db, access, project_id, tracked_keyword_id)
            note = await _locked(db, access, project_id, tracked_keyword_id, note_id, deleted=True)
            if note.deleted_by != access.user_id:
                raise ForbiddenError("Only the one who deleted a note can bring it back.")
            await _change(db, access, project_id, note_id, deleted_at=None, deleted_by=None)
            await self._audit(db, access, "keyword_note.restored", note_id, info)
            return await self._one(db, access, project_id, tracked_keyword_id, note_id)
