'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { TrafficGroupBy, TrafficResponse } from './types';
import { apiQuery } from '@/lib/api/query';

const TRAFFIC = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/fp/traffic' as const;

export interface TrafficAsk {
  workspaceId: string;
  projectId: string;
  from: string;
  to: string;
  groupBy: TrafficGroupBy;
  limit: number;
}

/**
 * `GET {P}/fp/traffic` for one period and one grouping. `enabled` is false until the project has a live GA4 property:
 * the read then asks nothing. A change of period or grouping keeps nothing of the last answer: its rows, series and totals belong to another
 * period or grouping, and drawn under the new heading they would read as the new answer. The page shows its loading
 * state until the new answer arrives (a period or grouping read before comes back from the cache at once).
 */
export function useTraffic(ask: TrafficAsk, enabled: boolean): UseQueryResult<TrafficResponse> {
  return useQuery({
    ...apiQuery(TRAFFIC, {
      params: {
        path: { workspace_id: ask.workspaceId, project_id: ask.projectId },
        query: { from: ask.from, to: ask.to, group_by: ask.groupBy, limit: ask.limit },
      },
    }),
    enabled,
  });
}
