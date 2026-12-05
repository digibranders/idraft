# Notes on keywords and prompts, the same as on pages

Owner request, 2026-12-05: the Keywords drawer and the Prompts drawer get a Notes tab that works and looks
exactly like the Notes tab of the Pages drawer, file attachments included.

## Where things stand

| | Pages | Keywords | Prompts |
|---|---|---|---|
| Table | `core.page_notes` (0042, 0043) | `core.keyword_notes` (0057) | none |
| Files | `core.page_note_attachments` (0044) | none | none |
| API | list, add, edit, delete, restore, upload, read file | list, add, edit, delete, restore | none |
| Web hooks | `lib/pages/notes.ts`, `lib/pages/note-mentions.ts` | `lib/keywords/notes.ts` | none |
| Web UI | `features/internal-links/inspector/drawer-notes-tab.tsx` and its `note-*` parts | plain tab in `features/cannibalization/inspector-notes.tsx` | none |
| Design preview | `il-notes.js` | Cannibalization drawer only | none |

Mentions are `page`, `user`, `issue` and `keyword` (`api/schemas/page_notes.py`).

## Owner rule: no filler text in Notes (2026-12-05)

A Notes tab has no empty-state title or sentence and no footer note ("Everyone in this workspace can read
these notes…"). An empty tab shows only the composer: label, placeholder, the save hint. The shared Notes
component in Phase 2 follows this.

## Phase 0: design preview first (owner's order, 2026-12-05)

The owner reviews every UI change in the design preview before the app is built. Build the Notes tabs of the
keyword drawer and the prompts drawer in the preview first (as Phase 3 describes), get the owner's
approval, then run Phases 1 and 2. Phase 3 then only checks the preview still matches the finished app.

## Phase 1: backend (one session)

Follow the existing per-entity pattern. Do not invent a generic notes table.

1. Keyword note files: `core.keyword_note_attachments`, the shape of 0044, with the same grants, tenant
   isolation and "the store never deletes" rule. `KeywordNote` gains `attachments`, and `KeywordNoteWrite`
   gains `attachment_ids`. Routes mirror the page ones: `POST .../tracked-keywords/{id}/note-attachments`
   and `GET .../note-attachments/{attachment_id}`.
2. Prompt notes: `core.prompt_notes` and `core.prompt_note_attachments`, the shape of 0042 to 0044, keyed to
   the prompt. Routes under `.../prompts/{prompt_id}/notes` and `.../note-attachments`: list (cursor
   paged), add, edit, delete, restore, upload, read file. Mentions as for pages, plus `prompt` if it is
   cheap (decide in the plan step and say so).
3. Shared code: lift what `page_note_files.py`, `page_notes.py` and `page_note_mentions.py` hold in common
   (sniffing, size and type limits, storage paths, mention checks, permission rules, audit entries) into
   one module the three note kinds use. Pages behaviour and responses stay byte-for-byte the same.
4. Permissions, rate limits and the audit log as for page notes. Notes of a deleted or archived prompt
   follow what keyword notes do for an archived keyword (kept and readable).
5. Tests mirror the page note tests for both new kinds, including tenant isolation and file sniffing.
   Update `backend/openapi/v1.json`.
6. Checks: ruff, ruff format, mypy, import contracts, pytest on the touched test folders (serial).
   Migrations numbered after 0059.

## Phase 2: web (one session, after Phase 1 is on develop)

1. `pnpm gen:api` in its own commit.
2. Lift the Pages notes UI into `components/app/notes/`: the tab, editor, note item, files bar, file list,
   suggest list and file box hook, driven by an adapter (list, add, change, delete, restore, upload, file
   URL, mention sources). The Pages drawer uses it with no visible change.
3. Keywords drawer (`features/rankings/keyword-inspector/keyword-inspector.tsx`): tabs become Overview and
   Notes, with the note count in the tab label as Pages shows it. It uses the shared notes UI with a
   keyword adapter.
4. Cannibalization's keyword drawer switches to the same shared UI, so a keyword's notes look the same in
   both drawers (they are the same notes).
5. Prompts drawer (`features/prompts/prompt-inspector.tsx`): adds a Notes tab with a prompt adapter.
6. Mocks: handlers for prompt notes and for keyword and prompt note files, so mock mode works.
7. Strings in `messages/en.json` after checking `docs/glossary/final-list.md`.
8. Checks: lint, typecheck, vitest on touched tests plus the glossary test, prettier, and the notes e2e
   specs one at a time.

## Phase 3: design preview (one session, after Phase 2)

Copy the app: a Notes tab in the preview's keyword drawer (`kw-grouped-drawer.js`) and prompt drawer
(`prompts-inspector.js`), built from `il-notes.js`, with Eventus notes as sample data.

## Acceptance criteria

1. In the Keywords and Prompts drawers, Notes looks and behaves exactly like Notes in the Pages drawer:
   add, edit, delete with Undo, @mentions with suggestions, attach, preview and open files.
2. A keyword's notes are the same in the Keywords and Cannibalization drawers.
3. The Pages drawer looks and behaves exactly as before.
4. No user sees or touches another workspace's notes or files. Viewers cannot write if pages forbid it.
5. Mock mode shows notes on all three drawers.
6. The design preview shows the same tabs.

## Order with other work

The Keywords header redesign (`2026-12-05-keywords-header-to-top-bar.md`) touches `rankings-screen.tsx`
and the preview's Keywords files. Phase 2 touches the keyword drawer and Phase 3 the preview's drawer, so
run the header redesign first, or Phase 1 alongside it (backend only, no shared files).
