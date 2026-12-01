import { daysBetween, shiftIsoDate } from './serp-views';
import type { Schemas } from '@/lib/api/types';

/**
 * The answer of `GET {P}/fp/traffic` for the mock (GA4 all traffic). Seven channels, each with a few sources, and five
 * landing pages of `MOCK_HOST`. The days are deterministic: a weekday curve, a slow wave and a small growth, so a
 * period and the one before it differ and the charts are not flat. The property was collected for 90 days, ending
 * yesterday; today is stored partial, with less than a full day's visits. Every figure follows the route's rules:
 * totals and rows are final days over all pages, the series carries today flagged, `previous` is null unless the
 * compared period is collected in full.
 */

export const MOCK_HOST = 'example.com';
const COLLECTED_DAYS = 90;
/** The share of a day a partial day has so far. */
const PARTIAL_SHARE = 0.45;

export type TrafficGroupBy = 'channel' | 'source' | 'landing_page';

export interface TrafficAsk {
  from: string;
  to: string;
  groupBy: TrafficGroupBy;
  limit: number;
  timezone: string;
  connected: boolean;
  /** The project's date now. */
  today: string;
  now: number;
}

interface Atom {
  channel: string;
  source: string;
  medium: string;
  /** Visits on an average day. */
  base: number;
  engaged: number;
  events: number;
  revenue: number;
}

const ATOMS: readonly Atom[] = [
  {
    channel: 'Organic Search',
    source: 'google',
    medium: 'organic',
    base: 420,
    engaged: 0.64,
    events: 0.05,
    revenue: 1.9,
  },
  { channel: 'Organic Search', source: 'bing', medium: 'organic', base: 46, engaged: 0.6, events: 0.04, revenue: 1.6 },
  { channel: 'Direct', source: '(direct)', medium: '(none)', base: 260, engaged: 0.47, events: 0.03, revenue: 1.1 },
  {
    channel: 'Referral',
    source: 'github.com',
    medium: 'referral',
    base: 58,
    engaged: 0.71,
    events: 0.06,
    revenue: 2.4,
  },
  {
    channel: 'Referral',
    source: 'news.ycombinator.com',
    medium: 'referral',
    base: 21,
    engaged: 0.55,
    events: 0.02,
    revenue: 0.4,
  },
  {
    channel: 'Organic Social',
    source: 'linkedin.com',
    medium: 'social',
    base: 55,
    engaged: 0.52,
    events: 0.03,
    revenue: 0.7,
  },
  { channel: 'Paid Search', source: 'google', medium: 'cpc', base: 90, engaged: 0.58, events: 0.09, revenue: 3.8 },
  {
    channel: 'AI Assistant',
    source: 'chatgpt.com',
    medium: 'referral',
    base: 24,
    engaged: 0.73,
    events: 0.08,
    revenue: 3.1,
  },
  { channel: 'Email', source: 'newsletter', medium: 'email', base: 30, engaged: 0.69, events: 0.07, revenue: 2.9 },
];

const PAGES: readonly { id: number; path: string; share: number; engaged: number }[] = [
  { id: 101, path: '/', share: 0.31, engaged: 0.5 },
  { id: 102, path: '/pricing', share: 0.18, engaged: 0.66 },
  { id: 103, path: '/blog/ai-visibility', share: 0.16, engaged: 0.72 },
  { id: 104, path: '/blog/rank-tracking', share: 0.11, engaged: 0.7 },
  { id: 105, path: '/contact', share: 0.06, engaged: 0.61 },
];
const TOTAL_BASE = ATOMS.reduce((sum, atom) => sum + atom.base, 0);

interface Sums {
  rows: number;
  sessions: number;
  engaged: number;
  events: number;
  revenue: number;
}

const WEEKDAY = [0.62, 1.05, 1.12, 1.1, 1.04, 0.9, 0.58] as const;

/** The multiplier of one day: the weekday, a slow wave and growth. */
function dayFactor(iso: string): number {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const index = daysBetween('2026-01-01', iso);
  return (WEEKDAY[weekday] ?? 1) * (1 + 0.12 * Math.sin(index / 3.1)) * (1 + 0.002 * index);
}

function dayOf(base: number, engaged: number, events: number, revenue: number, iso: string, partial: boolean): Sums {
  const sessions = Math.round(base * dayFactor(iso) * (partial ? PARTIAL_SHARE : 1));
  return {
    rows: 1,
    sessions,
    engaged: Math.round(sessions * engaged),
    events: sessions * events,
    revenue: sessions * revenue,
  };
}

const add = (a: Sums, b: Sums): Sums => ({
  rows: a.rows + b.rows,
  sessions: a.sessions + b.sessions,
  engaged: a.engaged + b.engaged,
  events: a.events + b.events,
  revenue: a.revenue + b.revenue,
});
const ZERO: Sums = { rows: 0, sessions: 0, engaged: 0, events: 0, revenue: 0 };

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = shiftIsoDate(day, 1)) days.push(day);
  return days;
}

/** A decimal string with two decimals, as the route sends key events and revenue. */
function twoDecimals(value: number): string {
  const cents = Math.round(value * 100);
  return `${String(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}

const counts = (sums: Sums): Schemas['TrafficCounts'] => ({
  sessions: sums.sessions,
  engaged_sessions: sums.engaged,
  key_events: twoDecimals(sums.events),
  revenue: twoDecimals(sums.revenue),
});

interface Group {
  key: string;
  channel: string | null;
  source: string | null;
  medium: string | null;
  page: (typeof PAGES)[number] | null;
  /** The sums over one final day. */
  day: (iso: string) => Sums;
}

function groupsOf(groupBy: TrafficGroupBy): Group[] {
  if (groupBy === 'landing_page') {
    return PAGES.map((page) => ({
      key: String(page.id),
      channel: null,
      source: null,
      medium: null,
      page,
      day: (iso) => dayOf(TOTAL_BASE * page.share, page.engaged, 0.05, 2, iso, false),
    }));
  }
  if (groupBy === 'source') {
    return ATOMS.map((atom) => ({
      key: `${atom.source} / ${atom.medium}`,
      channel: null,
      source: atom.source,
      medium: atom.medium,
      page: null,
      day: (iso) => dayOf(atom.base, atom.engaged, atom.events, atom.revenue, iso, false),
    }));
  }
  return [...new Set(ATOMS.map((atom) => atom.channel))].map((channel) => ({
    key: channel,
    channel,
    source: null,
    medium: null,
    page: null,
    day: (iso) =>
      ATOMS.filter((atom) => atom.channel === channel).reduce(
        (sum, atom) => add(sum, dayOf(atom.base, atom.engaged, atom.events, atom.revenue, iso, false)),
        ZERO,
      ),
  }));
}

const over = (group: Group, from: string, to: string): Sums =>
  eachDay(from, to).reduce((sum, iso) => add(sum, group.day(iso)), ZERO);

const EMPTY: Schemas['TrafficResponse']['data'] = { totals: null, series: [], rows: [] };

/** The answer of the route for one ask. */
export function trafficAnswer(ask: TrafficAsk): Schemas['TrafficResponse'] {
  const window = { from: ask.from, to: ask.to, timezone: ask.timezone };
  const meta: Schemas['TrafficMeta'] = {
    connected: ask.connected,
    last_success_at: null,
    data_through: null,
    traffic_since: null,
    landing_pages_through: null,
    partial_date: null,
    window,
    totals_window: null,
    compare_window: null,
    window_collected: false,
    groups_total: 0,
    time_zone: null,
    notes: [],
  };
  if (!ask.connected) return { data: EMPTY, meta };
  const through = shiftIsoDate(ask.today, -1);
  const since = shiftIsoDate(ask.today, -COLLECTED_DAYS);
  const stamped = {
    ...meta,
    last_success_at: new Date(ask.now).toISOString(),
    data_through: through,
    traffic_since: since,
    landing_pages_through: through,
    time_zone: ask.timezone,
  };

  const channels = groupsOf('channel');
  const shownTo = ask.to < ask.today ? ask.to : ask.today;
  const series: Schemas['TrafficDay'][] = [];
  const partialInWindow = ask.from <= ask.today && ask.today <= ask.to;
  for (const iso of eachDay(ask.from < since ? since : ask.from, shownTo)) {
    for (const atomChannel of channels) {
      const partial = iso === ask.today;
      const sums = partial
        ? ATOMS.filter((atom) => atom.channel === atomChannel.channel).reduce(
            (sum, atom) => add(sum, dayOf(atom.base, atom.engaged, atom.events, atom.revenue, iso, true)),
            ZERO,
          )
        : atomChannel.day(iso);
      series.push({ day: iso, channel_group: atomChannel.channel ?? '', sessions: sums.sessions, partial });
    }
  }

  const sumLast = ask.to < through ? ask.to : through;
  if (sumLast < ask.from) {
    return {
      data: { totals: null, series, rows: [] },
      meta: { ...stamped, partial_date: partialInWindow ? ask.today : null },
    };
  }
  const length = daysBetween(ask.from, sumLast);
  const compared = { from: shiftIsoDate(ask.from, -length), to: shiftIsoDate(ask.from, -1) };
  const collectedPrevious = since <= compared.from;
  const first = since > ask.from ? since : ask.from;
  const all = groupsOf('channel');
  const totalOver = (from: string, to: string): Sums =>
    all.reduce((sum, group) => add(sum, over(group, from, to)), ZERO);
  const current = totalOver(first, sumLast);
  const previous = collectedPrevious ? totalOver(compared.from, compared.to) : null;
  const rows = groupsOf(ask.groupBy)
    .map((group) => ({
      group,
      now: over(group, first, sumLast),
      before: previous === null ? null : over(group, compared.from, compared.to),
    }))
    .filter(({ now }) => now.sessions > 0)
    .sort((a, b) => b.now.sessions - a.now.sessions);
  return {
    data: {
      totals: { ...counts(current), previous: previous === null ? null : counts(previous) },
      series,
      rows: rows.slice(0, ask.limit).map(({ group, now, before }) => ({
        ...counts(now),
        previous: before === null ? null : counts(before),
        key: group.key,
        channel_group: group.channel,
        source: group.source,
        medium: group.medium,
        url_id: group.page === null ? null : group.page.id,
        url: group.page === null ? null : `https://${MOCK_HOST}${group.page.path}`,
      })),
    },
    meta: {
      ...stamped,
      partial_date: partialInWindow ? ask.today : null,
      totals_window: { from: ask.from, to: sumLast, timezone: ask.timezone },
      compare_window: collectedPrevious ? { ...compared, timezone: ask.timezone } : null,
      window_collected: since <= ask.from,
      groups_total: rows.length,
      notes:
        since > ask.from
          ? [`The figures start on ${since}: the days of this period before it were not collected.`]
          : [],
    },
  };
}
