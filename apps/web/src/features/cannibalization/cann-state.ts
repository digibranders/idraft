'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import { parseCann, writeCann, type CannState } from './cann-model';

/** The keys the page keeps in its address: the scope, the filter and the search. */
const KEYS = ['device', 'group', 'days', 'show', 'q'] as const;
const PARSERS = Object.fromEntries(KEYS.map((key) => [key, parseAsString])) as Record<
  (typeof KEYS)[number],
  typeof parseAsString
>;

export interface CannStateResult {
  state: CannState;
  /** Writes a change with history replace; defaults are never written. */
  set: (patch: Partial<CannState>) => void;
}

export function useCannState(): CannStateResult {
  const [search, setSearch] = useQueryStates(PARSERS, { history: 'replace' });
  const state = useMemo(() => parseCann(search), [search]);
  const set = useCallback(
    (patch: Partial<CannState>): void => {
      // Built from the latest address, so two patches close together do not overwrite each other
      void setSearch((latest) => writeCann({ ...parseCann(latest), ...patch }), { history: 'replace' });
    },
    [setSearch],
  );
  return { state, set };
}
