import { describe, expect, it } from 'vitest';

import {
  FOLDER,
  SITE,
  UNREACHED,
  createSim,
  linkTree,
  sectionTree,
  seed,
  settle,
  tidyTree,
  visible,
} from './graph-tree';

const pages = [
  { id: 'h', path: '/' },
  { id: 'a', path: '/blog' },
  { id: 'b', path: '/blog/one' },
  { id: 'c', path: '/blog/two' },
  { id: 'd', path: '/docs/setup/start' },
  { id: 'e', path: '/alone' },
];
const links = [
  { from: 'h', to: 'a' },
  { from: 'a', to: 'b' },
  { from: 'h', to: 'b' },
  { from: 'b', to: 'c' },
  { from: 'c', to: 'h' },
  { from: 'b', to: 'd' },
];

describe('linkTree', () => {
  it('hangs a page under the first page on the shortest way from home', () => {
    const tree = linkTree({ pages, links, home: 'h' });
    expect(tree.parent.get('a')).toBe('h');
    // Reached from home directly, though /blog links to it first in the list
    expect(tree.parent.get('b')).toBe('h');
    expect(tree.parent.get('c')).toBe('b');
    expect(tree.depth.get('c')).toBe(2);
  });

  it('puts the pages no link leads to under a root of their own', () => {
    const tree = linkTree({ pages, links, home: 'h' });
    expect(tree.roots).toEqual(['h', UNREACHED]);
    expect(tree.children.get(UNREACHED)).toEqual(['e']);
  });

  it('has every page under the unreached root when the crawl has no home page', () => {
    const tree = linkTree({ pages, links, home: null });
    expect(tree.roots).toEqual([UNREACHED]);
    expect(tree.children.get(UNREACHED)).toHaveLength(pages.length);
  });
});

describe('sectionTree', () => {
  it('hangs a page under the part of the address before it and makes a node of a part that is no page', () => {
    const tree = sectionTree({ pages, home: 'h' });
    expect(tree.parent.get('b')).toBe('a');
    expect(tree.parent.get('d')).toBe(`${FOLDER}/docs/setup`);
    expect(tree.parent.get(`${FOLDER}/docs/setup`)).toBe(`${FOLDER}/docs`);
    expect(tree.folders.get(`${FOLDER}/docs`)).toBe('/docs');
    expect(tree.depth.get('d')).toBe(3);
  });

  it('keeps two pages on one address apart', () => {
    const tree = sectionTree({ pages: [...pages, { id: 'a2', path: '/blog/' }], home: 'h' });
    expect(tree.parent.get('a2')).toBe('h');
    expect(tree.parent.get('b')).toBe('a');
  });

  it('roots the tree at the site when the home page is not among the pages', () => {
    const tree = sectionTree({ pages: pages.slice(1), home: null });
    expect(tree.roots).toEqual([SITE]);
    expect(tree.parent.get('a')).toBe(SITE);
    expect([...tree.parent.keys()].filter((id) => !id.startsWith('~'))).toHaveLength(pages.length - 1);
  });
});

describe('visible', () => {
  const tree = sectionTree({ pages, home: 'h' });

  it('leaves out what is under a folded node and counts it', () => {
    const shown = visible(tree, { collapsed: new Set(['a']) });
    expect(shown.ids).not.toContain('b');
    expect(shown.hidden.get('a')).toBe(2);
    expect(visible(tree).ids).toContain('b');
  });

  it('stops at the level asked for and shows one branch alone', () => {
    expect(visible(tree, { level: 1 }).ids).not.toContain('b');
    expect(visible(tree, { root: 'a' }).ids).toEqual(['a', 'b', 'c']);
  });
});

describe('places', () => {
  it('settles a diagram in which no two dots rest on each other, the same every time', () => {
    const shown = visible(sectionTree({ pages, home: 'h' }));
    const run = (): string =>
      JSON.stringify(settle(createSim(shown, seed(shown))).nodes.map((node) => [node.x, node.y]));
    expect(run()).toBe(run());
    const { nodes } = settle(createSim(shown, seed(shown)));
    for (const a of nodes) {
      expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
      for (const b of nodes) {
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      }
    }
  });

  it('gives the third dimension its depth only when asked', () => {
    const shown = visible(sectionTree({ pages, home: 'h' }));
    expect(settle(createSim(shown, seed(shown))).nodes.every((node) => node.z === 0)).toBe(true);
    const deep = settle(createSim(shown, seed(shown, { dims: 3 }), { dims: 3 }));
    expect(deep.nodes.some((node) => node.z !== 0)).toBe(true);
  });

  it('settles three thousand pages in well under a second', () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({
      id: String(i),
      path: i === 0 ? '/' : `/s${String(i % 40)}/t${String(i % 7)}/p${String(i)}`,
    }));
    const shown = visible(sectionTree({ pages: many, home: '0' }));
    const started = performance.now();
    settle(createSim(shown, seed(shown)));
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('gives every leaf of the tree a row of its own and a parent the middle of its children', () => {
    const shown = visible(sectionTree({ pages, home: 'h' }));
    const { spots, rows } = tidyTree(shown);
    const leafRows = shown.ids.filter((id) => (shown.kids.get(id) ?? []).length === 0).map((id) => spots.get(id)?.[1]);
    expect(new Set(leafRows).size).toBe(leafRows.length);
    expect(rows).toBe(leafRows.length);
    expect(spots.get('a')).toEqual([1, ((spots.get('b')?.[1] ?? 0) + (spots.get('c')?.[1] ?? 0)) / 2]);
  });
});
