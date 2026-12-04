'use client';

import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useRead, type FanoutRead } from './reads';
import { useDateRangeParams } from '@/components/app/date-range/use-date-range-params';
import type { DateRangeParamsState } from '@/components/app/date-range/use-date-range-params';
import type { QueryKey } from '@/lib/api/keys';
import type { ProjectEngine } from '@/lib/api/types';
import type { SourceScope } from '@/lib/citations/types';
import { useZoneDay } from '@/lib/dom/use-zone-day';
import {
  engineSplit,
  fanoutOverviewQuery,
  projectEnginesQuery,
  type FanoutFilters,
  type FanoutOverview,
} from '@/lib/fanout';

/** The longest window the fan-out reads accept, in project days. */
export const MAX_DAYS = 92;
const STALE_MS = 5 * 60_000;
const IDLE_KEY: QueryKey = ['ai', 'fanout-overview', 'idle'];

export interface FanoutScope {
  /** The date range of the address. */
  picked: DateRangeParamsState;
  today: string;
  /** The read of the project's platforms; its rows are not needed beyond `platform` and `without`. */
  engines: Pick<FanoutRead<unknown>, 'status' | 'errorId' | 'retry' | 'retrying'>;
  /** The platform every read names, with the window; `undefined` while the platforms load or none shows its searches. */
  filters: FanoutFilters | undefined;
  /** The enabled platform that shows its searches. */
  platform: ProjectEngine | undefined;
  /** The enabled platforms that do not show their searches. */
  without: ProjectEngine[];
  overview: FanoutRead<FanoutOverview>;
}

/**
 * The scope of the page: the window of the address, the project's platforms split by whether they show their searches,
 * and the overview read of that window. With no platform that shows its searches nothing is read (`filters` is
 * `undefined`): a read that names another would be refused, and a screen must say so instead.
 */
export function useFanoutScope(source: SourceScope, timeZone: string): FanoutScope {
  const today = useZoneDay(timeZone);
  const picked = useDateRangeParams({ today, maxDays: MAX_DAYS });
  const engines = useRead(useQuery(projectEnginesQuery(source)));
  const list = engines.data?.data;
  const { exposing, without } = useMemo(() => engineSplit(list ?? [], []), [list]);
  const platform = exposing[0];
  const { from, to } = picked.range;
  const filters = useMemo(
    (): FanoutFilters | undefined => (platform === undefined ? undefined : { from, to, engine: platform.engine }),
    [platform, from, to],
  );
  const asked = filters === undefined ? null : fanoutOverviewQuery(source, filters);
  const overview = useRead<FanoutOverview>(
    useQuery<FanoutOverview, Error, FanoutOverview, QueryKey>({
      queryKey: asked?.queryKey ?? IDLE_KEY,
      queryFn: asked?.queryFn ?? skipToken,
      enabled: asked !== null,
      placeholderData: keepPreviousData,
      staleTime: STALE_MS,
      refetchOnWindowFocus: false,
    }),
  );
  return { picked, today, engines, filters, platform, without, overview };
}
