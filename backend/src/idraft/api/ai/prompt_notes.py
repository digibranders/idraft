"""Notes on a prompt: what was decided and changed for it. The shape and the rules are those of the
notes on a page (`api/notes/note_service.py`): only the author changes a note; the author, an owner
or an admin deletes it; a delete is soft and the one who deleted can bring the note back. A prompt
note allows `user`, `page` and `keyword` mentions. Every write is audited, with ids and never the
body of a note. The notes of an archived or deleted prompt are kept and readable."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.ai.prompt_note_files import PROMPT_NOTES
from idraft.api.notes.note_service import NoteService
from idraft.api.schemas.prompt_notes import PromptNote, PromptNoteList, PromptNoteListMeta


def _listing(
    views: list[PromptNote], limit: int, next_cursor: str | None, total: int
) -> PromptNoteList:
    return PromptNoteList(
        data=views,
        meta=PromptNoteListMeta(
            limit=limit, next_cursor=next_cursor, has_more=next_cursor is not None, total=total
        ),
    )


class PromptNoteService(NoteService[PromptNote, PromptNoteList]):
    def __init__(self, *, sessions: async_sessionmaker[AsyncSession]) -> None:
        super().__init__(kind=PROMPT_NOTES, sessions=sessions, note=PromptNote, listing=_listing)
