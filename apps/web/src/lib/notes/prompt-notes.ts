import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from '@/lib/api/client';
import { queryKey } from '@/lib/api/keys';
import { apiMutation } from '@/lib/api/query';
import type { Schemas } from '@/lib/api/types';
import { notesReadOf, useNoteWrites, type NoteScope, type NoteWrites, type NotesRead } from '@/lib/notes/writes';

const NOTES = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/prompts/{prompt_id}/notes';
const NOTE = `${NOTES}/{note_id}` as const;

export type PromptNote = Schemas['PromptNote'];
type PromptNoteList = Schemas['PromptNoteList'];

export type PromptNotesScope = NoteScope;

const pathOf = (scope: PromptNotesScope, promptId: string) => ({
  workspace_id: scope.workspaceId,
  project_id: scope.projectId,
  prompt_id: promptId,
});

/** Where the browser posts a note file of one prompt. */
export const promptNoteFilesPath = (scope: PromptNotesScope, promptId: string): `/api/v1/${string}` =>
  `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/prompts/${promptId}/note-attachments`;

const notesQuery = (scope: PromptNotesScope, promptId: string) => {
  const path = pathOf(scope, promptId);
  return infiniteQueryOptions({
    queryKey: queryKey(NOTES, path),
    queryFn: ({ pageParam, signal }) =>
      unwrap(api.GET(NOTES, { params: { path, query: pageParam === null ? {} : { cursor: pageParam } }, signal })),
    initialPageParam: null as string | null,
    getNextPageParam: (last: PromptNoteList): string | null => (last.meta.has_more ? last.meta.next_cursor : null),
  });
};

export type PromptNotesRead = NotesRead;

/** The notes of one prompt, newest first, asked only while `enabled` (the tab is open). */
export function usePromptNotes(scope: PromptNotesScope, promptId: string, enabled: boolean): PromptNotesRead {
  return notesReadOf(useInfiniteQuery({ ...notesQuery(scope, promptId), enabled }));
}

export type PromptNoteWrites = NoteWrites;

const createNote = apiMutation('post', NOTES);
const changeNote = apiMutation('patch', NOTE);
const deleteNote = apiMutation('delete', NOTE);
const restoreNote = apiMutation('post', `${NOTE}/restore` as const);

/**
 * Add, change, delete and restore a note of one prompt. A refused write rejects with the API's problem; the
 * list is read again after every write, and `onChanged` says the count on the drawer's tab may have changed.
 */
export function usePromptNoteWrites(
  scope: PromptNotesScope,
  promptId: string,
  onChanged?: () => void,
): PromptNoteWrites {
  const queryClient = useQueryClient();
  const create = useMutation(createNote);
  const change = useMutation(changeNote);
  const remove = useMutation(deleteNote);
  const restore = useMutation(restoreNote);
  const path = pathOf(scope, promptId);
  const { queryKey: notesKey } = notesQuery(scope, promptId);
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
