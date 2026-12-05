import { describe, expect, it } from 'vitest';

import { parseGroup } from './traffic-period';

describe('parseGroup', () => {
  it('keeps the three groupings and falls back to channel', () => {
    expect(parseGroup('source')).toBe('source');
    expect(parseGroup('landing_page')).toBe('landing_page');
    expect(parseGroup('x')).toBe('channel');
    expect(parseGroup(null)).toBe('channel');
  });
});
