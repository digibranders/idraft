'use client';

import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useErrorId } from '@/lib/api/use-error-id';
import { promptsQuery, readPrompts, type FootprintProject, type PromptsParams } from '@/lib/site-footprint/queries';
import type { PromptRow } from '@/lib/site-footprint/types';

/** The rows of the Prompts list: offset pages from the API, the next one when the table's scroll reaches its end. */
export function usePrompts(project: FootprintProject, params: PromptsParams) {
  const query = useInfiniteQuery({
    queryKey: [...promptsQuery(project, params).queryKey, 'infinite'],
    queryFn: ({ pageParam, signal }) => readPrompts(project, params, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.page.offset + last.data.length < last.page.total ? last.page.offset + last.data.length : undefined,
    placeholderData: keepPreviousData,
  });
  const errorId = useErrorId(query.error);
  const rows = useMemo((): PromptRow[] => query.data?.pages.flatMap((page) => page.data) ?? [], [query.data]);
  return {
    status:
      query.isError && query.data === undefined
        ? ('error' as const)
        : query.isPending
          ? ('loading' as const)
          : ('ready' as const),
    rows,
    total: query.data?.pages.at(-1)?.page.total ?? null,
    refetching: query.isFetching && !query.isFetchingNextPage && query.data !== undefined,
    loadingMore: query.isFetchingNextPage,
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    errorId,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
  };
}
