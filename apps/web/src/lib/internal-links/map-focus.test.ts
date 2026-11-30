import { describe, expect, it } from 'vitest';

import { focusOf, lensWeights, parseLens, problemCounts, topInIds } from './map-focus';
import { toMapGraph } from './map-graph';
import type { LinkGraph, PageTier } from './types';

const node = (url_id: string, path: string, links_in: number, links_out: number, sitewide_from = 0, title = '') => ({
  url_id,
  path,
  title,
  tier_id: null,
  links_in,
  links_out,
  sitewide_from,
});
const graph = toMapGraph(
  {
    run_id: 'r',
    include_auto: false,
    pages_total: 5,
    truncated: false,
    home_url_id: '1',
    nodes: [
      node('1', '/', 0, 2, 4, 'Managed SOC provider'),
      node('2', '/blog', 1, 1),
      node('3', '/blog/soc-post', 2, 0),
      node('4', '/about', 0, 0),
      node('5', '/contact', 0, 0, 4),
    ],
    edges: [
      { source: '1', target: '2', links: 1 },
      { source: '1', target: '3', links: 1 },
      { source: '2', target: '3', links: 1 },
    ],
  } as LinkGraph,
  [],
);
const host = 'example.com';
const none = { selected: null, query: '', lens: 'none' as const, host };

describe('focusOf', () => {
  it('lights everything when nothing narrows the map', () => {
    expect(focusOf(graph, none)).toMatchObject({ selected: null, lit: null, searching: false });
  });

  it('lights the selected page with the pages that link to it and the pages it links to', () => {
    const focus = focusOf(graph, { ...none, selected: '2', query: 'ignored while a page is selected' });

    expect(focus.selected).toBe('2');
    expect([...focus.sources]).toEqual(['1']);
    expect([...focus.targets]).toEqual(['3']);
    expect([...(focus.lit ?? [])].sort()).toEqual(['1', '2', '3']);
    expect(focus.searching).toBe(false);
  });

  it('ignores a selected page that is not on the map', () => {
    expect(focusOf(graph, { ...none, selected: '99' }).lit).toBeNull();
  });

  it('lights the pages whose address or title contains the search, whatever the case', () => {
    const focus = focusOf(graph, { ...none, query: ' SOC ' });

    expect([...(focus.lit ?? [])].sort()).toEqual(['1', '3']);
    expect(focus.searching).toBe(true);
  });

  it('lights the pages of a highlight, and both rules together', () => {
    expect([...(focusOf(graph, { ...none, lens: 'noIn' }).lit ?? [])].sort()).toEqual(['1', '4', '5']);
    expect([...(focusOf(graph, { ...none, lens: 'deadEnd' }).lit ?? [])]).toEqual(['3']);
    expect([...(focusOf(graph, { ...none, lens: 'sitewide' }).lit ?? [])].sort()).toEqual(['1', '5']);
    expect([...(focusOf(graph, { ...none, lens: 'sitewide', query: 'contact' }).lit ?? [])]).toEqual(['5']);
  });
});

describe('the problem highlights', () => {
  const tiers = [{ tier_id: 't1', position: 1, code: 'T1', name: 'Money' }] as unknown as PageTier[];
  const money = (url_id: string, path: string, links_in: number, links_out: number) => ({
    url_id,
    path,
    title: '',
    tier_id: 't1',
    links_in,
    links_out,
    sitewide_from: 0,
  });
  const small = toMapGraph(
    {
      run_id: 'r',
      include_auto: false,
      pages_total: 5,
      truncated: false,
      home_url_id: null,
      nodes: [
        money('1', '/pay', 2, 1),
        money('2', '/buy', 9, 0),
        money('3', '/alone', 0, 0),
        { ...money('4', '/post', 1, 1), tier_id: 'gone' },
        { ...money('5', '/more', 3, 3), tier_id: null },
      ],
      edges: [],
    } as LinkGraph,
    tiers,
  );

  it('finds pages with no link in or out, and money pages with fewer than five links in', () => {
    expect([...(focusOf(small, { ...none, lens: 'isolated' }).lit ?? [])]).toEqual(['3']);
    expect([...(focusOf(small, { ...none, lens: 'starved' }).lit ?? [])].sort()).toEqual(['1', '3']);
  });

  it('counts each problem for the chips', () => {
    const counts = problemCounts(small);
    expect(counts.get('isolated')).toBe(1);
    expect(counts.get('starved')).toBe(2);
    expect(counts.get('deadEnd')).toBe(1);
    expect(counts.get('noIn')).toBe(1);
  });

  it('finds a pasted address as one page', () => {
    const focus = focusOf(graph, { ...none, query: 'https://www.example.com/blog/' });
    expect([...(focus.lit ?? [])]).toEqual(['2']);
  });
});

describe('parseLens', () => {
  it('reads a known highlight and nothing else', () => {
    expect(parseLens('deadEnd')).toBe('deadEnd');
    expect(parseLens('other')).toBe('none');
    expect(parseLens(null)).toBe('none');
  });
});

describe('the Most links in highlight', () => {
  it('lights the pages with the most links in, never one with none', () => {
    const graph = toMapGraph(
      {
        run_id: 'r',
        include_auto: false,
        pages_total: 3,
        truncated: false,
        home_url_id: null,
        nodes: [
          { url_id: '1', path: '/a', title: null, tier_id: null, links_in: 5, links_out: 0, sitewide_from: 0 },
          { url_id: '2', path: '/b', title: null, tier_id: null, links_in: 1, links_out: 0, sitewide_from: 0 },
          { url_id: '3', path: '/c', title: null, tier_id: null, links_in: 0, links_out: 1, sitewide_from: 0 },
        ],
        edges: [
          { source: '3', target: '1', links: 1 },
          { source: '3', target: '2', links: 1 },
        ],
      },
      [],
    );
    const top = topInIds(graph);
    expect(top.has('1')).toBe(true);
    expect(top.has('3')).toBe(false);
    expect(focusOf(graph, { selected: null, query: '', lens: 'topIn', host }).lit).toEqual(top);
    const weights = lensWeights(graph, 'topIn', top);
    expect(weights?.get('1')).toBeGreaterThan(1);
    expect(weights?.get('3')).toBeLessThan(1);
    expect(lensWeights(graph, 'none', null)).toBeNull();
  });
});
