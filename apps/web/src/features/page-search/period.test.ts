import { describe, expect, it } from 'vitest';

import { compareWindow, monthDataStarts, periodParams, periodRange, periodValue } from './period';

describe('period', () => {
  it('opens on Last 30 days when the address says nothing', () => {
    expect(periodValue(null)).toEqual({ kind: 'preset', preset: '30d' });
    expect(periodValue({ kind: 'preset', preset: 'last_month' })).toEqual({ kind: 'preset', preset: 'last_month' });
  });

  it('sends the dates of the period, which end on the last final day', () => {
    expect(periodParams(null, 'previous_period', '2026-11-22', '2026-11-24')).toEqual({
      from: '2026-10-24',
      to: '2026-11-22',
      compare: 'previous_period',
    });
    expect(periodParams({ kind: 'preset', preset: 'this_month' }, 'none', '2026-11-22', '2026-11-24')).toEqual({
      from: '2026-11-01',
      to: '2026-11-22',
      compare: 'none',
    });
    expect(periodParams({ kind: 'preset', preset: 'last_month' }, 'none', '2026-11-22', '2026-11-24')).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
      compare: 'none',
    });
  });

  it('follows the calendar for the months and cuts them at the last final day', () => {
    expect(periodRange({ kind: 'preset', preset: 'last_month' }, '2026-11-29', '2026-12-02')).toEqual({
      from: '2026-11-01',
      to: '2026-11-29',
      days: 29,
    });
  });

  it('has no day for this month before a final day is in it, and says when its data starts', () => {
    expect(periodRange({ kind: 'preset', preset: 'this_month' }, '2026-11-29', '2026-12-02').days).toBe(0);
    expect(monthDataStarts('2026-11-29', '2026-12-02')).toBe('2026-12-01');
    expect(monthDataStarts('2026-12-03', '2026-12-06')).toBe('2026-12-04');
  });

  it('compares a calendar month with the month before and another range with as many days', () => {
    expect(compareWindow('2026-10-01', '2026-10-31', 'previous_period')).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(compareWindow('2026-10-05', '2026-10-11', 'previous_period')).toEqual({
      from: '2026-09-28',
      to: '2026-10-04',
    });
    expect(compareWindow('2026-12-01', '2026-12-05', 'previous_period')).toEqual({
      from: '2026-11-01',
      to: '2026-11-05',
    });
    expect(compareWindow('2028-02-01', '2028-02-29', 'previous_year')).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
    expect(compareWindow('2026-10-01', '2026-10-31', 'none')).toBeNull();
  });

  it('compares January with the December before it', () => {
    expect(compareWindow('2026-01-01', '2026-01-31', 'previous_period')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
  });
});
