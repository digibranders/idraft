'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useDebouncedValue } from '@/lib/dom/use-debounced-value';
import { DEFAULT_PAGE_QUERY, isPageRowPage, pagesQuery } from '@/lib/internal-links/queries';
import type { NoteScope } from '@/lib/notes/writes';
import { MAX_SUGGESTIONS, type SuggestionSources } from '@/lib/pages/note-mentions';
import { membersRead, type NoteSources } from '@/lib/pages/note-sources';

/** How long the typing rests before the page search is sent (as in the page drawer). */
const SEARCH_DELAY_MS = 250;

const NONE: SuggestionSources = { teammates: [], pages: [], issues: [], keywords: [] };

/**
 * What the note box of a keyword or a prompt can mention: the teammates of the workspace and the live pages of the
 * latest crawl that match `query`. Nothing is asked while `enabled` is false, the page search waits for the typing to
 * rest, and a source that fails leaves the other.
 */
export function useTeamAndPageSources(scope: NoteScope, query: string, enabled: boolean): NoteSources {
  const typed = useDebouncedValue(query.trim(), SEARCH_DELAY_MS);
  const members = useQuery({ ...membersRead(scope.workspaceId), enabled });
  const pages = useQuery({
    ...pagesQuery(
      scope,
      { ...DEFAULT_PAGE_QUERY, view: 'live', q: typed === '' ? null : typed, limit: MAX_SUGGESTIONS },
      null,
    ),
    enabled,
    placeholderData: keepPreviousData,
  });
  const sources = useMemo<SuggestionSources>(
    () => ({
      ...NONE,
      teammates: (members.data?.data ?? []).map(({ user }) => ({ id: user.user_id, name: user.name })),
      pages: (isPageRowPage(pages.data) ? pages.data.data : []).slice(0, MAX_SUGGESTIONS).map((row) => ({
        id: row.url_id,
        path: row.path,
        title: row.title,
      })),
    }),
    [members.data, pages.data],
  );
  if (!enabled) return { sources: NONE, loading: false, failed: false, retry: () => undefined };
  const reads = [members, pages];
  return {
    sources,
    loading: reads.some((read) => read.isPending),
    failed: reads.some((read) => read.isError),
    retry: () => {
      for (const read of reads) if (read.isError) void read.refetch();
    },
  };
}
