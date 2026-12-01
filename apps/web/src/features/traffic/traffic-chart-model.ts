import type { TrafficDay } from './types';
import type { CategorySeries, SeriesRole } from '@/lib/charts/category-chart';

/** The channels the chart colours; the rest are one grey series (15-data-visualization.md: a few series, by role). */
export const TOP_CHANNELS = 5;
export const OTHER_ID = 'other';

/** Colour by role, never by position in the data: the largest channel is the brand colour, then `chart-2` onward. */
const ROLES: readonly SeriesRole[] = [
  { kind: 'brand' },
  { kind: 'palette', index: 2 },
  { kind: 'palette', index: 3 },
  { kind: 'palette', index: 4 },
  { kind: 'palette', index: 5 },
];

export interface ChannelChart {
  /** Every day of the period, as ISO dates. */
  days: string[];
  series: CategorySeries[];
  /** The index in `days` of the day that is not finished; null when the period has none. */
  partialIndex: number | null;
  /** How many channels have a row in the period. */
  channels: number;
}

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (
    let day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

/**
 * The stacked columns of the daily chart: one series for each of the five channels with the most visits in the
 * period and one for the others. A day or a channel with no row is a gap (`null`), never a zero.
 */
export function channelChart(
  points: readonly TrafficDay[],
  range: { from: string; to: string },
  partialDate: string | null,
  otherName: string,
): ChannelChart {
  const days = eachDay(range.from, range.to);
  const index = new Map(days.map((day, position) => [day, position]));
  const totals = new Map<string, number>();
  for (const found of points) totals.set(found.channel_group, (totals.get(found.channel_group) ?? 0) + found.sessions);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  const top = ranked.slice(0, TOP_CHANNELS);
  const rest = new Set(ranked.slice(TOP_CHANNELS));

  const grid = new Map<string, (number | null)[]>();
  const valuesOf = (id: string): (number | null)[] => {
    let found = grid.get(id);
    if (found === undefined) {
      found = days.map(() => null);
      grid.set(id, found);
    }
    return found;
  };
  for (const found of points) {
    const position = index.get(found.day);
    if (position === undefined) continue;
    const values = valuesOf(rest.has(found.channel_group) ? OTHER_ID : found.channel_group);
    values[position] = (values[position] ?? 0) + found.sessions;
  }

  const series: CategorySeries[] = top.map((name, position) => ({
    id: name,
    name,
    role: ROLES[position] ?? { kind: 'other' },
    values: valuesOf(name),
  }));
  if (rest.size > 0)
    series.push({ id: OTHER_ID, name: otherName, role: { kind: 'other' }, values: valuesOf(OTHER_ID) });
  return {
    days,
    series,
    partialIndex: partialDate === null ? null : (index.get(partialDate) ?? null),
    channels: ranked.length,
  };
}
