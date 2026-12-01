import { describe, expect, it } from 'vitest';

import { parseDays, parseGroup, periodRange } from './traffic-period';

describe('parseDays', () => {
  it('keeps the periods the page offers and falls back to 28', () => {
    expect(parseDays('7')).toBe(7);
    expect(parseDays('90')).toBe(90);
    expect(parseDays('28')).toBe(28);
    expect(parseDays('30')).toBe(28);
    expect(parseDays(null)).toBe(28);
    expect(parseDays('abc')).toBe(28);
  });
});

describe('parseGroup', () => {
  it('keeps the three groupings and falls back to channel', () => {
    expect(parseGroup('source')).toBe('source');
    expect(parseGroup('landing_page')).toBe('landing_page');
    expect(parseGroup('x')).toBe('channel');
    expect(parseGroup(null)).toBe('channel');
  });
});

describe('periodRange', () => {
  it('ends on the project day today and covers the days asked for', () => {
    // 23:30 in Los Angeles on 11 November is already 12 November in Berlin
    const now = new Date('2026-11-12T07:30:00Z');
    expect(periodRange(7, 'Europe/Berlin', now)).toEqual({ from: '2026-11-06', to: '2026-11-12' });
    expect(periodRange(28, 'America/Los_Angeles', now)).toEqual({ from: '2026-10-15', to: '2026-11-11' });
  });
});
