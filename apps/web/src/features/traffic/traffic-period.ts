'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback } from 'react';

import { DEFAULT_GROUP, GROUPS, type TrafficGroupBy } from './types';

export function parseGroup(value: string | null): TrafficGroupBy {
  return GROUPS.find((group) => group === value) ?? DEFAULT_GROUP;
}

const KEYS = { by: parseAsString };

export interface TrafficState {
  group: TrafficGroupBy;
  setGroup: (group: TrafficGroupBy) => void;
}

/**
 * The grouping of the table, kept in the address (20 section 3.6); the default writes nothing. The period is the
 * shared date range (`useDateRangeParams`: `win`, or `from` and `to`), which reads an old `days` link too.
 */
export function useTrafficState(): TrafficState {
  const [query, setQuery] = useQueryStates(KEYS);
  const setGroup = useCallback(
    (group: TrafficGroupBy) => void setQuery({ by: group === DEFAULT_GROUP ? null : group }),
    [setQuery],
  );
  return { group: parseGroup(query.by), setGroup };
}
