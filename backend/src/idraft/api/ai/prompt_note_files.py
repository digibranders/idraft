"""Files for a note on a prompt (spec 9.8.5). What they share with the files of every other kind of
note is in `api/notes/note_files.py`; this module is what a prompt adds: the check that the project
holds the prompt (archived or deleted included: its notes are kept and readable, as a keyword's
are; a deleted prompt takes no write), and the path its files are served at."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.engine_service import live_project
from idraft.api.notes.note_files import NoteFileService
from idraft.api.notes.note_kind import NoteActions, NoteKind, OwnerId
from idraft.api.problems import NotFoundError
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.db.tables import ai_prompts, prompt_note_attachments, prompt_notes
from idraft.storage.raw import ObjectStore


async def require_prompt(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, prompt_id: OwnerId
) -> None:
    """The project is live and holds the prompt, paused, archived or deleted included: its notes
    are kept."""
    await live_project(db, access, project_id)
    found: bool = (
        await db.execute(
            select(
                exists().where(
                    ai_prompts.c.workspace_id == access.workspace_id,
                    ai_prompts.c.project_id == project_id,
                    ai_prompts.c.id == prompt_id,
                )
            )
        )
    ).scalar_one()
    if not found:
        raise NotFoundError


async def require_live_prompt(
    db: AsyncSession, access: WorkspaceAccess, project_id: UUID, prompt_id: OwnerId
) -> None:
    """Before a write: the prompt is not deleted. A deleted prompt keeps its notes readable and
    takes no new write, as every other write to a deleted prompt is `404 not_found`. An archived
    prompt (`is_active` false) still takes them."""
    await require_prompt(db, access, project_id, prompt_id)
    live: bool = (
        await db.execute(
            select(
                exists().where(
                    ai_prompts.c.workspace_id == access.workspace_id,
                    ai_prompts.c.project_id == project_id,
                    ai_prompts.c.id == prompt_id,
                    ai_prompts.c.deleted_at.is_(None),
                )
            )
        )
    ).scalar_one()
    if not live:
        raise NotFoundError


def file_path(workspace_id: UUID, project_id: UUID, prompt_id: OwnerId, attachment_id: UUID) -> str:
    """The API path of a prompt note's file, as every answer that names a file gives it."""
    return (
        f"/api/v1/workspaces/{workspace_id}/projects/{project_id}"
        f"/prompts/{prompt_id}/note-attachments/{attachment_id}"
    )


PROMPT_NOTES = NoteKind(
    notes=prompt_notes,
    attachments=prompt_note_attachments,
    owner_column="prompt_id",
    actions=NoteActions(
        created="prompt_note.created",
        updated="prompt_note.updated",
        deleted="prompt_note.deleted",
        restored="prompt_note.restored",
        file_uploaded="prompt_note.file_uploaded",
    ),
    target_type="prompt_note",
    file_target_type="prompt_note_attachment",
    list_name="prompt-notes",
    noun="prompt note",
    require_owner=require_prompt,
    require_writable=require_live_prompt,
    file_path=file_path,
    # An issue belongs to a page. `prompt` is not a mention type (the page schema shares the list).
    allowed_mentions=frozenset({"user", "page", "keyword"}),
    audit_body=False,
)


class PromptNoteFileService(NoteFileService):
    def __init__(
        self, *, sessions: async_sessionmaker[AsyncSession], store: ObjectStore | None
    ) -> None:
        super().__init__(kind=PROMPT_NOTES, sessions=sessions, store=store)
