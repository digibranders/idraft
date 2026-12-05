"""Files for a note on a tracked keyword (spec 9.8.5). What they share with the files of every other
kind of note is in `api/notes/note_files.py`; this module is what a keyword adds: the check that the
project holds the tracked keyword (paused or archived included: its notes are kept), and the path
its files are served at."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.engine_service import live_project
from idraft.api.notes.note_files import NoteFileService
from idraft.api.notes.note_kind import NoteActions, NoteKind, OwnerId
from idraft.api.problems import NotFoundError
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.tables import (
    keyword_note_attachments,
    keyword_notes,
    tracked_keywords,
)
from idraft.storage.raw import ObjectStore


async def require_keyword(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, tracked_keyword_id: OwnerId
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


def file_path(
    workspace_id: UUID, project_id: UUID, tracked_keyword_id: OwnerId, attachment_id: UUID
) -> str:
    """The API path of a keyword note's file, as every answer that names a file gives it."""
    return (
        f"/api/v1/workspaces/{workspace_id}/projects/{project_id}"
        f"/tracked-keywords/{tracked_keyword_id}/note-attachments/{attachment_id}"
    )


KEYWORD_NOTES = NoteKind(
    notes=keyword_notes,
    attachments=keyword_note_attachments,
    owner_column="tracked_keyword_id",
    actions=NoteActions(
        created="keyword_note.created",
        updated="keyword_note.updated",
        deleted="keyword_note.deleted",
        restored="keyword_note.restored",
        file_uploaded="keyword_note.file_uploaded",
    ),
    target_type="keyword_note",
    file_target_type="keyword_note_attachment",
    list_name="keyword-notes",
    noun="keyword note",
    require_owner=require_keyword,
    require_writable=require_keyword,
    file_path=file_path,
    # An issue belongs to a page, and a keyword note has no use for a keyword.
    allowed_mentions=frozenset({"user", "page"}),
    audit_body=False,
)


class KeywordNoteFileService(NoteFileService):
    def __init__(
        self, *, sessions: async_sessionmaker[AsyncSession], store: ObjectStore | None
    ) -> None:
        super().__init__(kind=KEYWORD_NOTES, sessions=sessions, store=store)
