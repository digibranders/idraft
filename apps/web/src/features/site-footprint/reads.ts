'use client';

import { type UseQueryResult } from '@tanstack/react-query';

import { isApiProblem } from '@/lib/api/problem';
import { useErrorId, type ErrorIdWords } from '@/lib/api/use-error-id';

/**
 * A read as a screen wants it: it loads and fails on its own, keeps its last answer while a new scope is read
 * (`keepPreviousData`; no dimming, the 2 px refetch bar) and says so in `refetching`.
 */
export interface FootprintRead<T> {
  status: 'loading' | 'error' | 'ready';
  data: T | undefined;
  refetching: boolean;
  /** The API answered 404: a drawer's page or prompt has nothing in this scope, which is an answer. */
  notFound: boolean;
  errorId: ErrorIdWords | null;
  retry: () => void;
  retrying: boolean;
}

export function useFootprintRead<T>(query: UseQueryResult<T>): FootprintRead<T> {
  const errorId = useErrorId(query.error);
  return {
    status: query.isError && query.data === undefined ? 'error' : query.isPending ? 'loading' : 'ready',
    data: query.data,
    refetching: query.isFetching && query.data !== undefined,
    notFound: isApiProblem(query.error) && query.error.status === 404,
    errorId,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
  };
}
