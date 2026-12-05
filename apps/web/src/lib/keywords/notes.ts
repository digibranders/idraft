import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from '@/lib/api/client';
import { queryKey } from '@/lib/api/keys';
import { apiMutation } from '@/lib/api/query';
import type { Schemas } from '@/lib/api/types';
import { notesReadOf, useNoteWrites, type NoteScope, type NoteWrites, type NotesRead } from '@/lib/notes/writes';

const NOTES = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/notes';
const NOTE = `${NOTES}/{note_id}` as const;

export type KeywordNote = Schemas['KeywordNote'];
type KeywordNoteList = Schemas['KeywordNoteList'];

export type KeywordNotesScope = NoteScope;

const pathOf = (scope: KeywordNotesScope, trackedKeywordId: string) => ({
  workspace_id: scope.workspaceId,
  project_id: scope.projectId,
  tracked_keyword_id: trackedKeywordId,
});

/** Where the browser posts a note file of one tracked keyword. */
export const keywordNoteFilesPath = (scope: KeywordNotesScope, trackedKeywordId: string): `/api/v1/${string}` =>
  `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/tracked-keywords/${trackedKeywordId}/note-attachments`;

const notesQuery = (scope: KeywordNotesScope, trackedKeywordId: string) => {
  const path = pathOf(scope, trackedKeywordId);
  return infiniteQueryOptions({
    queryKey: queryKey(NOTES, path),
    queryFn: ({ pageParam, signal }) =>
      unwrap(api.GET(NOTES, { params: { path, query: pageParam === null ? {} : { cursor: pageParam } }, signal })),
    initialPageParam: null as string | null,
    getNextPageParam: (last: KeywordNoteList): string | null => (last.meta.has_more ? last.meta.next_cursor : null),
  });
};

export type KeywordNotesRead = NotesRead;

/** The notes of one tracked keyword, newest first, asked only while `enabled` (the tab is open). */
export function useKeywordNotes(
  scope: KeywordNotesScope,
  trackedKeywordId: string,
  enabled: boolean,
): KeywordNotesRead {
  return notesReadOf(useInfiniteQuery({ ...notesQuery(scope, trackedKeywordId), enabled }));
}

export type KeywordNoteWrites = NoteWrites;

const createNote = apiMutation('post', NOTES);
const changeNote = apiMutation('patch', NOTE);
const deleteNote = apiMutation('delete', NOTE);
const restoreNote = apiMutation('post', `${NOTE}/restore` as const);

/**
 * Add, change, delete and restore a note of one tracked keyword. A refused write rejects with the API's problem; the
 * list is read again after every write, and `onChanged` says the count on the drawer's tab may have changed.
 */
export function useKeywordNoteWrites(
  scope: KeywordNotesScope,
  trackedKeywordId: string,
  onChanged?: () => void,
): KeywordNoteWrites {
  const queryClient = useQueryClient();
  const create = useMutation(createNote);
  const change = useMutation(changeNote);
  const remove = useMutation(deleteNote);
  const restore = useMutation(restoreNote);
  const path = pathOf(scope, trackedKeywordId);
  const { queryKey: notesKey } = notesQuery(scope, trackedKeywordId);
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
      onChanged?.();
    },
  });
}
