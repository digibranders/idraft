import { describe, expect, it } from 'vitest';

import { SORTS } from './sorts';
import { parseFanout, writeFanout, type FanoutState } from './state';

const DEFAULTS: FanoutState = { search: '', sort: null, own: null, level: 'domain', role: null };

describe('the Fan-out queries address', () => {
  it('reads the defaults from an empty address and writes none of them', () => {
    expect(parseFanout({}, SORTS.queries)).toEqual(DEFAULTS);
    expect(writeFanout(DEFAULTS)).toEqual({ q: null, sort: null, own: null, level: null, role: null });
  });

  it('round trips every key', () => {
    const state: FanoutState = {
      search: 'security audit',
      sort: '-prompts',
      own: 'retrieved',
      level: 'page',
      role: 'own',
    };
    const written = writeFanout(state);
    expect(written).toEqual({ q: 'security audit', sort: '-prompts', own: 'retrieved', level: 'page', role: 'own' });
    expect(parseFanout(written, SORTS.queries)).toEqual({ ...state, sort: '-prompts' });
  });

  it('reads the Pages filter that keeps what was never cited', () => {
    expect(parseFanout({ role: 'never-cited' }, SORTS.pages).role).toBe('never-cited');
  });

  it('trims and cuts the search, and writes an empty one as no key', () => {
    expect(parseFanout({ q: `  ${'a'.repeat(300)} ` }, []).search).toBe('a'.repeat(200));
    expect(writeFanout({ ...DEFAULTS, search: '   ' }).q).toBeNull();
  });

  it('falls back, never throws, on a value that does not read', () => {
    expect(parseFanout({ sort: 'bogus', own: 'maybe', level: 'site', role: 'rival' }, SORTS.queries)).toEqual(DEFAULTS);
    expect(parseFanout({ sort: '-nope' }, SORTS.prompts).sort).toBeNull();
  });

  it('takes the sorts of the tab in view and no others', () => {
    expect(parseFanout({ sort: '-observations' }, SORTS.queries).sort).toBe('-observations');
    expect(parseFanout({ sort: '-observations' }, SORTS.prompts).sort).toBeNull();
    expect(parseFanout({ sort: 'name' }, SORTS.pages).sort).toBe('name');
    expect(SORTS.overview).toEqual([]);
  });

  it('leaves the drawer keys out of what it writes', () => {
    expect(writeFanout(DEFAULTS)).not.toHaveProperty('inspect');
    expect(writeFanout(DEFAULTS)).not.toHaveProperty('itab');
  });
});
