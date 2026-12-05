"""Notes on anything a note can be kept on (spec 9.7.2; decision D16): one service for every kind.
Only a note's author changes it; the author, an owner or an admin deletes it; a delete is soft and
the one who deleted can bring the note back. A note has text or at least one file. Every write is
audited, and what an entry holds is the kind's to say (`NoteKind.audit_body`)."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Row, Select, func, insert, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api import audit
from idraft.api.internal_links.mention_sources import IssueChecks, NoIssueChecks
from idraft.api.internal_links.page_note_mentions import (
    StoredMention,
    as_snapshot,
    check_mentions,
    of_row,
    paths_of,
    stored_in_text,
)
from idraft.api.notes.note_files import FileChange, attach, attachments_of
from idraft.api.notes.note_kind import NoteKind, OwnerId
from idraft.api.pagination import cursor_instant, decode_cursor, encode_cursor, invalid_cursor
from idraft.api.permissions import Permission, Role
from idraft.api.problems import FieldError, ForbiddenError, NotFoundError, invalid_fields
from idraft.api.request_info import RequestInfo
from idraft.api.schemas.page_notes import (
    PageNote,
    PageNoteAuthor,
    PageNoteMention,
    PageNoteMentionIn,
    PageNoteWrite,
)
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.engine import workspace_transaction
from idraft.db.tables import users


async def notes_count(
    db: AsyncSession, kind: NoteKind, workspace_id: UUID, project_id: UUID, owner_id: OwnerId
) -> int:
    """The notes of an owner that are not deleted."""
    count: int = (
        await db.execute(
            select(func.count())
            .select_from(kind.notes)
            .where(
                *kind.of_owner(workspace_id, project_id, owner_id),
                kind.notes.c.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    return count


def _notes(
    kind: NoteKind, access: WorkspaceAccess, project_id: UUID, owner_id: OwnerId
) -> Select[Any]:
    """The owner's notes that are not deleted, each with its author's name."""
    columns = kind.notes.c
    return (
        select(
            columns.id,
            columns.author_id,
            users.c.name.label("author_name"),
            columns.body,
            columns.mentions,
            columns.created_at,
            columns.edited_at,
        )
        .join(users, users.c.id == columns.author_id)
        .where(
            *kind.of_owner(access.workspace_id, project_id, owner_id), columns.deleted_at.is_(None)
        )
    )


def _may_delete(access: WorkspaceAccess, author_id: UUID) -> bool:
    return author_id == access.user_id or access.role in (Role.OWNER, Role.ADMIN)


def _after(cursor: str, scope: dict[str, object]) -> tuple[datetime, UUID]:
    key = decode_cursor(cursor, scope=scope)
    if len(key) != 2 or not isinstance(key[1], str):
        raise invalid_cursor()
    try:
        return cursor_instant(key[0]), UUID(key[1])
    except ValueError:
        raise invalid_cursor() from None


def _require_content(body: str, live_files: int) -> None:
    """A note has text or at least one file: an empty note is never stored."""
    if not body and not live_files:
        raise invalid_fields(
            [FieldError("body", "body_required", "A note has text or at least one file.")]
        )


def _refuse_other_types(kind: NoteKind, mentions: Sequence[PageNoteMentionIn]) -> None:
    """A kind may allow only some mention types: an issue belongs to a page, and a keyword note
    has no use for a keyword."""
    allowed = kind.allowed_mentions
    if allowed is None:
        return
    refused = [
        FieldError(
            f"mentions[{index}].type",
            "mention_not_allowed",
            f"A {mention.type} cannot be mentioned in a {kind.noun}.",
        )
        for index, mention in enumerate(mentions)
        if mention.type not in allowed
    ]
    if refused:
        raise invalid_fields(refused)


def _snapshot(
    kind: NoteKind, body: str, mentions: Sequence[StoredMention], files: list[dict[str, str | int]]
) -> audit.Snapshot:
    """A note as an audit entry holds it. Ids and names, and the text only for a kind that keeps
    it; a kind that keeps no text lists files only when there are some."""
    snapshot: dict[str, Any] = {}
    if kind.audit_body:
        snapshot["body"] = body
    snapshot["mentions"] = as_snapshot(mentions)
    if kind.audit_body or files:
        snapshot["attachment_ids"] = files
    return snapshot


class NoteService[N: PageNote, L]:
    def __init__(
        self,
        *,
        kind: NoteKind,
        sessions: async_sessionmaker[AsyncSession],
        note: Callable[..., N],
        listing: Callable[[list[N], int, str | None, int], L],
        issues: IssueChecks | None = None,
    ) -> None:
        self._kind = kind
        self._sessions = sessions
        self._note = note
        self._listing = listing
        self._issues: IssueChecks = NoIssueChecks() if issues is None else issues

    def _transaction(self, access: WorkspaceAccess) -> AbstractAsyncContextManager[AsyncSession]:
        return workspace_transaction(self._sessions, access.workspace_id, user_id=access.user_id)

    async def _views(
        self, db: AsyncSession, access: WorkspaceAccess, rows: Sequence[Row[Any]]
    ) -> list[N]:
        """The notes as the API shows them. A page chip shows the address's current path, read
        once for the whole list and never taken from what the client sent; so are the files, in
        one statement."""
        stored = [of_row(row.mentions) for row in rows]
        paths = await paths_of(db, [mention for mentions in stored for mention in mentions])
        files = await attachments_of(db, self._kind, access.workspace_id, [row.id for row in rows])
        writes = access.holds(Permission.NOTES_WRITE)
        return [
            self._note(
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
                attachments=files.get(row.id, []),
                created_at=row.created_at,
                edited_at=row.edited_at,
                can_edit=writes and row.author_id == access.user_id,
                can_delete=writes and _may_delete(access, row.author_id),
            )
            for row, mentions in zip(rows, stored, strict=True)
        ]

    async def _one(
        self,
        db: AsyncSession,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        note_id: UUID,
    ) -> N:
        row = (
            await db.execute(
                _notes(self._kind, access, project_id, owner_id).where(
                    self._kind.notes.c.id == note_id
                )
            )
        ).one()
        return (await self._views(db, access, [row]))[0]

    async def _locked(
        self,
        db: AsyncSession,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        note_id: UUID,
        *,
        deleted: bool,
    ) -> Row[Any]:
        """The note of this owner, locked for a write: one that is deleted, or one that is not."""
        columns = self._kind.notes.c
        state = columns.deleted_at.is_not(None) if deleted else columns.deleted_at.is_(None)
        row = (
            await db.execute(
                select(columns.author_id, columns.body, columns.mentions, columns.deleted_by)
                .where(
                    *self._kind.of_owner(access.workspace_id, project_id, owner_id),
                    columns.id == note_id,
                    state,
                )
                .with_for_update()
            )
        ).one_or_none()
        if row is None:
            raise NotFoundError
        return row

    async def _change(
        self,
        db: AsyncSession,
        access: WorkspaceAccess,
        project_id: UUID,
        note_id: UUID,
        **values: object,
    ) -> None:
        columns = self._kind.notes.c
        await db.execute(
            update(self._kind.notes)
            .where(
                columns.workspace_id == access.workspace_id,
                columns.project_id == project_id,
                columns.id == note_id,
            )
            .values(**values)
        )

    async def _audit(
        self,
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
            target_type=self._kind.target_type,
            target_id=note_id,
            info=info,
            before=before,
            after=after,
        )

    async def list(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        *,
        cursor: str | None,
        limit: int,
    ) -> L:
        """Newest first."""
        kind = self._kind
        columns = kind.notes.c
        scope: dict[str, object] = {
            "list": kind.list_name,
            "project_id": str(project_id),
            kind.owner_column: owner_id if isinstance(owner_id, int) else str(owner_id),
        }
        async with self._transaction(access) as db:
            await kind.require_owner(db, access, project_id, owner_id)
            statement = _notes(kind, access, project_id, owner_id)
            if cursor is not None:
                created, note_id = _after(cursor, scope)
                statement = statement.where(
                    tuple_(columns.created_at, columns.id) < tuple_(created, note_id)
                )
            rows = (
                await db.execute(
                    statement.order_by(columns.created_at.desc(), columns.id.desc()).limit(
                        limit + 1
                    )
                )
            ).all()
            total = await notes_count(db, kind, access.workspace_id, project_id, owner_id)
            shown = rows[:limit]
            views = await self._views(db, access, shown)
        next_cursor = (
            encode_cursor([shown[-1].created_at.isoformat(), str(shown[-1].id)], scope=scope)
            if len(rows) > limit
            else None
        )
        return self._listing(views, limit, next_cursor, total)

    async def create(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        body: PageNoteWrite,
        info: RequestInfo,
    ) -> N:
        kind = self._kind
        async with self._transaction(access) as db:
            await kind.require_writable(db, access, project_id, owner_id)
            _refuse_other_types(kind, body.mentions or [])
            mentions = await check_mentions(
                db, access, project_id, body.body, body.mentions or [], self._issues
            )
            _require_content(body.body, len(body.attachment_ids or []))
            note_id: UUID = (
                await db.execute(
                    insert(kind.notes)
                    .values(
                        workspace_id=access.workspace_id,
                        project_id=project_id,
                        author_id=access.user_id,
                        body=body.body,
                        mentions=mentions,
                        **{kind.owner_column: owner_id},
                    )
                    .returning(kind.notes.c.id)
                )
            ).scalar_one()
            files = await attach(
                db,
                kind,
                access,
                project_id,
                owner_id,
                note_id,
                body.attachment_ids or [],
                replace=False,
            )
            await self._audit(
                db,
                access,
                kind.actions.created,
                note_id,
                info,
                after={
                    kind.owner_column: str(owner_id),
                    **_snapshot(kind, body.body, mentions, files.after),
                },
            )
            return await self._one(db, access, project_id, owner_id, note_id)

    async def update(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        note_id: UUID,
        body: PageNoteWrite,
        info: RequestInfo,
    ) -> N:
        kind = self._kind
        async with self._transaction(access) as db:
            await kind.require_writable(db, access, project_id, owner_id)
            note = await self._locked(db, access, project_id, owner_id, note_id, deleted=False)
            if note.author_id != access.user_id:
                raise ForbiddenError("Only the one who wrote a note can change it.")
            before = of_row(note.mentions)
            _refuse_other_types(kind, body.mentions or [])
            kept: list[StoredMention] = (
                stored_in_text(body.body, before)
                if body.mentions is None
                else await check_mentions(
                    db, access, project_id, body.body, body.mentions, self._issues
                )
            )
            files: FileChange = await attach(
                db, kind, access, project_id, owner_id, note_id, body.attachment_ids, replace=True
            )
            _require_content(body.body, len(files.after))
            if note.body != body.body or kept != before or files.changed:
                await self._change(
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
                    kind.actions.updated,
                    note_id,
                    info,
                    before=_snapshot(kind, note.body, before, files.before),
                    after=_snapshot(kind, body.body, kept, files.after),
                )
            return await self._one(db, access, project_id, owner_id, note_id)

    async def delete(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        note_id: UUID,
        info: RequestInfo,
    ) -> None:
        """Soft: the row stays, so the one who deleted can bring the note back."""
        kind = self._kind
        async with self._transaction(access) as db:
            await kind.require_writable(db, access, project_id, owner_id)
            note = await self._locked(db, access, project_id, owner_id, note_id, deleted=False)
            if not _may_delete(access, note.author_id):
                raise ForbiddenError(
                    "Only the one who wrote a note, an owner or an admin can delete it."
                )
            await self._change(
                db, access, project_id, note_id, deleted_at=func.now(), deleted_by=access.user_id
            )
            snapshot: dict[str, str] = {kind.owner_column: str(owner_id)}
            if kind.audit_body:
                snapshot["body"] = note.body
            snapshot["author_id"] = str(note.author_id)
            await self._audit(db, access, kind.actions.deleted, note_id, info, before=snapshot)

    async def restore(
        self,
        access: WorkspaceAccess,
        project_id: UUID,
        owner_id: OwnerId,
        note_id: UUID,
        info: RequestInfo,
    ) -> N:
        kind = self._kind
        async with self._transaction(access) as db:
            await kind.require_writable(db, access, project_id, owner_id)
            note = await self._locked(db, access, project_id, owner_id, note_id, deleted=True)
            if note.deleted_by != access.user_id:
                raise ForbiddenError("Only the one who deleted a note can bring it back.")
            await self._change(db, access, project_id, note_id, deleted_at=None, deleted_by=None)
            await self._audit(db, access, kind.actions.restored, note_id, info)
            return await self._one(db, access, project_id, owner_id, note_id)
