"""Notes on a prompt. The same shape as the notes on a page (`schemas/page_notes.py`), files
included, so one editor reads all three. The body is plain text: stored as written, never read as
markup."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, Field

from idraft.api.schemas.page_notes import (
    FILES_MAX,
    PageNote,
    PageNoteListMeta,
    PageNoteWrite,
)


class PromptNote(PageNote):
    pass


class PromptNoteWrite(PageNoteWrite):
    """The body of a create and of a change: trimmed, at most 2,000 characters, no null character.
    It may be empty only when the note holds a file: the service refuses a note with neither.
    `mentions` omitted on a change: the stored ones whose label is still in the text stay. Only
    `user`, `page` and `keyword` mentions are accepted; the service refuses `issue` with
    `mention_not_allowed`. `attachment_ids` omitted on a change: the files are unchanged; given,
    it is the exact list of the note's files afterwards."""

    attachment_ids: list[UUID] | None = Field(
        default=None,
        description="Files uploaded for this prompt and not yet attached, at most 5.",
        json_schema_extra={"maxItems": FILES_MAX},
    )


class PromptNoteResponse(BaseModel):
    data: PromptNote


class PromptNoteListMeta(PageNoteListMeta):
    pass


class PromptNoteList(BaseModel):
    data: list[PromptNote]
    meta: PromptNoteListMeta
