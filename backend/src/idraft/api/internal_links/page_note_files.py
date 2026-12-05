"""Files for a page note (spec 9.8.5, decisions D21 to D27). What they share with the files of every
other kind of note (sniffing, the size and type limits, the storage path, the quota, the audit
entries) is in `api/notes/note_files.py`; this module is what a page adds: the check that the
address is one the project's crawls hold, and the path its files are served at."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.engine_service import live_project
from idraft.api.notes.note_files import NoteFileBody, NoteFileService
from idraft.api.notes.note_kind import NoteActions, NoteKind, OwnerId
from idraft.api.problems import NotFoundError
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.tables import crawl_pages, crawl_runs, page_note_attachments, page_notes
from idraft.storage.raw import ObjectStore

__all__ = ["PAGE_NOTES", "NoteFileBody", "PageNoteFileService", "file_path", "require_page"]


def file_path(workspace_id: UUID, project_id: UUID, url_id: int, attachment_id: UUID) -> str:
    """The API path of a note's file, as every answer that names a file gives it."""
    return (
        f"/api/v1/workspaces/{workspace_id}/projects/{project_id}"
        f"/internal-links/pages/{url_id}/note-attachments/{attachment_id}"
    )


async def require_page(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, url_id: int
) -> None:
    """The project is live and one of its crawls, any of them, holds the address."""
    await live_project(db, access, project_id)
    found = (
        await db.execute(
            select(crawl_pages.c.url_id)
            .join(
                crawl_runs,
                (crawl_runs.c.id == crawl_pages.c.run_id)
                & (crawl_runs.c.workspace_id == crawl_pages.c.workspace_id),
            )
            .where(
                crawl_pages.c.workspace_id == access.workspace_id,
                crawl_pages.c.url_id == url_id,
                crawl_runs.c.project_id == project_id,
            )
            .limit(1)
        )
    ).first()
    if found is None:
        raise NotFoundError


async def _require_owner(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, owner_id: OwnerId
) -> None:
    if not isinstance(owner_id, int):
        raise NotFoundError
    await require_page(db, access, project_id, owner_id)


def _file_path(workspace_id: UUID, project_id: UUID, owner_id: OwnerId, attachment_id: UUID) -> str:
    if not isinstance(owner_id, int):
        raise TypeError("a page is owned by an integer address id")
    return file_path(workspace_id, project_id, owner_id, attachment_id)


PAGE_NOTES = NoteKind(
    notes=page_notes,
    attachments=page_note_attachments,
    owner_column="url_id",
    actions=NoteActions(
        created="page_note.created",
        updated="page_note.updated",
        deleted="page_note.deleted",
        restored="page_note.restored",
        file_uploaded="page_note.file_uploaded",
    ),
    target_type="page_note",
    file_target_type="page_note_attachment",
    list_name="page-notes",
    noun="page note",
    require_owner=_require_owner,
    require_writable=_require_owner,
    file_path=_file_path,
    allowed_mentions=None,
    audit_body=True,
)


class PageNoteFileService(NoteFileService):
    def __init__(
        self, *, sessions: async_sessionmaker[AsyncSession], store: ObjectStore | None
    ) -> None:
        super().__init__(kind=PAGE_NOTES, sessions=sessions, store=store)
