'use client';

import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useRead } from '../reads';
import { compareRange } from '@/components/app/date-range/range-model';
import { useErrorId, type ErrorIdWords } from '@/lib/api/use-error-id';
import type { SourceScope } from '@/lib/citations/types';
import {
  PREVIOUS_LIMIT,
  fanoutQuery,
  newVerdict,
  type FanoutFilters,
  type FanoutMeta,
  type FanoutOwnState,
  type FanoutQueryRow,
  type NewVerdict,
} from '@/lib/fanout';

/** Rows a page of the table holds; "Show more" reads the next page. */
export const PAGE_SIZE = 50;
const STALE_MS = 5 * 60_000;

export interface QueriesParams {
  sort: string;
  search: string;
  own: FanoutOwnState | null;
}

export interface QueriesRead {
  status: 'loading' | 'error' | 'ready';
  rows: FanoutQueryRow[];
  /** The fan-out queries the route counted; `null` until the first page is in. */
  total: number | null;
  meta: FanoutMeta | null;
  verdict: NewVerdict;
  refetching: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  showMore: () => void;
  errorId: ErrorIdWords | null;
  retry: () => void;
  retrying: boolean;
}

/**
 * The fan-out queries table's rows: pages of `PAGE_SIZE` read at their offsets (every page is its own cached read, the
 * route takes `limit` up to 200 only), each with `retrieval` and `weeks`, and the period before the window read once to
 * tell the new ones. A new sort, search, filter or window starts again at the first page.
 */
export function useQueryRows(source: SourceScope, filters: FanoutFilters, params: QueriesParams): QueriesRead {
  const scopeKey = `${filters.from}|${filters.to}|${params.sort}|${params.search}|${params.own ?? ''}`;
  const [grown, setGrown] = useState({ key: scopeKey, pages: 1 });
  const pages = grown.key === scopeKey ? grown.pages : 1;
  const results = useQueries({
    queries: Array.from({ length: pages }, (_, index) => {
      const options = fanoutQuery(source, filters, {
        minSupport: 1,
        limit: PAGE_SIZE,
        offset: index * PAGE_SIZE,
        sort: params.sort,
        search: params.search,
        retrieval: true,
        weeks: true,
        ...(params.own === null ? {} : { own: params.own }),
      });
      return {
        queryKey: options.queryKey,
        queryFn: options.queryFn,
        placeholderData: keepPreviousData,
        staleTime: STALE_MS,
        refetchOnWindowFocus: false,
      };
    }),
  });
  const previousOptions = fanoutQuery(
    source,
    { ...filters, ...compareRange(filters.from, filters.to) },
    { minSupport: 1, limit: PREVIOUS_LIMIT, retrieval: true },
  );
  const previousQuery = useQuery({
    queryKey: previousOptions.queryKey,
    queryFn: previousOptions.queryFn,
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    refetchOnWindowFocus: false,
  });
  const previous = useRead(previousQuery);

  const first = results[0];
  const errorId = useErrorId(first?.error ?? null);
  const loaded = results.flatMap((result) => (result.data === undefined ? [] : [result.data]));
  const rows = loaded.flatMap((page) => page.data);
  const last = loaded.at(-1);
  const total = loaded[0]?.page.total ?? null;
  const verdict = newVerdict(rows, { status: previous.status, data: previous.data, refreshing: previous.refetching });
  return {
    status:
      first === undefined || (first.isError && first.data === undefined)
        ? 'error'
        : first.isPending
          ? 'loading'
          : 'ready',
    rows,
    total,
    meta: loaded[0]?.meta ?? null,
    verdict,
    refetching:
      results.some((result) => result.isFetching) && loaded.length > 0 && !(results.at(-1)?.isPending ?? false),
    loadingMore: results.slice(1).some((result) => result.isPending),
    hasMore: last !== undefined && total !== null && last.page.offset + last.data.length < total,
    showMore: () => setGrown({ key: scopeKey, pages: pages + 1 }),
    errorId,
    retry: () => void first?.refetch(),
    retrying: first?.isFetching ?? false,
  };
}
