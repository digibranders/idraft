import type { Route } from 'next';

import type { MentionKinds } from '@/lib/pages/note-mentions';
import type { NoteSources } from '@/lib/pages/note-sources';
import type { NoteFileUpload } from '@/lib/pages/note-uploads';
import type { NoteScope, NoteWrites, NotesRead } from '@/lib/notes/writes';

/**
 * What the shared Notes tab needs from what the notes are about (a page, a tracked keyword, a prompt): where its notes
 * and files are read and written, what its box can mention, and where a mention leads. The members are hooks, called
 * by the tab in the same order on every render, so one adapter serves one tab for as long as it is mounted.
 */
export interface NotesAdapter {
  scope: NoteScope;
  /** Names the owner of the notes among its kind (`url id`, `keyword:<id>`, `prompt:<id>`): keys the drafts. */
  draftId: string;
  /** The notes, asked only while `enabled` (the tab is open). */
  useRead: (enabled: boolean) => NotesRead;
  useWrites: () => NoteWrites;
  /** One box's uploads: the box that adds a note and each box of an edit have one. */
  useUpload: () => NoteFileUpload;
  /** What the box offers to mention, for the word being typed. */
  useSources: (query: string, enabled: boolean) => NoteSources;
  /** Names the box that adds a note ("Add a note to /pricing"). */
  addLabel: string;
  /** What the empty box says. */
  placeholder: string;
  /** The line over the retry button when the notes cannot be read. */
  loadFailed: string;
  /** The kinds of mention (`page`, `issue`, `keyword`) the box offers with `/` commands; teammates always. */
  mentionKinds: MentionKinds;
  /** Opens the page of a page chip. */
  openPage: (urlId: string) => void;
  /** The route of a check on the Issues page; `null` when this kind of note has no issue chips. */
  issueHref: (checkId: string) => Route | null;
}
