"""Notes on a tracked keyword. The same shape as the notes on a page (`schemas/page_notes.py`),
files included, so one editor reads both. The body is plain text: stored as written, never read as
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


class KeywordNote(PageNote):
    pass


class KeywordNoteWrite(PageNoteWrite):
    """The body of a create and of a change: trimmed, at most 2,000 characters, no null character.
    It may be empty only when the note holds a file: the service refuses a note with neither.
    `mentions` omitted on a change: the stored ones whose label is still in the text stay. Only
    `user` and `page` mentions are accepted; the service refuses the others with
    `mention_not_allowed`. `attachment_ids` omitted on a change: the files are unchanged; given, it
    is the exact list of the note's files afterwards."""

    attachment_ids: list[UUID] | None = Field(
        default=None,
        description="Files uploaded for this tracked keyword and not yet attached, at most 5.",
        json_schema_extra={"maxItems": FILES_MAX},
    )


class KeywordNoteResponse(BaseModel):
    data: KeywordNote


class KeywordNoteListMeta(PageNoteListMeta):
    pass


class KeywordNoteList(BaseModel):
    data: list[KeywordNote]
    meta: KeywordNoteListMeta
