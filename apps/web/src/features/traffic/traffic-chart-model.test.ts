import { describe, expect, it } from 'vitest';

import { channelChart, OTHER_ID, TOP_CHANNELS } from './traffic-chart-model';
import type { TrafficDay } from './types';

const point = (day: string, channel: string, sessions: number, partial = false): TrafficDay => ({
  day,
  channel_group: channel,
  sessions,
  partial,
});
const RANGE = { from: '2026-11-10', to: '2026-11-12' };

describe('channelChart', () => {
  it('has one category for every day of the period, collected or not', () => {
    const chart = channelChart([point('2026-11-11', 'Direct', 5)], RANGE, null, 'Other channels');
    expect(chart.days).toEqual(['2026-11-10', '2026-11-11', '2026-11-12']);
  });

  it('gives a day with no row a gap, never a zero', () => {
    const chart = channelChart(
      [point('2026-11-10', 'Direct', 5), point('2026-11-12', 'Direct', 7)],
      RANGE,
      null,
      'Other channels',
    );
    expect(chart.series[0]?.values).toEqual([5, null, 7]);
  });

  it('keeps the five largest channels by visits in colour roles and adds the rest as one grey series', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const points = names.map((name, index) => point('2026-11-10', name, 100 - index * 10));
    const chart = channelChart(points, RANGE, null, 'Other channels');
    expect(TOP_CHANNELS).toBe(5);
    expect(chart.series.map((series) => series.name)).toEqual(['A', 'B', 'C', 'D', 'E', 'Other channels']);
    expect(chart.series.map((series) => series.role)).toEqual([
      { kind: 'brand' },
      { kind: 'palette', index: 2 },
      { kind: 'palette', index: 3 },
      { kind: 'palette', index: 4 },
      { kind: 'palette', index: 5 },
      { kind: 'other' },
    ]);
    const other = chart.series.find((series) => series.id === OTHER_ID);
    // channels F and G: 50 and 40 visits on the first day, no row on the others
    expect(other?.values).toEqual([90, null, null]);
    expect(chart.channels).toBe(7);
  });

  it('orders equal channels by name so the colours do not move between reads', () => {
    const chart = channelChart(
      [point('2026-11-10', 'Referral', 5), point('2026-11-10', 'Direct', 5)],
      RANGE,
      null,
      'Other channels',
    );
    expect(chart.series.map((series) => series.name)).toEqual(['Direct', 'Referral']);
  });

  it('adds no other series when there are five channels or fewer', () => {
    const chart = channelChart([point('2026-11-10', 'Direct', 5)], RANGE, null, 'Other channels');
    expect(chart.series.some((series) => series.id === OTHER_ID)).toBe(false);
  });

  it('finds the day that is not finished', () => {
    const points = [point('2026-11-11', 'Direct', 5), point('2026-11-12', 'Direct', 2, true)];
    expect(channelChart(points, RANGE, '2026-11-12', 'Other channels').partialIndex).toBe(2);
    expect(channelChart(points, RANGE, null, 'Other channels').partialIndex).toBeNull();
    // a date outside the period marks nothing
    expect(channelChart(points, RANGE, '2026-12-01', 'Other channels').partialIndex).toBeNull();
  });

  it('has no series for no points', () => {
    const chart = channelChart([], RANGE, null, 'Other channels');
    expect(chart.series).toEqual([]);
    expect(chart.channels).toBe(0);
  });
});
