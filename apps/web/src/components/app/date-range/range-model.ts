import {
  addDays,
  addMonths,
  daysInclusive,
  FIRST_BUSINESS_DATE,
  isBeforeFirstDay,
  isBusinessDate,
  monthStart,
  type BusinessDate,
} from './business-date';

/**
 * The longest range the picker lets a person choose: 91 project days, both ends included.
 *
 * The routes that carry the range accept different lengths. The prompts summary, the sources and the
 * collection and annotation routes count project days and accept 92 (`SUMMARY_MAX_DAYS` in
 * `backend/src/idraft/api/ai/summary.py`, used by `summary_dates` there and in `ai/sources.py`). The answers
 * route (`OBSERVATIONS_MAX_DAYS` in `ai/observations.py`) measures elapsed time between the start of the first
 * day and the end of the last one and refuses more than 92 days of it: 92 project days that cross any fall-back
 * clock change last 92 days and 1 hour, and `422 window_too_large` follows. 91 days is the longest range that
 * every route accepts in every zone and in every month. A page whose requests all count project days may pass
 * a larger `maxDays` (never above `CEILING_RANGE_DAYS`); a narrower one passes a smaller number.
 */
export const MAX_RANGE_DAYS = 91;
/** The most days any route accepts: a larger `maxDays` is cut to it (`limitDaysOf`). */
export const CEILING_RANGE_DAYS = 92;
/** The choices every period control offers (owner decision 2026-12-05); Custom is a range of its own. */
export const RANGE_PRESETS = ['this_month', 'last_month', '30d', '90d'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const DEFAULT_PRESET: RangePreset = '30d';

export type DateRangeValue =
  { kind: 'preset'; preset: RangePreset } | { kind: 'custom'; from: BusinessDate; to: BusinessDate };

export interface ResolvedRange {
  from: BusinessDate;
  to: BusinessDate;
  days: number;
}

const DEFAULT_VALUE: DateRangeValue = { kind: 'preset', preset: DEFAULT_PRESET };

/**
 * This month runs from the 1st to `today`, last month is the whole month before, and 30 and 90 days end on
 * `today`, both ends included. A custom range is itself.
 *
 * A page whose data lags the calendar (Search Console) passes the last day with data as `today` and the project's
 * calendar day as `calendarDay`: the months follow the calendar and are cut at `today`, and 30 and 90 days end on
 * `today`. A month with no day of data yet (this month on the 1st to the 3rd) has `days` 0.
 */
export function resolveRange(
  value: DateRangeValue,
  today: BusinessDate,
  calendarDay: BusinessDate = today,
): ResolvedRange {
  const range = (from: BusinessDate, to: BusinessDate): ResolvedRange => ({ from, to, days: daysInclusive(from, to) });
  // A day before the first business date is no date: a preset on a project that starts in 2000 starts there
  const since = (from: BusinessDate, to: BusinessDate): ResolvedRange =>
    range(from < FIRST_BUSINESS_DATE ? FIRST_BUSINESS_DATE : from, to);
  const month = (from: BusinessDate, to: BusinessDate): ResolvedRange =>
    from > today ? { from, to: from, days: 0 } : range(from, to < today ? to : today);
  if (value.kind === 'custom') return range(value.from, value.to);
  switch (value.preset) {
    case 'this_month':
      return month(monthStart(calendarDay), calendarDay);
    case 'last_month':
      return month(addMonths(monthStart(calendarDay), -1), addDays(monthStart(calendarDay), -1));
    case '30d':
      return since(addDays(today, -29), today);
    case '90d':
      return since(addDays(today, -89), today);
  }
}

/**
 * The days a range is compared with, the rule of the API's `compare_window` (`previous_window` in
 * `backend/src/idraft/domain/page_search.py`): a whole month with the whole month before, a month to date with
 * the same days of the month before (cut at its last day), any other range with as many days just before it.
 */
export function compareRange(from: BusinessDate, to: BusinessDate): { from: BusinessDate; to: BusinessDate } {
  if (monthStart(from) === from && monthStart(to) === from) {
    const before = addDays(from, -1);
    const wholeMonth = addDays(addMonths(from, 1), -1) === to;
    const last = wholeMonth || to.slice(8) > before.slice(8) ? before : `${before.slice(0, 8)}${to.slice(8)}`;
    return { from: monthStart(before), to: last };
  }
  const days = daysInclusive(from, to);
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

export interface RangeLimits {
  /** The last day a range may end on: today, or the last day with data on a page whose data lags the calendar. */
  today: BusinessDate;
  /** The project's calendar day, when `today` is earlier (`resolveRange`). */
  calendarDay?: BusinessDate | undefined;
  /** The first day with data, when known. */
  earliest?: BusinessDate | null | undefined;
  /** At most `MAX_RANGE_DAYS` unless every request of the page counts project days (see that constant). */
  maxDays?: number | undefined;
}

export type RangeProblem =
  | { code: 'invalid'; field: 'from' | 'to' }
  | { code: 'order' }
  | { code: 'future'; today: BusinessDate }
  /** `earliest` is the first day a range may start on; `known` says it is the first day with data, not the floor of the app. */
  | { code: 'before_start'; earliest: BusinessDate; known: boolean }
  | { code: 'too_long'; days: number; max: number };

/** The days a range may have: `maxDays`, cut to the ceiling. */
export function limitDaysOf({ maxDays }: RangeLimits): number {
  // `maxDays` is a prop a developer writes, not input of a person: a number above what the routes accept is a
  // mistake to correct here, not a limit to show
  return Math.min(maxDays ?? MAX_RANGE_DAYS, CEILING_RANGE_DAYS);
}

/** The first day a range may start on: the first day with data, and never before the first business date. */
export function firstDay({ earliest }: RangeLimits): BusinessDate {
  return earliest != null && earliest > FIRST_BUSINESS_DATE ? earliest : FIRST_BUSINESS_DATE;
}

/** Whether `firstDay` is the first day with data. When it is not, it is only the floor of the app: nobody knows where the data starts. */
export function firstDayKnown({ earliest }: RangeLimits): boolean {
  return earliest != null && earliest > FIRST_BUSINESS_DATE;
}

const isKnownDate = (text: string): boolean => isBusinessDate(text) || isBeforeFirstDay(text);

/** The first problem of a typed or picked range, in this order: invalid, order, future, before start, too long. */
export function checkRange(from: string, to: string, limits: RangeLimits): RangeProblem | null {
  // A real day before 2000 is a date, only too early: it is told apart from a text that is not a date
  if (!isKnownDate(from)) return { code: 'invalid', field: 'from' };
  if (!isKnownDate(to)) return { code: 'invalid', field: 'to' };
  // ISO dates of one shape sort as text
  if (from > to) return { code: 'order' };
  if (to > limits.today) return { code: 'future', today: limits.today };
  const first = firstDay(limits);
  if (from < first) return { code: 'before_start', earliest: first, known: firstDayKnown(limits) };
  const days = daysInclusive(from, to);
  const max = limitDaysOf(limits);
  return days > max ? { code: 'too_long', days, max } : null;
}

/** The last day an end may be while only `from` is picked: the earlier of today and from + max - 1. */
export function lastEnd(from: BusinessDate, limits: RangeLimits): BusinessDate {
  const capped = addDays(from, limitDaysOf(limits) - 1);
  return capped < limits.today ? capped : limits.today;
}

/** Why a link's range was not used: the code of the problem. */
export type DroppedReason = RangeProblem['code'];
export type DroppedMessageKey =
  'droppedInvalid' | 'droppedOrder' | 'droppedFuture' | 'droppedBeforeStart' | 'droppedBeforeFirst' | 'droppedTooLong';

/**
 * The message (`common.dateRange.<key>`) that tells a page's reader why the default period (Last 30 days) is shown instead of the
 * range in the link. A link past `maxDays` is `too_long`. `droppedTooLong` takes `max`; `droppedBeforeStart` and
 * `droppedBeforeFirst` take `date` (the second is for a first day nobody knows, which it does not call the start
 * of the data).
 */
export function droppedMessageKey(problem: RangeProblem): DroppedMessageKey {
  switch (problem.code) {
    case 'invalid':
      return 'droppedInvalid';
    case 'order':
      return 'droppedOrder';
    case 'future':
      return 'droppedFuture';
    case 'before_start':
      return problem.known ? 'droppedBeforeStart' : 'droppedBeforeFirst';
    case 'too_long':
      return 'droppedTooLong';
  }
}

/** URL form (23-application-patterns.md section 15): `win=this_month|last_month|30d|90d`, or `from` and `to`. The default writes nothing. */
export interface RangeParams {
  win: string | null;
  from: string | null;
  to: string | null;
}

export function writeRangeParams(value: DateRangeValue): RangeParams {
  if (value.kind === 'custom') return { win: null, from: value.from, to: value.to };
  return { win: value.preset === DEFAULT_PRESET ? null : value.preset, from: null, to: null };
}

const presetOf = (text: string): RangePreset | undefined => RANGE_PRESETS.find((preset) => preset === text);

/** Links from before the presets of 2026-12-05 (`win=7d|28d`, Prompts `window=7|28`) open as Last 30 days, with no message. */
const OLD_PRESETS: ReadonlyMap<string, RangePreset> = new Map<string, RangePreset>([
  ['7d', '30d'],
  ['28d', '30d'],
]);

/** Never throws: an unreadable or refused range falls back to the default, with the reason. */
export function readRangeParams(
  params: RangeParams,
  limits: RangeLimits,
): { value: DateRangeValue; dropped: RangeProblem | null } {
  const fallback = (dropped: RangeProblem): { value: DateRangeValue; dropped: RangeProblem } => ({
    value: DEFAULT_VALUE,
    dropped,
  });
  if (params.from !== null || params.to !== null) {
    const from = params.from ?? '';
    const to = params.to ?? '';
    const problem = checkRange(from, to, limits);
    return problem === null ? { value: { kind: 'custom', from, to }, dropped: null } : fallback(problem);
  }
  if (params.win === null) return { value: DEFAULT_VALUE, dropped: null };
  const preset = presetOf(params.win) ?? OLD_PRESETS.get(params.win);
  if (preset === undefined) return fallback({ code: 'invalid', field: 'from' });
  const days = resolveRange({ kind: 'preset', preset }, limits.today, limits.calendarDay).days;
  const max = limitDaysOf(limits);
  if (days > max) return fallback({ code: 'too_long', days, max });
  return { value: { kind: 'preset', preset }, dropped: null };
}
