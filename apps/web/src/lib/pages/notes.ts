import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiMutation } from '@/lib/api/query';
import { PAGE_NOTE, PAGE_NOTES, checkUrlId, pageKey, pageNotesQuery } from '@/lib/internal-links/queries';
import type { LinksScope } from '@/lib/internal-links/types';
import { notesReadOf, useNoteWrites, type NoteWrites, type NotesRead } from '@/lib/notes/writes';

export {
  NOTE_COUNT_FROM,
  NOTE_MAX,
  attachmentIdsOf,
  reconcileFiles,
  type FileRef,
  type NoteChangeExtras,
  type NoteFileEdit,
  type NoteWriteExtras,
  type NotesRead,
  type ReconciledFiles,
} from '@/lib/notes/writes';

export type PageNoteWrites = NoteWrites;

/** The notes of one page, newest first, asked only while `enabled` (the tab is open). Throws `UrlIdError` for a bad id. */
export function usePageNotes(scope: LinksScope, urlId: string, enabled: boolean): NotesRead {
  return notesReadOf(useInfiniteQuery({ ...pageNotesQuery(scope, urlId), enabled }));
}

const createNote = apiMutation('post', PAGE_NOTES);
const changeNote = apiMutation('patch', PAGE_NOTE);
const deleteNote = apiMutation('delete', PAGE_NOTE);
const restoreNote = apiMutation('post', `${PAGE_NOTE}/restore` as const);

/**
 * Add, change, delete and restore a note of one page. After any write, the notes of the page and the detail of the page
 * (its `notes_count`, in every crawl) are read again, and nothing else.
 */
export function usePageNoteWrites(scope: LinksScope, urlId: string): PageNoteWrites {
  const queryClient = useQueryClient();
  const create = useMutation(createNote);
  const change = useMutation(changeNote);
  const remove = useMutation(deleteNote);
  const restore = useMutation(restoreNote);
  const path = { workspace_id: scope.workspaceId, project_id: scope.projectId, url_id: checkUrlId(urlId) };
  const notesKey = pageNotesQuery(scope, urlId).queryKey;
  const page = pageKey(scope, urlId);

  return useNoteWrites({
    notesKey,
    create: async (body) => (await create.mutateAsync({ params: { path }, body })).data,
    change: async (noteId, body) =>
      (await change.mutateAsync({ params: { path: { ...path, note_id: noteId } }, body })).data,
    remove: (noteId) => remove.mutateAsync({ params: { path: { ...path, note_id: noteId } } }),
    restore: async (noteId) => (await restore.mutateAsync({ params: { path: { ...path, note_id: noteId } } })).data,
    pending: create.isPending || change.isPending || remove.isPending || restore.isPending,
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: notesKey });
      // The detail key is the page's key and its query; the page's other reads have a name in between
      void queryClient.invalidateQueries({
        queryKey: page,
        predicate: (query) => query.queryKey.length === page.length + 1,
      });
    },
  });
}
