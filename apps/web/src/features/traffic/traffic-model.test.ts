import { describe, expect, it } from 'vitest';

import { changeOf, engagementRate, pathOf, rateChangeOf } from './traffic-model';
import type { TrafficCounts, TrafficValue } from './types';

const counts = (sessions: number, engaged: number): TrafficCounts => ({
  sessions,
  engaged_sessions: engaged,
  key_events: '0.00',
  revenue: '0.00',
});
const value = (sessions: number, engaged: number, previous: TrafficCounts | null): TrafficValue => ({
  ...counts(sessions, engaged),
  previous,
});

describe('engagementRate', () => {
  it('is engaged visits over visits, and unknown when there are no visits', () => {
    expect(engagementRate(counts(200, 130))).toBe(0.65);
    expect(engagementRate(counts(0, 0))).toBeNull();
  });
});

describe('changeOf', () => {
  it('is the relative change against the previous period', () => {
    expect(changeOf(120, 100)).toEqual({
      value: 0.2,
      unit: 'relative',
      polarity: 'higher_is_better',
      isDetectable: null,
    });
  });

  it('is unknown without a previous period or with none to divide by, never a zero', () => {
    expect(changeOf(120, null)).toBeNull();
    expect(changeOf(120, 0)).toBeNull();
  });
});

describe('rateChangeOf', () => {
  it('is the change of the rate in points', () => {
    const change = rateChangeOf(value(100, 60, counts(100, 50)));
    expect(change?.unit).toBe('points');
    expect(change?.value).toBeCloseTo(0.1, 10);
  });

  it('is unknown when either period has no visits', () => {
    expect(rateChangeOf(value(100, 60, null))).toBeNull();
    expect(rateChangeOf(value(100, 60, counts(0, 0)))).toBeNull();
    expect(rateChangeOf(value(0, 0, counts(10, 5)))).toBeNull();
  });
});

describe('pathOf', () => {
  it('is the path and query of a page address', () => {
    expect(pathOf('https://example.com/pricing')).toBe('/pricing');
    expect(pathOf('https://example.com/blog/a?page=2')).toBe('/blog/a?page=2');
    expect(pathOf('https://example.com')).toBe('/');
  });

  it('keeps what it cannot read as it is', () => {
    expect(pathOf('not an address')).toBe('not an address');
  });
});
