import { addDays, addMonths, monthStart, type BusinessDate } from '@/components/app/date-range/business-date';
import {
  compareRange,
  DEFAULT_PRESET,
  resolveRange,
  type DateRangeValue,
  type ResolvedRange,
} from '@/components/app/date-range/range-model';

import type { CompareParam, PeriodParams } from './types';

/** A period of days, both ends included. Not `Window`: that name is the browser's own type. */
export interface PeriodWindow {
  from: BusinessDate;
  to: BusinessDate;
}

/** Search Console counts its days in Pacific Time; this is the zone the picker names for them. */
export const SEARCH_CONSOLE_ZONE = 'America/Los_Angeles';

const DEFAULT_VALUE: DateRangeValue = { kind: 'preset', preset: DEFAULT_PRESET };

/** What the picker shows: the address's period, or Last 30 days when the address has none. */
export function periodValue(fromAddress: DateRangeValue | null): DateRangeValue {
  return fromAddress ?? DEFAULT_VALUE;
}

/**
 * The days of the period: Last 30 and Last 90 days end on the last final Search Console day, This month and Last
 * month follow the project's calendar and are cut at that day. `days` is 0 for a month with no final day yet.
 */
export function periodRange(
  fromAddress: DateRangeValue | null,
  finalThrough: string,
  calendarDay: string,
): ResolvedRange {
  return resolveRange(periodValue(fromAddress), finalThrough, calendarDay);
}

/** The query of a read: the dates are always sent, so the page shows exactly the days the read covers. */
export function periodParams(
  fromAddress: DateRangeValue | null,
  compare: CompareParam,
  finalThrough: string,
  calendarDay: string,
): PeriodParams {
  const range = periodRange(fromAddress, finalThrough, calendarDay);
  return { from: range.from, to: range.to, compare };
}

/** The days compared with, as the API computes them (the response's `compare_window` is the truth; this labels the control). */
export function compareWindow(from: string, to: string, compare: CompareParam): PeriodWindow | null {
  if (compare === 'none') return null;
  if (compare === 'previous_year') return { from: addMonths(from, -12), to: addMonths(to, -12) };
  return compareRange(from, to);
}

/** The first day of this month that Search Console will have data for, for "Search Console data for this month starts {date}". */
export function monthDataStarts(finalThrough: string, calendarDay: string): BusinessDate {
  const first = monthStart(calendarDay);
  const next = addDays(finalThrough, 1);
  return next > first ? next : first;
}
