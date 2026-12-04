"""Notes on a tracked keyword. Shaped like the notes on a page (`schemas/page_notes.py`) without
files, so one editor reads both. The body is plain text: stored as written, never read as markup."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from idraft.api.pagination import CursorPageInfo
from idraft.api.schemas.common import Body
from idraft.api.schemas.page_notes import (
    MENTIONS_MAX,
    NOTE_MAX,
    PageNoteAuthor,
    PageNoteMention,
    PageNoteMentionIn,
)


class KeywordNote(BaseModel):
    id: UUID
    author: PageNoteAuthor
    body: str
    mentions: list[PageNoteMention] = []
    created_at: datetime
    edited_at: datetime | None
    can_edit: bool
    can_delete: bool


class KeywordNoteWrite(Body):
    """The body of a create and of a change: trimmed, 1 to 2,000 characters, no null character.
    `mentions` omitted on a change: the stored ones whose label is still in the text stay. Only
    `user` and `page` mentions are accepted; the service refuses the others with
    `mention_not_allowed`."""

    body: str
    mentions: list[PageNoteMentionIn] | None = Field(default=None, max_length=MENTIONS_MAX)

    @field_validator("body")
    @classmethod
    def _plain(cls, value: str) -> str:
        # Every kind of white space goes from the ends: the table's check knows only spaces.
        text = value.replace("\r\n", "\n").strip()
        if not text:
            raise ValueError("A note needs text.")
        if len(text) > NOTE_MAX:
            raise ValueError("A note is at most 2,000 characters.")
        if "\x00" in text:
            raise ValueError("A note cannot hold a null character.")
        return text


class KeywordNoteResponse(BaseModel):
    data: KeywordNote


class KeywordNoteListMeta(CursorPageInfo):
    total: int


class KeywordNoteList(BaseModel):
    data: list[KeywordNote]
    meta: KeywordNoteListMeta
