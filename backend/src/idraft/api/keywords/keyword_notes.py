"""Notes on a tracked keyword: what was decided and changed for it. The shape and the rules are
those of the notes on a page (`api/notes/note_service.py`): only the author changes a note; the
author, an owner or an admin deletes it; a delete is soft and the one who deleted can bring the note
back. A keyword note allows `user` and `page` mentions only. Every write is audited, with ids and
never the body of a note."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.keywords.keyword_note_files import KEYWORD_NOTES
from idraft.api.notes.note_service import NoteService, notes_count
from idraft.api.schemas.keyword_notes import (
    KeywordNote,
    KeywordNoteList,
    KeywordNoteListMeta,
)


async def keyword_notes_count(
    db: AsyncSession, workspace_id: UUID, project_id: UUID, tracked_keyword_id: UUID
) -> int:
    """The notes of a tracked keyword that are not deleted."""
    return await notes_count(db, KEYWORD_NOTES, workspace_id, project_id, tracked_keyword_id)


def _listing(
    views: list[KeywordNote], limit: int, next_cursor: str | None, total: int
) -> KeywordNoteList:
    return KeywordNoteList(
        data=views,
        meta=KeywordNoteListMeta(
            limit=limit, next_cursor=next_cursor, has_more=next_cursor is not None, total=total
        ),
    )


class KeywordNoteService(NoteService[KeywordNote, KeywordNoteList]):
    def __init__(self, *, sessions: async_sessionmaker[AsyncSession]) -> None:
        super().__init__(kind=KEYWORD_NOTES, sessions=sessions, note=KeywordNote, listing=_listing)
