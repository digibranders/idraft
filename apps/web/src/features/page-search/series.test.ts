import { describe, expect, it } from 'vitest';

import { chartOf } from './series';
import type { SeriesPoint } from './types';

const point = (date: string, clicks: number, impressions: number, position: number | null): SeriesPoint => ({
  date,
  clicks,
  impressions,
  position,
  provisional: false,
});

const now = [point('2026-10-01', 5, 100, 4.2), point('2026-10-02', 0, 0, null), point('2026-10-03', 3, 60, 5)];
const before = [point('2026-09-01', 2, 50, 6), point('2026-09-02', 1, 20, 7)];

describe('chartOf', () => {
  it('takes the categories from the current period', () => {
    expect(chartOf(now, before, 'clicks').categories).toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);
  });

  it('keeps clicks and impressions as plain numbers, zero included', () => {
    expect(chartOf(now, before, 'clicks').current).toEqual([5, 0, 3]);
    expect(chartOf(now, before, 'impressions').current).toEqual([100, 0, 60]);
  });

  it('draws a day without impressions as a gap in CTR, never as 0', () => {
    expect(chartOf(now, null, 'ctr').current).toEqual([0.05, null, 0.05]);
  });

  it('passes the position through and leaves a missing one as a gap', () => {
    expect(chartOf(now, null, 'position').current).toEqual([4.2, null, 5]);
  });

  it('aligns the compared period by index and pads it with gaps when it is shorter', () => {
    expect(chartOf(now, before, 'clicks').previous).toEqual([2, 1, null]);
  });

  it('cuts a compared period that is longer than the current one', () => {
    const long = [...before, point('2026-09-03', 9, 90, 3), point('2026-09-04', 8, 80, 3)];
    expect(chartOf(now, long, 'clicks').previous).toEqual([2, 1, 9]);
  });

  it('has no compared series without a comparison', () => {
    expect(chartOf(now, null, 'clicks').previous).toBeNull();
  });

  it('has no compared series for the empty list the API sends when nothing is compared', () => {
    expect(chartOf(now, [], 'clicks').previous).toBeNull();
  });

  it('is empty for an empty period', () => {
    expect(chartOf([], null, 'clicks')).toEqual({
      categories: [],
      current: [],
      fresh: null,
      freshJoinsAt: null,
      previous: null,
    });
  });
});

const fresh = (date: string, clicks: number, impressions: number, position: number | null): SeriesPoint => ({
  ...point(date, clicks, impressions, position),
  provisional: true,
});

describe('chartOf with fresh days', () => {
  const series = [point('2026-11-20', 5, 100, 4), point('2026-11-21', 6, 100, 4), fresh('2026-11-22', 9, 100, 4)];

  it('keeps fresh days out of the current line and gives them their own, joined to the last final day', () => {
    const lines = chartOf(series, null, 'clicks');
    expect(lines.categories).toEqual(['2026-11-20', '2026-11-21', '2026-11-22']);
    expect(lines.current).toEqual([5, 6, null]);
    expect(lines.fresh).toEqual([null, 6, 9]);
  });

  it('says where the fresh line joins the final one, so the joining day is not counted as fresh', () => {
    expect(chartOf(series, null, 'clicks').freshJoinsAt).toBe(1);
    expect(chartOf(now, null, 'clicks').freshJoinsAt).toBeNull();
  });

  it('has only the fresh line, with no join, when every day is fresh', () => {
    const lines = chartOf([fresh('2026-11-21', 6, 100, 4), fresh('2026-11-22', 9, 100, 4)], null, 'clicks');
    expect(lines.current).toEqual([null, null]);
    expect(lines.fresh).toEqual([6, 9]);
    expect(lines.freshJoinsAt).toBeNull();
  });

  it('joins at a final day without a value, so the fresh line starts as a gap', () => {
    const lines = chartOf([point('2026-11-21', 0, 0, null), fresh('2026-11-22', 9, 100, 4)], null, 'position');
    expect(lines.current).toEqual([null, null]);
    expect(lines.fresh).toEqual([null, 4]);
    expect(lines.freshJoinsAt).toBe(0);
  });

  it('joins at a final day of zero clicks with the zero, not a gap', () => {
    const lines = chartOf([point('2026-11-21', 0, 50, 4), fresh('2026-11-22', 9, 100, 4)], null, 'clicks');
    expect(lines.current).toEqual([0, null]);
    expect(lines.fresh).toEqual([0, 9]);
  });

  it('has no fresh line without a fresh day', () => {
    expect(chartOf(now, before, 'clicks').fresh).toBeNull();
  });

  it('lines the compared period up with the final days only', () => {
    const compared = [point('2026-11-13', 1, 10, 4), point('2026-11-14', 2, 10, 4), point('2026-11-15', 3, 10, 4)];
    expect(chartOf(series, compared, 'clicks').previous).toEqual([1, 2, null]);
  });
});
