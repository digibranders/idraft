'use client';

import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { CannState } from './cann-model';
import { isApiProblem } from '@/lib/api/problem';
import { apiQuery } from '@/lib/api/query';
import type { CannConflictList, CannKeywordDetail, CannKeywordSearchConsole } from '@/lib/api/types';
import { useErrorId, type ErrorIdWords } from '@/lib/api/use-error-id';

const BASE = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/cannibalization';
const KEYWORD = `${BASE}/keywords/{tracked_keyword_id}` as const;
/** The most rows the API answers (it caps `limit` at this). Tables sort and filter the rows in memory; `meta.total` says when more exist. */
export const ROWS_MAX = 500;

export interface CannScope {
  workspaceId: string;
  projectId: string;
}

/** The scope of the page's read: the device, the group and the period. */
type ScopeFilters = Pick<CannState, 'device' | 'group' | 'days'>;

const common = (scope: CannScope, filters: ScopeFilters) => ({
  path: { workspace_id: scope.workspaceId, project_id: scope.projectId },
  device: filters.device,
  days: String(filters.days) as '14' | '30' | '90',
  ...(filters.group === 'all' ? {} : { group_id: filters.group }),
});

export interface CannRead<T> {
  status: 'loading' | 'error' | 'ready';
  data: T | undefined;
  /** A new scope is being read while the last answer stays on screen. */
  refetching: boolean;
  errorId: ErrorIdWords | null;
  retry: () => void;
  retrying: boolean;
  /** The API answered 404 or 403: the project or the feature is not open to this member. */
  forbidden: boolean;
}

function useRead<T>(query: UseQueryResult<T>): CannRead<T> {
  const errorId = useErrorId(query.error);
  return {
    status: query.isError && query.data === undefined ? 'error' : query.isPending ? 'loading' : 'ready',
    data: query.data,
    refetching: query.isFetching && query.data !== undefined,
    errorId,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
    forbidden: isApiProblem(query.error) && (query.error.status === 403 || query.error.status === 404),
  };
}

/** Every tracked keyword with its verdict, strip and pages: the table and the figures above it read it. */
export function useConflicts(scope: CannScope, filters: ScopeFilters): CannRead<CannConflictList> {
  const { path, ...query } = common(scope, filters);
  return useRead(
    useQuery({
      ...apiQuery(BASE, { params: { path, query: { ...query, verdict: 'all', limit: ROWS_MAX } } }),
      select: (answer): CannConflictList => answer.data,
      placeholderData: keepPreviousData,
    }),
  );
}

/** One keyword's checks, pages and switches over the period (the keyword inspector). The scope is the page's own. */
export function useKeywordDetail(
  scope: CannScope,
  trackedKeywordId: string,
  filters: Pick<CannState, 'device' | 'days'>,
): CannRead<CannKeywordDetail> {
  return useRead(
    useQuery({
      ...apiQuery(KEYWORD, {
        params: {
          path: {
            workspace_id: scope.workspaceId,
            project_id: scope.projectId,
            tracked_keyword_id: trackedKeywordId,
          },
          query: { device: filters.device, days: String(filters.days) as '14' | '30' | '90' },
        },
      }),
      select: (answer): CannKeywordDetail => answer.data,
      // J and K step to the next keyword with the last one on screen, not a skeleton; the drawer checks whose it is
      placeholderData: keepPreviousData,
    }),
  );
}

/**
 * The keyword's Search Console numbers on each of its pages. The API asks Google on the first read of a period, so
 * this is its own read: the drawer shows without waiting for it, and a busy answer (429) is not retried by itself.
 */
export function useKeywordSearchConsole(
  scope: CannScope,
  trackedKeywordId: string,
  filters: Pick<CannState, 'device' | 'days'>,
): CannRead<CannKeywordSearchConsole> {
  return useRead(
    useQuery({
      ...apiQuery(`${KEYWORD}/search-console`, {
        params: {
          path: {
            workspace_id: scope.workspaceId,
            project_id: scope.projectId,
            tracked_keyword_id: trackedKeywordId,
          },
          query: { device: filters.device, days: String(filters.days) as '14' | '30' | '90' },
        },
      }),
      select: (answer): CannKeywordSearchConsole => answer.data,
      retry: false,
    }),
  );
}
