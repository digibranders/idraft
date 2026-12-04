import type { CannConflictList, CannCount, CannKeyword, CannMeta, CannPage, CannStripCell } from '@/lib/api/types';
import { formatPercent, formatSignedInteger } from '@/lib/format';

/**
 * The pure parts of the Cannibalization page (docs/33 section 7): the address vocabulary, the filters of the tables,
 * the change against the previous period, and the facts a history strip's text alternative is made of.
 */

/** The key of a message for an API value: the catalog names keys in camelCase, the API writes `co_ranking`. */
type CamelCase<S extends string> = S extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : S;
export const messageKey = <S extends string>(value: S): CamelCase<S> =>
  value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()) as CamelCase<S>;

export type Device = 'desktop' | 'mobile';
export type Period = 14 | 30 | 90;
export type Verdict = CannKeyword['verdict'];

export const DEVICES: readonly Device[] = ['desktop', 'mobile'];
export const PERIODS: readonly Period[] = [14, 30, 90];
export const DEFAULT_PERIOD: Period = 30;
/**
 * The chips of the By keyword table, All keywords first (the default). Co-ranking and unstable keywords are among the
 * conflicts and the Status column names them, so they have no chip of their own.
 */
export const KEYWORD_SHOWS = ['all', 'conflicts', 'likely', 'early'] as const;
export type KeywordShow = (typeof KEYWORD_SHOWS)[number];
export const MAX_SEARCH = 200;
/** A page counts as one of a keyword's pages from this many ranked checks (the mock's "ranked >= 3"). */
export const MIN_PAGE_CHECKS = 3;
/** A rank gap from this many places is drawn as a warning. */
export const GAP_WARNING = 3;

export interface CannState {
  device: Device;
  /** A keyword group id, or `all`. */
  group: string;
  days: Period;
  show: KeywordShow;
  search: string;
}

export type CannSearch = Readonly<Partial<Record<'device' | 'group' | 'days' | 'show' | 'q', string | null>>>;

const pick = <T extends string>(allowed: readonly T[], raw: string | null | undefined, fallback: T): T =>
  allowed.find((value) => value === raw) ?? fallback;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The state the address names. A value that does not read falls back to its default; nothing throws. */
export function parseCann(search: CannSearch): CannState {
  return {
    device: pick(DEVICES, search.device, 'desktop'),
    group:
      search.group !== null && search.group !== undefined && UUID.test(search.group)
        ? search.group.toLowerCase()
        : 'all',
    days: PERIODS.find((period) => String(period) === search.days) ?? DEFAULT_PERIOD,
    show: pick(KEYWORD_SHOWS, search.show, 'all'),
    search: (search.q ?? '').trim().slice(0, MAX_SEARCH),
  };
}

/** The address of a state: each default as `null`, which removes its key. */
export function writeCann(state: CannState): Record<string, string | null> {
  return {
    device: state.device === 'desktop' ? null : state.device,
    group: state.group === 'all' ? null : state.group,
    days: state.days === DEFAULT_PERIOD ? null : String(state.days),
    show: state.show === 'all' ? null : state.show,
    q: state.search === '' ? null : state.search,
  };
}

export const isDefaultScope = (state: CannState): boolean =>
  state.device === 'desktop' && state.group === 'all' && state.days === DEFAULT_PERIOD;

// -------------------------------------------------------------------------------------------------
// Pages of a keyword

/** The chart token that colors a page letter: A to F take `chart-1` to `chart-6`, any later page `chart-other`. */
export function pageToken(letter: string): string {
  const index = 'ABCDEF'.indexOf(letter);
  return index < 0 || letter.length !== 1 ? 'chart-other' : `chart-${String(index + 1)}`;
}

/** Letters in order, A first; a page past the lettered ones (`+`) goes last. */
const letterOrder = (page: Pick<CannPage, 'letter'>): string => (page.letter === '+' ? '~' : page.letter);
const byLetter = (a: Pick<CannPage, 'letter'>, b: Pick<CannPage, 'letter'>): number =>
  letterOrder(a).localeCompare(letterOrder(b));

/** The pages that count for a keyword: those ranked on enough checks, in letter order (A always first). */
export const shownPages = (row: CannKeyword): CannPage[] =>
  row.pages.filter((page) => page.ranked >= MIN_PAGE_CHECKS).sort(byLetter);

/** The pages the URLs cell counts: those that count, or (when none does) every page the keyword lists, in letter order. */
export function namedPages(row: CannKeyword): CannPage[] {
  const counted = shownPages(row);
  return counted.length > 0 ? counted : [...row.pages].sort(byLetter);
}

/** A keyword has a verdict (a conflict or none) only from enough ranked checks within the judging depth. */
export const hasVerdict = (verdict: Verdict): boolean =>
  verdict === 'likely' || verdict === 'co_ranking' || verdict === 'unstable' || verdict === 'none';

export const isConflict = (verdict: Verdict): boolean =>
  verdict === 'likely' || verdict === 'co_ranking' || verdict === 'unstable';

// -------------------------------------------------------------------------------------------------
// Filters

/** The keywords a By keyword table shows for a chip and a search. */
export function filterKeywords(
  rows: readonly CannKeyword[],
  { show, search }: Pick<CannState, 'show' | 'search'>,
): CannKeyword[] {
  const needle = search.toLowerCase();
  return rows.filter((row) => {
    if (needle !== '' && !row.keyword.toLowerCase().includes(needle)) return false;
    if (show === 'all') return row.verdict !== 'unranked';
    if (show === 'early') return row.early_sign;
    if (show === 'conflicts') return isConflict(row.verdict);
    return row.verdict === 'likely';
  });
}

/** The count a chip shows. */
export function chipCount(show: KeywordShow, counts: CannConflictList['counts']): number {
  return show === 'all' ? counts.all - counts.unranked : counts[show];
}

/** The line above the table while no keyword of the scope has a verdict: how far the checks have come. */
export interface TooEarly {
  collected: number;
  min: number;
  /** Days until verdicts start at one check a day; `null` once the checks are in (nothing to wait for). */
  days: number | null;
}

export function tooEarly(
  counts: CannConflictList['counts'],
  meta: Pick<CannMeta, 'checks_collected' | 'min_checks'>,
): TooEarly | null {
  const judged = counts.likely + counts.co_ranking + counts.unstable + counts.none;
  if (judged > 0 || counts.insufficient === 0) return null;
  const left = meta.min_checks - meta.checks_collected;
  return { collected: meta.checks_collected, min: meta.min_checks, days: left > 0 ? left : null };
}

// -------------------------------------------------------------------------------------------------
// Figures

/** A change of a count against the previous period: neutral, so a number and its sign. `null` when unknown or unchanged. */
export function countChange(count: CannCount, hasPrevious: boolean): { text: string; before: number } | null {
  if (!hasPrevious || count.before === null || count.before === count.value) return null;
  return { text: formatSignedInteger(count.value - count.before), before: count.before };
}

/** What a history strip is made of: the checks per page (in the order of the letters) and the switches. */
export interface StripFacts {
  pages: { letter: string; path: string; checks: number }[];
  checks: number;
  switches: number;
}

export function stripFacts(row: CannKeyword): StripFacts {
  const counts = new Map<string, number>();
  for (const cell of row.strip) {
    if (cell.kind === 'page' && cell.url_id !== null) counts.set(cell.url_id, (counts.get(cell.url_id) ?? 0) + 1);
  }
  return {
    pages: row.pages.flatMap((page) => {
      const checks = counts.get(page.url_id);
      return checks === undefined ? [] : [{ letter: page.letter, path: page.path, checks }];
    }),
    checks: row.strip.length,
    switches: row.switches.length,
  };
}

/** The slots of a history strip: one per day from `from` to `to`, a day with no check is `null`. */
export function daySlots(strip: readonly CannStripCell[], from: string, to: string): (CannStripCell | null)[] {
  const byDate = new Map(strip.map((cell) => [cell.date, cell]));
  const slots: (CannStripCell | null)[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let time = Date.parse(`${from}T00:00:00Z`); time <= end; time += 86_400_000) {
    slots.push(byDate.get(new Date(time).toISOString().slice(0, 10)) ?? null);
  }
  return slots;
}

// -------------------------------------------------------------------------------------------------
// What the checks show (one sentence per row)

export type LineKey =
  | 'likely'
  | 'coRanking'
  | 'unstable'
  | 'noneAlone'
  | 'noneSeveral'
  | 'earlyPage'
  | 'earlySwitch'
  | 'insufficient'
  | 'tooDeep'
  | 'unranked';

export interface Line {
  key: LineKey;
  values: Record<string, string | number>;
}

/**
 * The one sentence a row says of its checks (docs/33 section 6.5, 7.2). A row with no verdict never says a rank gap, a
 * switch count or a share of checks together. Pages are named by letter and short path; A is the page to compare with.
 */
export function evidenceLine(
  row: CannKeyword,
  meta: Pick<CannMeta, 'min_checks' | 'judge_rank'>,
  // In the table the URLs popover and the history strip name the pages, so the sentence says the letters only
  names: 'full' | 'letter' = 'full',
): Line {
  const pageName = (page: Pick<CannPage, 'letter' | 'path'>): string =>
    names === 'letter' ? page.letter : `${page.letter} ${page.path}`;
  const a = row.pages.find((page) => page.is_primary) ?? [...row.pages].sort(byLetter)[0];
  // The other page the sentence names: the one that ranked most, whatever the Pages cell has room for
  const b = row.pages
    .filter((page) => page.url_id !== a?.url_id)
    .sort((x, y) => y.ranked - x.ranked || byLetter(x, y))[0];
  const first = a === undefined ? '' : pageName(a);
  switch (row.verdict) {
    case 'unranked':
      return { key: 'unranked', values: {} };
    case 'too_deep':
      return {
        key: 'tooDeep',
        values: { rank: Math.round(row.best_median ?? row.current_rank ?? meta.judge_rank), judge: meta.judge_rank },
      };
    case 'insufficient': {
      if (row.early_sign && row.switches.length > 0) {
        return { key: 'earlySwitch', values: { count: row.switches.length, checks: row.ranked_checks } };
      }
      if (row.early_sign && b !== undefined) {
        // The page's own count of checks, so the sentence never says more than the checks show
        return { key: 'earlyPage', values: { a: first, b: pageName(b), n: b.ranked, checks: row.ranked_checks } };
      }
      return { key: 'insufficient', values: { checks: row.ranked_checks, min: meta.min_checks } };
    }
    case 'likely':
      if (b !== undefined) {
        return { key: 'likely', values: { a: first, b: pageName(b), places: Math.round(row.rank_gap) } };
      }
      break;
    case 'co_ranking':
      if (b !== undefined) {
        return {
          key: 'coRanking',
          values: { a: first, b: pageName(b), share: formatPercent(row.together_rate, { decimals: 0 }) },
        };
      }
      break;
    case 'unstable':
      return { key: 'unstable', values: { count: row.switches.length } };
    case 'none':
      break;
  }
  return b === undefined
    ? { key: 'noneAlone', values: { a: first } }
    : { key: 'noneSeveral', values: { a: first, b: pageName(b) } };
}

/** Sorts a copy of rows by a numeric or text value; ties fall to the keyword's text so the order is stable. */
export function sortRows<T>(
  rows: readonly T[],
  dir: 'asc' | 'desc',
  value: (row: T) => string | number,
  tie: (a: T, b: T) => number,
): T[] {
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    const order = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : Number(x) - Number(y);
    return (dir === 'asc' ? order : -order) || tie(a, b);
  });
}

/** The order of the verdicts when sorting by status: the worst first. */
export const SEVERITY: Readonly<Record<Verdict, number>> = {
  likely: 4,
  co_ranking: 3,
  unstable: 2,
  none: 1,
  insufficient: 0,
  too_deep: 0,
  unranked: 0,
};

// -------------------------------------------------------------------------------------------------
// Period range, truncation

/** The first and last day of a period that ends on `dateTo` (both ends count, so 30 days start 29 days back). */
export function periodRange(dateTo: string, days: number): { from: string; to: string } {
  const [year, month, day] = dateTo.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined || [year, month, day].some(Number.isNaN)) {
    return { from: dateTo, to: dateTo };
  }
  const from = new Date(Date.UTC(year, month - 1, day - (days - 1)));
  return { from: from.toISOString().slice(0, 10), to: dateTo };
}

/** The rows read and the rows that exist, when the read stopped short of the total; `null` when it has them all. */
export function truncation(read: number, total: number | undefined): { read: number; total: number } | null {
  return total !== undefined && total > read ? { read, total } : null;
}

/**
 * Whether the keyword an open drawer names is no longer in the table's read, so the drawer should close. It waits for a
 * finished read: not one still loading, nor one refreshing for a new scope (its rows are the old scope's), nor one cut
 * short of the total (the keyword may sit in the rows not read).
 */
export function isKeywordGone(read: {
  ready: boolean;
  refetching: boolean;
  ids: readonly string[];
  total: number | undefined;
  id: string;
}): boolean {
  if (!read.ready || read.refetching || read.total === undefined || read.total > read.ids.length) return false;
  return !read.ids.includes(read.id);
}
