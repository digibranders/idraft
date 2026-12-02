import { describe, expect, it } from 'vitest';

import { linkIndex } from './graph-view';
import { pathRows, ROW_MAX, shortestChain, validChain } from './click-paths';

const IDS = ['home', 'a', 'b', 'c', 'd', 'e'];
// home -> a, b; a -> c, d; b -> d; d -> e; e -> home (a link back never makes a step)
const EDGES = [
  { from: 'home', to: 'a' },
  { from: 'home', to: 'b' },
  { from: 'a', to: 'c' },
  { from: 'a', to: 'd' },
  { from: 'b', to: 'd' },
  { from: 'd', to: 'e' },
  { from: 'e', to: 'home' },
];
const index = linkIndex(IDS, EDGES);
const weight = (id: string): number => IDS.length - IDS.indexOf(id);

describe('shortestChain', () => {
  it('finds the fewest clicks from one page to another, the start page first', () => {
    expect(shortestChain(index, 'home', 'e')).toEqual(['home', 'a', 'd', 'e']);
    expect(shortestChain(index, 'home', 'home')).toEqual(['home']);
  });

  it('is null when the links never lead there', () => {
    expect(shortestChain(linkIndex(IDS, [{ from: 'home', to: 'a' }]), 'home', 'e')).toBeNull();
  });
});

describe('validChain', () => {
  it('is true while every page is linked from the page before it', () => {
    expect(validChain(index, ['home', 'a', 'd'])).toBe(true);
    expect(validChain(index, ['home', 'c'])).toBe(false);
    expect(validChain(index, [])).toBe(false);
  });
});

describe('pathRows', () => {
  it('shows the start page, then the pages each chosen page links to, and the choices after the last one', () => {
    const rows = pathRows({ index, chain: ['home', 'a'], weight });
    expect(rows.map((row) => row.ids)).toEqual([['home'], ['a', 'b'], ['c', 'd']]);
    expect(rows.map((row) => row.picked)).toEqual(['home', 'a', null]);
    expect(rows.map((row) => row.step)).toEqual([0, 1, 2]);
  });

  it('leaves out a page already on the way, so a link back is not a step', () => {
    const rows = pathRows({ index, chain: ['home', 'a', 'd'], weight });
    expect(rows[3]?.ids).toEqual(['e']);
    expect(pathRows({ index, chain: ['home', 'a', 'd', 'e'], weight }).at(-1)?.ids).toEqual([]);
  });

  it('puts the pages with the most weight first', () => {
    const rows = pathRows({ index, chain: ['home'], weight: (id) => (id === 'b' ? 9 : 1) });
    expect(rows[1]?.ids).toEqual(['b', 'a']);
  });

  it('keeps a long row to ROW_MAX pages, the chosen page among them, and counts the rest', () => {
    const many = Array.from({ length: ROW_MAX + 7 }, (_, i) => `p${String(i)}`);
    const big = linkIndex(
      ['home', ...many],
      many.map((to) => ({ from: 'home', to })),
    );
    const last = many.at(-1) ?? '';
    const rows = pathRows({ index: big, chain: ['home', last], weight: () => 1 });
    const row = rows[1];
    expect(row?.ids).toHaveLength(ROW_MAX);
    expect(row?.ids).toContain(last);
    expect(row?.more).toBe(7);
    expect(rows[0]?.more).toBe(0);
  });
});
