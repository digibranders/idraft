"""What tells one kind of note from another (pages, tracked keywords, prompts). A kind names its two
tables, the column that ties a note to what it is about (the owner), how the owner is checked, where
its files are served and what its audit entries hold. Everything else about notes, files and
mentions is the same for every kind and lives in `note_service.py` and `note_files.py`."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import Table
from sqlalchemy.ext.asyncio import AsyncSession

from idraft.api.audit import AuditAction
from idraft.api.workspaces.access import WorkspaceAccess

# A page is owned by its `core.urls` id, a tracked keyword and a prompt by a UUID.
type OwnerId = int | UUID
type RequireOwner = Callable[[AsyncSession, WorkspaceAccess, UUID, OwnerId], Awaitable[None]]
type FilePath = Callable[[UUID, UUID, OwnerId, UUID], str]


@dataclass(frozen=True)
class NoteActions:
    """The audit actions of a kind."""

    created: AuditAction
    updated: AuditAction
    deleted: AuditAction
    restored: AuditAction
    file_uploaded: AuditAction


@dataclass(frozen=True)
class NoteKind:
    notes: Table
    attachments: Table
    # The column of both tables that holds the owner's id, and the key an audit entry gives it.
    owner_column: str
    actions: NoteActions
    # The audit target types: `page_note` and `page_note_attachment`.
    target_type: str
    file_target_type: str
    # The name a cursor is scoped to, so a cursor of one list is refused by another.
    list_name: str
    # How a refusal names the note (`keyword note`).
    noun: str
    require_owner: RequireOwner
    # The check before a write (create, change, delete, restore, upload): a kind whose owner can be
    # deleted keeps its notes readable and refuses writes. Else the same as `require_owner`.
    require_writable: RequireOwner
    file_path: FilePath
    # `None`: every mention type is allowed.
    allowed_mentions: frozenset[str] | None
    # A page note's audit entries hold its text; the others hold ids only.
    audit_body: bool

    def of_owner(self, workspace_id: UUID, project_id: UUID, owner_id: OwnerId) -> tuple[Any, ...]:
        columns = self.notes.c
        return (
            columns.workspace_id == workspace_id,
            columns.project_id == project_id,
            columns[self.owner_column] == owner_id,
        )
