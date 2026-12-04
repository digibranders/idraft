import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from '@/lib/api/client';
import { queryKey } from '@/lib/api/keys';
import { apiMutation } from '@/lib/api/query';
import type { Schemas } from '@/lib/api/types';

const NOTES = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/notes';
const NOTE = `${NOTES}/{note_id}` as const;

export type KeywordNote = Schemas['KeywordNote'];
type KeywordNoteList = Schemas['KeywordNoteList'];

export interface KeywordNotesScope {
  workspaceId: string;
  projectId: string;
}

const pathOf = (scope: KeywordNotesScope, trackedKeywordId: string) => ({
  workspace_id: scope.workspaceId,
  project_id: scope.projectId,
  tracked_keyword_id: trackedKeywordId,
});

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

export type KeywordNotesRead =
  | { state: 'loading' }
  | { state: 'error'; retry: () => void }
  | {
      state: 'ready';
      notes: readonly KeywordNote[];
      hasMore: boolean;
      loadMore: () => void;
      loadingMore: boolean;
    };

/** The notes of one tracked keyword, newest first, asked only while `enabled` (the tab is open). */
export function useKeywordNotes(
  scope: KeywordNotesScope,
  trackedKeywordId: string,
  enabled: boolean,
): KeywordNotesRead {
  const query = useInfiniteQuery({ ...notesQuery(scope, trackedKeywordId), enabled });
  if (query.data === undefined) {
    return query.isError ? { state: 'error', retry: () => void query.refetch() } : { state: 'loading' };
  }
  return {
    state: 'ready',
    notes: query.data.pages.flatMap((page) => page.data),
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
  };
}

export interface KeywordNoteWrites {
  add: (body: string) => Promise<void>;
  change: (noteId: string, body: string) => Promise<void>;
  remove: (noteId: string) => Promise<void>;
  /** Undo of `remove`: the API allows it only for the one who deleted the note. */
  restore: (noteId: string) => Promise<void>;
  /** A write is running. */
  pending: boolean;
}

const createNote = apiMutation('post', NOTES);
const changeNote = apiMutation('patch', NOTE);
const deleteNote = apiMutation('delete', NOTE);
const restoreNote = apiMutation('post', `${NOTE}/restore` as const);

/**
 * Add, change, delete and restore a note of one tracked keyword. A refused write rejects with the API's problem and
 * the list is read again after every write, so it always shows what the API holds.
 */
export function useKeywordNoteWrites(scope: KeywordNotesScope, trackedKeywordId: string): KeywordNoteWrites {
  const queryClient = useQueryClient();
  const create = useMutation(createNote);
  const change = useMutation(changeNote);
  const remove = useMutation(deleteNote);
  const restore = useMutation(restoreNote);
  const path = pathOf(scope, trackedKeywordId);
  const { queryKey: notesKey } = notesQuery(scope, trackedKeywordId);
  const settle = async (write: Promise<unknown>): Promise<void> => {
    try {
      await write;
    } finally {
      await queryClient.invalidateQueries({ queryKey: notesKey });
    }
  };
  return {
    add: (body) => settle(create.mutateAsync({ params: { path }, body: { body } })),
    change: (noteId, body) =>
      settle(change.mutateAsync({ params: { path: { ...path, note_id: noteId } }, body: { body } })),
    remove: (noteId) => settle(remove.mutateAsync({ params: { path: { ...path, note_id: noteId } } })),
    restore: (noteId) => settle(restore.mutateAsync({ params: { path: { ...path, note_id: noteId } } })),
    pending: create.isPending || change.isPending || remove.isPending || restore.isPending,
  };
}
