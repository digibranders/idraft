'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { askedEngines, overviewBrandLeadersQuery, type BrandLeadersOptions } from '../../../data/overview-queries';
import { useRead, type Gate, type Read } from '../../../data/read-state';
import { useOverview } from '../../../overview-context';
import { inCatalogOrder } from '../../engines/engine-role';
import type { BrandLeadersResponse, EngineCode } from '@/lib/api/types';

export interface BrandLeadersRead {
  /** The brands of the scope, ranked, and the totals the shares are of. */
  current: Read<BrandLeadersResponse>;
  /** The platforms the read covers (Google AI Overview included when it is on), in catalog order. */
  platforms: readonly EngineCode[];
}

/**
 * The brands the answers of the page scope name or recommend most. The platforms are those that have answers
 * (`answeredEngines`: Google AI Overview too, which no prompt asks), inside the page's platform choice. `subscribed`
 * is the card's `live`: in customize mode nothing is asked.
 */
export function useBrandLeaders({
  measure,
  limit,
  subscribed,
}: BrandLeadersOptions & { subscribed: boolean }): BrandLeadersRead {
  const { workspaceId, project, scope, answeredEngines } = useOverview();
  const read = useMemo(() => ({ scope, enabledEngines: answeredEngines }), [scope, answeredEngines]);
  const platforms = useMemo(() => inCatalogOrder(askedEngines(read)), [read]);
  const ref = useMemo(() => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const gate: Gate = platforms.length === 0 ? 'idle' : subscribed ? 'run' : 'paused';
  const query = useQuery({
    ...overviewBrandLeadersQuery(ref, read, { measure, limit }),
    enabled: gate === 'run',
    placeholderData: keepPreviousData,
  });
  const current = useRead(query, gate);
  return useMemo(() => ({ current, platforms }), [current, platforms]);
}
