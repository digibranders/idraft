'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import type { DomainRole, FanoutOwnState } from '@/lib/fanout';

/**
 * What the Fan-out queries page keeps in its address, besides the date range (`useDateRangeParams` owns `win`, `from`
 * and `to`): the search, the sort, the "your site" filter of the Fan-out queries tab, and the level and the domain
 * filter of the Pages tab. The drawer's `inspect` and `itab` belong to `useInspector`. Defaults are never written.
 * `parseFanout` and `writeFanout` are pure, and a value that does not read falls back to its default: nothing throws.
 */

export const MAX_SEARCH = 200;
export const FANOUT_KEYS = ['q', 'sort', 'own', 'level', 'role', 'inspect', 'itab'] as const;
type FanoutKey = (typeof FANOUT_KEYS)[number];

export const OWN_STATES = ['none', 'retrieved', 'cited'] as const satisfies readonly FanoutOwnState[];
export const LEVELS = ['domain', 'page'] as const;
export type Level = (typeof LEVELS)[number];
/** The Pages tab's one domain filter: a domain type, or what was retrieved and never cited. */
export const ROLE_FILTERS = ['own', 'competitor', 'third_party', 'never-cited'] as const satisfies readonly (
  DomainRole | 'never-cited'
)[];
export type RoleFilter = (typeof ROLE_FILTERS)[number];
/** The message key of each domain type: the catalog's keys are camelCase, the API's values are not. */
export const ROLE_KEYS = {
  own: 'own',
  competitor: 'competitor',
  third_party: 'thirdParty',
  'never-cited': 'neverCited',
} as const satisfies Record<RoleFilter, string>;

export interface FanoutState {
  search: string;
  /** `-` before the key for descending; `null` is the default of the tab. */
  sort: string | null;
  /** Fan-out queries tab: `null` lists every fan-out query. */
  own: FanoutOwnState | null;
  /** Pages tab: domains (the default) or pages. */
  level: Level;
  /** Pages tab: `null` lists every domain type. */
  role: RoleFilter | null;
}

export type FanoutSearch = Readonly<Partial<Record<FanoutKey, string | null>>>;
export type FanoutWrite = Partial<Record<FanoutKey, string | null>>;

const pick = <T extends string>(values: readonly T[], raw: string | null | undefined): T | null =>
  values.find((value) => value === raw) ?? null;

const sortOf = (raw: string | null | undefined, sorts: readonly string[]): string | null =>
  raw !== null && raw !== undefined && sorts.includes(raw.replace(/^-/, '')) ? raw : null;

/** `sorts`: the sort keys of the tab in view, without the `-`. */
export function parseFanout(search: FanoutSearch, sorts: readonly string[]): FanoutState {
  return {
    search: (search.q ?? '').trim().slice(0, MAX_SEARCH),
    sort: sortOf(search.sort, sorts),
    own: pick(OWN_STATES, search.own),
    level: pick(LEVELS, search.level) ?? 'domain',
    role: pick(ROLE_FILTERS, search.role),
  };
}

/** The address of `next`. Each default is `null`, which removes its key. */
export function writeFanout(next: FanoutState): FanoutWrite {
  const search = next.search.trim().slice(0, MAX_SEARCH);
  return {
    q: search === '' ? null : search,
    sort: next.sort,
    own: next.own,
    level: next.level === 'domain' ? null : next.level,
    role: next.role,
  };
}

const PARSERS = Object.fromEntries(FANOUT_KEYS.map((key) => [key, parseAsString])) as Record<
  FanoutKey,
  typeof parseAsString
>;

export interface FanoutStateResult {
  state: FanoutState;
  /** Writes a change with history replace. The drawer keys are left alone. */
  set: (patch: Partial<FanoutState>) => void;
}

export function useFanoutState(sorts: readonly string[]): FanoutStateResult {
  const [search, setSearch] = useQueryStates(PARSERS, { history: 'replace' });
  const state = useMemo(() => parseFanout(search, sorts), [search, sorts]);
  const set = useCallback(
    (patch: Partial<FanoutState>): void => {
      // `inspect` and `itab` are not part of the write: they stay as the inspector has them
      void setSearch(writeFanout({ ...state, ...patch }), { history: 'replace' });
    },
    [state, setSearch],
  );
  return { state, set };
}
