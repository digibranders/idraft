import { describe, expect, it } from 'vitest';

import type { MapNode } from './map-graph';
import { matchesSearch, normaliseSearch, suggestions } from './map-search';

const host = 'eventussecurity.com';

describe('normaliseSearch', () => {
  it('turns a pasted address into its path, whatever surrounds it', () => {
    expect(normaliseSearch('https://eventussecurity.com/managed-soc-service/', host)).toEqual({
      text: '/managed-soc-service',
      address: true,
    });
    expect(normaliseSearch('https://www.eventussecurity.com/cybersecurity/soc/siem?utm=x#top', host)).toEqual({
      text: '/cybersecurity/soc/siem',
      address: true,
    });
    expect(normaliseSearch('eventussecurity.com/blog', host)).toEqual({ text: '/blog', address: true });
    expect(normaliseSearch('HTTP://EventusSecurity.com', host)).toEqual({ text: '/', address: true });
    expect(normaliseSearch('www.eventussecurity.com', host)).toEqual({ text: '/', address: true });
  });

  it('leaves other text as text', () => {
    expect(normaliseSearch('  soc/siem ', host)).toEqual({ text: 'soc/siem', address: false });
    expect(normaliseSearch('/managed-soc-service', host)).toEqual({ text: '/managed-soc-service', address: false });
    expect(normaliseSearch('soc.html', host)).toEqual({ text: 'soc.html', address: false });
    expect(normaliseSearch('', host)).toEqual({ text: '', address: false });
    expect(normaliseSearch('eventussecurity.company', host).address).toBe(false);
  });

  it('works with no host known', () => {
    expect(normaliseSearch('blog', '')).toEqual({ text: 'blog', address: false });
    expect(normaliseSearch('https://x.com/blog/', '')).toEqual({ text: '/blog', address: true });
  });
});

const page = (id: string, path: string, title: string, linksIn = 0, linksOut = 0): MapNode => ({
  id,
  path,
  title,
  tierId: null,
  tierPosition: null,
  linksIn,
  linksOut,
  degree: linksIn + linksOut,
  sitewideFrom: 0,
  name: '',
  section: '',
});
const pages = [
  page('1', '/', 'Home'),
  page('2', '/soc', 'Managed SOC', 5),
  page('3', '/soc/siem', 'SIEM', 1),
  page('4', '/blog/what-is-soc', 'What a SOC is', 9),
  page('5', '/about', 'The SOC team', 2),
  page('6', '/contact', 'Contact'),
];

describe('matchesSearch', () => {
  it('matches an address exactly and other text by path or title', () => {
    const exact = normaliseSearch('https://eventussecurity.com/soc/', host);
    expect(pages.filter((p) => matchesSearch(p, exact)).map((p) => p.id)).toEqual(['2']);
    const loose = normaliseSearch('SOC', host);
    expect(pages.filter((p) => matchesSearch(p, loose)).map((p) => p.id)).toEqual(['2', '3', '4', '5']);
    expect(pages.every((p) => matchesSearch(p, normaliseSearch('', host)))).toBe(true);
  });
});

describe('suggestions', () => {
  it('orders exact, starts with, contains, title, and offers at most seven', () => {
    const list = suggestions(pages, '/soc', host);
    expect(list.map((s) => s.id)).toEqual(['2', '3']);
    expect(list[0]?.exact).toBe(true);
    expect(suggestions(pages, 'soc', host).map((s) => s.id)).toEqual(['4', '2', '3', '5']);
    const many = Array.from({ length: 20 }, (_, i) => page(`m${i}`, `/m${i}`, ''));
    expect(suggestions(many, 'm', host)).toHaveLength(7);
  });

  it('offers one page for a pasted address, and none for nothing', () => {
    expect(suggestions(pages, 'https://www.eventussecurity.com/about/?x=1', host).map((s) => s.id)).toEqual(['5']);
    expect(suggestions(pages, '   ', host)).toEqual([]);
    expect(suggestions(pages, 'zzz', host)).toEqual([]);
  });
});
