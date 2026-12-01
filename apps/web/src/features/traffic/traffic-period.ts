'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback } from 'react';

import { DEFAULT_DAYS, DEFAULT_GROUP, GROUPS, PERIOD_DAYS, type PeriodDays, type TrafficGroupBy } from './types';
import { formatIsoDate } from '@/lib/format';

/** The periods the page offers; anything else in the address is the default. */
export function parseDays(value: string | null): PeriodDays {
  const found = PERIOD_DAYS.find((days) => String(days) === value);
  return found ?? DEFAULT_DAYS;
}

export function parseGroup(value: string | null): TrafficGroupBy {
  return GROUPS.find((group) => group === value) ?? DEFAULT_GROUP;
}

/** The `days` days that end today in the project's time zone, as the route's `from` and `to`. */
export function periodRange(days: PeriodDays, timeZone: string, now: Date): { from: string; to: string } {
  const to = formatIsoDate(now, timeZone);
  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - (days - 1));
  return { from: end.toISOString().slice(0, 10), to };
}

const KEYS = { days: parseAsString, by: parseAsString };

export interface TrafficState {
  days: PeriodDays;
  setDays: (days: PeriodDays) => void;
  group: TrafficGroupBy;
  setGroup: (group: TrafficGroupBy) => void;
}

/** The period and the grouping of the table, kept in the address (20 section 3.6); the defaults write nothing. */
export function useTrafficState(): TrafficState {
  const [query, setQuery] = useQueryStates(KEYS);
  const setDays = useCallback(
    (days: PeriodDays) => void setQuery({ days: days === DEFAULT_DAYS ? null : String(days) }),
    [setQuery],
  );
  const setGroup = useCallback(
    (group: TrafficGroupBy) => void setQuery({ by: group === DEFAULT_GROUP ? null : group }),
    [setQuery],
  );
  return { days: parseDays(query.days), setDays, group: parseGroup(query.by), setGroup };
}
