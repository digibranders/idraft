import { describe, expect, it } from 'vitest';

import { parseFootprint, writeFootprint, type FootprintState } from './state';

const OPTIONS = { brands: ['eventussecurity.com', 'cleanstart.com'], sorts: ['answers', 'volume'] };
const DEFAULTS: FootprintState = { brand: null, platform: 'all', owner: 'own', search: '', sort: null };

describe('the Site footprint address', () => {
  it('reads the defaults from an empty address and writes none of them', () => {
    expect(parseFootprint({}, OPTIONS)).toEqual(DEFAULTS);
    expect(writeFootprint(DEFAULTS)).toEqual({
      brand: null,
      platform: null,
      owner: null,
      q: null,
      sort: null,
    });
  });

  it('round trips every key', () => {
    const state: FootprintState = {
      brand: 'cleanstart.com',
      platform: 'chatgpt_web',
      owner: 'cited-with',
      search: 'cyber law',
      sort: '-volume',
    };
    const written = writeFootprint(state, state);
    expect(written).toEqual({
      brand: 'cleanstart.com',
      platform: 'chatgpt_web',
      owner: 'cited-with',
      q: 'cyber law',
      sort: '-volume',
    });
    expect(parseFootprint(written, OPTIONS)).toEqual(state);
  });

  it('reproduces the view from a pasted address', () => {
    expect(
      parseFootprint({ brand: 'Cleanstart.com', platform: 'google_ai_overview', q: ' law ', sort: 'answers' }, OPTIONS),
    ).toEqual({
      brand: 'cleanstart.com',
      platform: 'google_ai_overview',
      owner: 'own',
      search: 'law',
      sort: 'answers',
    });
  });

  it('falls back, never throws, on a value that does not read', () => {
    expect(
      parseFootprint(
        { brand: 'example.org', platform: 'perplexity', owner: 'x', sort: 'bogus', q: 'a'.repeat(300) },
        OPTIONS,
      ),
    ).toEqual({ ...DEFAULTS, search: 'a'.repeat(200) });
    expect(parseFootprint({ sort: '-nope' }, OPTIONS).sort).toBeNull();
  });

  it('keeps a brand as given while the list of brands is not known', () => {
    expect(parseFootprint({ brand: 'cleanstart.com' }, { brands: null, sorts: [] }).brand).toBe('cleanstart.com');
  });

  it('drops the drawer, the search and the sort when the brand changes', () => {
    const before: FootprintState = { ...DEFAULTS, search: 'law', sort: '-volume' };
    expect(writeFootprint({ ...before, brand: 'cleanstart.com' }, before)).toEqual({
      brand: 'cleanstart.com',
      platform: null,
      owner: null,
      q: null,
      sort: null,
      inspect: null,
      itab: null,
    });
  });

  it('keeps the drawer when only the platform changes', () => {
    expect(writeFootprint({ ...DEFAULTS, platform: 'chatgpt_web' }, DEFAULTS)).not.toHaveProperty('inspect');
  });
});
