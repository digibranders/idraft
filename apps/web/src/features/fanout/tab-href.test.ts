import { describe, expect, it } from 'vitest';

import { tabHref } from './tab-href';
import { FANOUT_TABS, tabPath } from './tabs';

describe('the tabs of the Fan-out queries page', () => {
  it('lists four tabs, the Overview first, each a route below the page', () => {
    expect(FANOUT_TABS).toEqual(['overview', 'queries', 'prompts', 'pages']);
    expect(FANOUT_TABS.map(tabPath)).toEqual(['', '/queries', '/prompts', '/pages']);
  });

  it('keeps the dates and drops the search, the sort, the filters and the drawer', () => {
    const address =
      'win=90d&from=2026-11-01&to=2026-11-28&q=audit&sort=-prompts&own=none&level=page&role=own&inspect=fanout-prompt%3Ap1&itab=answers';
    expect(tabHref('digibranders', 'eventus-security', 'prompts', address)).toBe(
      '/digibranders/eventus-security/ai/fanout/prompts?win=90d&from=2026-11-01&to=2026-11-28',
    );
  });

  it('has no query string when there is nothing to keep, and the Overview is the index', () => {
    expect(tabHref('digibranders', 'eventus-security', 'overview', 'q=a&inspect=fanout-query%3Achatgpt_web%3Ax')).toBe(
      '/digibranders/eventus-security/ai/fanout',
    );
  });
});
