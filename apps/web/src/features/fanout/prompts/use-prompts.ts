'use client';

import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useErrorId, type ErrorIdWords } from '@/lib/api/use-error-id';
import type { SourceScope } from '@/lib/citations/types';
import { fanoutPromptsQuery, type FanoutFilters, type FanoutPromptRow } from '@/lib/fanout';

export const PROMPTS_PAGE = 50;

export interface PromptsRead {
  status: 'loading' | 'error' | 'ready';
  rows: readonly FanoutPromptRow[];
  /** What the read counted; `null` until the first page arrives. */
  total: number | null;
  refetching: boolean;
  hasMore: boolean;
  loadMore: () => void;
  errorId: ErrorIdWords | null;
  retry: () => void;
  retrying: boolean;
}

/** The prompts of the window, page after page as the table's scroll reaches its end. */
export function usePrompts(
  source: SourceScope,
  filters: FanoutFilters,
  { sort, search }: { sort: string; search: string },
): PromptsRead {
  const client = useQueryClient();
  const page = (offset: number) => fanoutPromptsQuery(source, filters, { sort, search, limit: PROMPTS_PAGE, offset });
  const query = useInfiniteQuery({
    queryKey: [...page(0).queryKey, 'infinite'],
    queryFn: ({ pageParam }) => client.fetchQuery(page(pageParam)),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.page.offset + last.data.length < last.page.total ? last.page.offset + last.data.length : undefined,
    placeholderData: keepPreviousData,
  });
  const errorId = useErrorId(query.error);
  const rows = useMemo(() => query.data?.pages.flatMap((entry) => entry.data) ?? [], [query.data]);
  return {
    status: query.isError && query.data === undefined ? 'error' : query.isPending ? 'loading' : 'ready',
    rows,
    total: query.data?.pages.at(-1)?.page.total ?? null,
    refetching: query.isFetching && query.data !== undefined,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    errorId,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
  };
}
