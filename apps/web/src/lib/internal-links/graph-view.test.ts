import { describe, expect, it } from 'vitest';

import { sectionTree } from './graph-tree';
import {
  TREE_FOLD,
  bigBranches,
  isNightGraph,
  isPattern,
  linkIndex,
  overlayLight,
  parseMapView,
  scopeFor,
} from './graph-view';

const pages = [
  { id: 'h', path: '/' },
  { id: 'a', path: '/blog' },
  { id: 'b', path: '/blog/one' },
  { id: 'c', path: '/blog/two' },
  { id: 'd', path: '/about' },
];
const tree = sectionTree({ pages, home: 'h' });
const index = linkIndex(
  pages.map((page) => page.id),
  [
    { from: 'd', to: 'b' },
    { from: 'd', to: 'c' },
    { from: 'b', to: 'c' },
    { from: 'b', to: 'h' },
    { from: 'b', to: 'b' },
    { from: 'x', to: 'b' },
  ],
);
const all = new Set(pages.map((page) => page.id));

describe('parseMapView', () => {
  it('reads a view and nothing else', () => {
    expect(parseMapView('hubs')).toBe('hubs');
    expect(parseMapView('3d')).toBe('3d');
    expect(parseMapView('chart')).toBeNull();
    expect(parseMapView(null)).toBeNull();
  });
});

describe('linkIndex', () => {
  it('lists each pair once and leaves out a link to itself or to a page not on the map', () => {
    expect([...(index.linksIn.get('b') ?? [])]).toEqual(['d']);
    expect([...(index.linksOut.get('b') ?? [])]).toEqual(['c', 'h']);
  });
});

describe('overlayLight', () => {
  it('lights the links into one page', () => {
    const light = overlayLight(tree, all, index, { id: 'c', dir: 'in', branch: false });
    expect(light.pairs).toEqual([
      ['d', 'c'],
      ['b', 'c'],
    ]);
    expect(light.others).toBe(2);
    expect([...light.lit].sort()).toEqual(['b', 'c', 'd']);
  });

  it('lights the links that leave a branch, not the ones inside it', () => {
    const light = overlayLight(tree, all, index, { id: 'a', dir: 'out', branch: true });
    expect(light.pairs).toEqual([['b', 'h']]);
    expect(light.inside.has('c')).toBe(true);
  });

  it('counts only pages in view', () => {
    const light = overlayLight(tree, new Set(['h', 'a', 'b', 'c']), index, { id: 'c', dir: 'in', branch: false });
    expect(light.pairs).toEqual([['b', 'c']]);
  });
});

describe('scopeFor', () => {
  it('opens the folds above the selected page and shows the levels down to it', () => {
    const scope = scopeFor(tree, { root: null, collapsed: new Set(['a', 'c']), level: 1 }, 'b');
    expect(scope.collapsed.has('a')).toBe(false);
    expect(scope.collapsed.has('c')).toBe(true);
    expect(scope.level).toBe(2);
  });

  it('shows the whole site when the selected page is outside the branch in view', () => {
    expect(scopeFor(tree, { root: 'a', collapsed: new Set(), level: 0 }, 'd').root).toBeNull();
    expect(scopeFor(tree, { root: 'a', collapsed: new Set(), level: 0 }, 'b').root).toBe('a');
  });

  it('keeps a branch shown alone open and reads level 0 as every level', () => {
    const scope = scopeFor(tree, { root: 'a', collapsed: new Set(['a']), level: 0 }, null);
    expect(scope.collapsed.has('a')).toBe(false);
    expect(scope.level).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('bigBranches', () => {
  it('folds a page with many pages under it, never the root', () => {
    const many = [
      { id: 'h', path: '/' },
      { id: 'a', path: '/blog' },
      ...Array.from({ length: TREE_FOLD + 1 }, (_, i) => ({ id: `p${String(i)}`, path: `/blog/${String(i)}` })),
      ...Array.from({ length: TREE_FOLD + 1 }, (_, i) => ({ id: `t${String(i)}`, path: `/t${String(i)}` })),
    ];
    expect([...bigBranches(sectionTree({ pages: many, home: 'h' }))]).toEqual(['a']);
  });
});

describe('small rules', () => {
  it('draws 3D on a night canvas unless told to follow the theme', () => {
    expect(isNightGraph('auto', '3d')).toBe(true);
    expect(isNightGraph('auto', 'diagram')).toBe(false);
    expect(isNightGraph('theme', '3d')).toBe(false);
    expect(isNightGraph('night', 'tree')).toBe(true);
  });

  it('tells a pattern from a broken one', () => {
    expect(isPattern('/blog/|\\?page=')).toBe(true);
    expect(isPattern('')).toBe(true);
    expect(isPattern('(')).toBe(false);
  });
});
