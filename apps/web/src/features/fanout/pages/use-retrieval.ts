'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { useRead, type FanoutRead } from '../reads';
import type { TabContext } from '../tab-context';
import { PAGE_MAX, retrievalQuery, type RetrievalPage } from '@/lib/fanout';

const STALE_MS = 5 * 60_000;

/** The domains or pages the answers retrieved, for the level, search, sort and domain filter the address holds. */
export function useRetrieval({ source, filters, state }: TabContext): FanoutRead<RetrievalPage> {
  const { level, role, search, sort } = state;
  const query = useQuery({
    ...retrievalQuery(source, filters, {
      level,
      limit: PAGE_MAX,
      ...(role === 'never-cited' ? { neverCited: true } : role === null ? {} : { role }),
      ...(sort === null ? {} : { sort }),
      ...(search === '' ? {} : { search }),
    }),
    placeholderData: keepPreviousData,
    staleTime: STALE_MS,
    refetchOnWindowFocus: false,
  });
  return useRead(query);
}
