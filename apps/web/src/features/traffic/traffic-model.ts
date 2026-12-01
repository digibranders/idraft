import type { TrafficCounts, TrafficValue } from './types';
import type { MetricDeltaInput } from '@/lib/format';

/** Engaged visits over visits (0 to 1); unknown, never 0, when there were no visits. */
export function engagementRate(counts: Pick<TrafficCounts, 'sessions' | 'engaged_sessions'>): number | null {
  return counts.sessions === 0 ? null : counts.engaged_sessions / counts.sessions;
}

/**
 * The relative change of a count against the previous period, for `Delta`. Unknown (no delta is drawn) without a
 * previous period or with nothing to divide by: a missing comparison is never a zero. Google Analytics's numbers have
 * no detectability test, so `isDetectable` is null and the change reads neutral.
 */
export function changeOf(current: number, previous: number | null): MetricDeltaInput | null {
  if (previous === null || previous === 0) return null;
  return { value: (current - previous) / previous, unit: 'relative', polarity: 'higher_is_better', isDetectable: null };
}

/** The change of the engagement rate in points (a ratio difference: 0.03 is "+3.0 pts"). */
export function rateChangeOf(value: TrafficValue): MetricDeltaInput | null {
  if (value.previous === null) return null;
  const now = engagementRate(value);
  const before = engagementRate(value.previous);
  if (now === null || before === null) return null;
  return { value: now - before, unit: 'points', polarity: 'higher_is_better', isDetectable: null };
}

/** A decimal string of the API (key events, revenue) as a number for display; unknown for anything else. */
export function decimalOf(text: string): number | null {
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The path (and query) of a page address, for a table cell; the address as it is when it cannot be read. */
export function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}
