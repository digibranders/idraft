"""Notes on a page (spec 9.7.2; decision D16). A note is keyed by the address, so it shows in every
crawl. The rules, the files and the audit entries are those of every kind of note
(`api/notes/note_service.py`)."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.api.internal_links.mention_sources import IssueChecks
from idraft.api.internal_links.page_note_files import PAGE_NOTES
from idraft.api.notes.note_service import NoteService
from idraft.api.notes.note_service import notes_count as count_notes
from idraft.api.schemas.page_notes import PageNote, PageNoteList, PageNoteListMeta


async def notes_count(db: AsyncSession, workspace_id: UUID, project_id: UUID, url_id: int) -> int:
    """The notes of an address that are not deleted, whatever crawl is in view."""
    return await count_notes(db, PAGE_NOTES, workspace_id, project_id, url_id)


def _listing(
    views: list[PageNote], limit: int, next_cursor: str | None, total: int
) -> PageNoteList:
    return PageNoteList(
        data=views,
        meta=PageNoteListMeta(
            limit=limit, next_cursor=next_cursor, has_more=next_cursor is not None, total=total
        ),
    )


class PageNoteService(NoteService[PageNote, PageNoteList]):
    def __init__(
        self, *, sessions: async_sessionmaker[AsyncSession], issues: IssueChecks | None = None
    ) -> None:
        super().__init__(
            kind=PAGE_NOTES, sessions=sessions, note=PageNote, listing=_listing, issues=issues
        )
