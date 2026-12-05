"""Notes on a prompt. Reading needs `data:read`; writing needs `notes:write`, and the
service then asks who wrote, or who deleted, the note."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from idraft.api.ai.prompt_notes import PromptNoteService
from idraft.api.pagination import CURSOR_MAX
from idraft.api.permissions import Permission
from idraft.api.request_info import Info
from idraft.api.resources import Resources, get_resources
from idraft.api.schemas.prompt_notes import PromptNoteList, PromptNoteResponse, PromptNoteWrite
from idraft.api.workspaces.access import WorkspaceAccess
from idraft.api.workspaces.dependencies import require_permission

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/prompts/{prompt_id}/notes",
    tags=["ai"],
)

ReadData = Annotated[WorkspaceAccess, Depends(require_permission(Permission.DATA_READ))]
WriteNotes = Annotated[WorkspaceAccess, Depends(require_permission(Permission.NOTES_WRITE))]


def get_prompt_notes(
    resources: Annotated[Resources, Depends(get_resources)],
) -> PromptNoteService:
    return resources.prompt_notes


PromptNotes = Annotated[PromptNoteService, Depends(get_prompt_notes)]


@router.get(
    "",
    summary="One prompt: its notes, newest first",
    description="The notes that are not deleted. `can_edit` and `can_delete` say what the caller "
    "may do with each. `404 not_found` for a prompt that is not in the project; an archived "
    "or deleted one still shows its notes.",
)
async def list_prompt_notes(
    project_id: UUID,
    prompt_id: UUID,
    access: ReadData,
    service: PromptNotes,
    cursor: Annotated[
        str | None,
        Query(max_length=CURSOR_MAX, description="`meta.next_cursor` of the previous page."),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> PromptNoteList:
    return await service.list(access, project_id, prompt_id, cursor=cursor, limit=limit)


@router.post(
    "",
    status_code=201,
    summary="Add a note to a prompt",
    description="Plain text, up to 2,000 characters once trimmed, empty only when a file is "
    "attached; line breaks inside are kept. Mentions are "
    "`user`, `page` or `keyword`; `issue` is `422 mention_not_allowed`.",
)
async def create_prompt_note(
    project_id: UUID,
    prompt_id: UUID,
    body: PromptNoteWrite,
    access: WriteNotes,
    service: PromptNotes,
    info: Info,
) -> PromptNoteResponse:
    return PromptNoteResponse(data=await service.create(access, project_id, prompt_id, body, info))


@router.patch(
    "/{note_id}",
    summary="Change your note",
    description="Only the one who wrote the note; anyone else gets `403 forbidden`. `edited_at` "
    "is set only when the body or the mentions really changed.",
)
async def update_prompt_note(
    project_id: UUID,
    prompt_id: UUID,
    note_id: UUID,
    body: PromptNoteWrite,
    access: WriteNotes,
    service: PromptNotes,
    info: Info,
) -> PromptNoteResponse:
    return PromptNoteResponse(
        data=await service.update(access, project_id, prompt_id, note_id, body, info)
    )


@router.delete(
    "/{note_id}",
    status_code=204,
    summary="Delete a note",
    description="The one who wrote it, an owner or an admin. The one who deleted can bring it "
    "back with `POST .../restore`. Deleting a deleted note is `404 not_found`.",
)
async def delete_prompt_note(
    project_id: UUID,
    prompt_id: UUID,
    note_id: UUID,
    access: WriteNotes,
    service: PromptNotes,
    info: Info,
) -> Response:
    await service.delete(access, project_id, prompt_id, note_id, info)
    return Response(status_code=204)


@router.post(
    "/{note_id}/restore",
    summary="Bring a deleted note back",
    description="Only the one who deleted it. A note that is not deleted is `404 not_found`.",
)
async def restore_prompt_note(
    project_id: UUID,
    prompt_id: UUID,
    note_id: UUID,
    access: WriteNotes,
    service: PromptNotes,
    info: Info,
) -> PromptNoteResponse:
    return PromptNoteResponse(
        data=await service.restore(access, project_id, prompt_id, note_id, info)
    )
