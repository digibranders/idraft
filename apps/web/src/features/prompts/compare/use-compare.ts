'use client';

import { parseAsString, useQueryState } from 'nuqs';
import { useCallback } from 'react';

import { CMP_YEAR as COMPARE_YEAR, compareKindOf, parseCompare, type CompareKind } from '@/lib/compare/compare-model';

const COMPARE_OFF = 'off';

/** What the comparison is with, as the words say it: the select's choices, the tips and the empty states. */
export type CompareMode = 'previous' | 'year';

export interface CompareState {
  /** The comparison is on: it is, unless the address says `cmp=off` (the default of every page with a period). */
  compare: boolean;
  /** What it is with; `previous` while it is off, which nothing reads. */
  mode: CompareMode;
  /** The `compare` the API takes for `mode`. */
  kind: CompareKind;
  /** Writes `cmp=off` for off and removes the key for on, with history replace: a default writes nothing. */
  setCompare: (next: boolean) => void;
  /** Writes `cmp=year`, or removes the key for the period before; either turns the comparison on. */
  setMode: (next: CompareMode) => void;
}

/**
 * The comparison period of the page, kept in the address as `cmp` (13 section 5). It is on until the person turns it
 * off, like the AI visibility Overview and the other pages with a period (owner decision 2026-12-05); it is scope like
 * the location, so Clear filters leaves it. A link without `cmp`, and an older one with `cmp=previous`, compare with the
 * period before; `cmp=year` is the same dates a year earlier; `cmp=off` is off.
 */
export function useCompare(): CompareState {
  const [value, setValue] = useQueryState('cmp', parseAsString.withOptions({ history: 'replace' }));
  const setCompare = useCallback((next: boolean): void => void setValue(next ? null : COMPARE_OFF), [setValue]);
  const setMode = useCallback(
    (next: CompareMode): void => void setValue(next === 'year' ? COMPARE_YEAR : null),
    [setValue],
  );
  return {
    compare: parseCompare(value),
    mode: value === COMPARE_YEAR ? 'year' : 'previous',
    kind: compareKindOf(value),
    setCompare,
    setMode,
  };
}
