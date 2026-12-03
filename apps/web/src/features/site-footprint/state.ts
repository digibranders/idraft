'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import { PLATFORM_CHOICES, type PagesScope, type PlatformChoice } from '@/lib/site-footprint/types';

/**
 * What the Site footprint page keeps in its address (WP-79 D-3): the brand, the platform, the Pages owner toggle, the
 * search and the sort. The drawer's `inspect` and `itab` belong to `useInspector`; the writes here only clear them when
 * the brand changes. Defaults are never written. `parseFootprint` and `writeFootprint` are pure, and a value that does
 * not read falls back to its default: nothing throws.
 */

export const MAX_SEARCH = 200;
export const FOOTPRINT_KEYS = ['brand', 'platform', 'owner', 'q', 'sort', 'inspect', 'itab'] as const;
type FootprintKey = (typeof FOOTPRINT_KEYS)[number];

export interface FootprintState {
  /** A brand's domain; `null` is the project's own site. */
  brand: string | null;
  platform: PlatformChoice;
  owner: PagesScope;
  search: string;
  /** `-` before the key for descending; `null` is the default of the tab. */
  sort: string | null;
}

export type FootprintSearch = Readonly<Partial<Record<FootprintKey, string | null>>>;
export type FootprintWrite = Partial<Record<FootprintKey, string | null>>;

export interface ParseOptions {
  /** The brands the project lists; `null` while they are unknown, when a brand is kept as given. */
  brands: readonly string[] | null;
  /** The sort keys the tab has, without the `-`. */
  sorts: readonly string[];
}

/** A brand as the address holds it: lower case, no spaces. */
const brandOf = (raw: string | null | undefined, brands: readonly string[] | null): string | null => {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '') return null;
  return brands === null || brands.includes(value) ? value : null;
};

const sortOf = (raw: string | null | undefined, sorts: readonly string[]): string | null =>
  raw !== null && raw !== undefined && sorts.includes(raw.replace(/^-/, '')) ? raw : null;

export function parseFootprint(search: FootprintSearch, options: ParseOptions): FootprintState {
  return {
    brand: brandOf(search.brand, options.brands),
    platform: PLATFORM_CHOICES.find((choice) => choice === search.platform) ?? 'all',
    owner: search.owner === 'cited-with' ? 'cited-with' : 'own',
    search: (search.q ?? '').trim().slice(0, MAX_SEARCH),
    sort: sortOf(search.sort, options.sorts),
  };
}

/**
 * The address of `next` after `previous`. Each default is `null`, which removes its key. A changed brand starts the page
 * over: the drawer, the search and the sort go (D-3: a drawer closes when the brand changes).
 */
export function writeFootprint(next: FootprintState, previous: FootprintState = next): FootprintWrite {
  const search = next.search.trim().slice(0, MAX_SEARCH);
  const brandChanged = next.brand !== previous.brand;
  return {
    brand: next.brand,
    platform: next.platform === 'all' ? null : next.platform,
    owner: next.owner === 'own' ? null : next.owner,
    q: brandChanged || search === '' ? null : search,
    sort: brandChanged ? null : next.sort,
    ...(brandChanged ? { inspect: null, itab: null } : {}),
  };
}

const PARSERS = Object.fromEntries(FOOTPRINT_KEYS.map((key) => [key, parseAsString])) as Record<
  FootprintKey,
  typeof parseAsString
>;

export interface FootprintStateResult {
  state: FootprintState;
  /** Writes a change with history replace; a changed brand also clears the drawer, the search and the sort. */
  set: (patch: Partial<FootprintState>) => void;
}

export function useFootprintState(options: ParseOptions): FootprintStateResult {
  const [search, setSearch] = useQueryStates(PARSERS, { history: 'replace' });
  const { brands, sorts } = options;
  const state = useMemo(() => parseFootprint(search, { brands, sorts }), [search, brands, sorts]);
  const set = useCallback(
    (patch: Partial<FootprintState>): void => {
      void setSearch(writeFootprint({ ...state, ...patch }, state), { history: 'replace' });
    },
    [state, setSearch],
  );
  return { state, set };
}
