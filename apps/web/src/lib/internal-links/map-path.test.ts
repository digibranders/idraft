import { describe, expect, it } from 'vitest';

import { shortestPath } from './map-path';

const edge = (from: string, to: string): { from: string; to: string } => ({ from, to });

describe('shortestPath', () => {
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('a', 'x'), edge('x', 'd'), edge('d', 'a')];

  it('finds the fewest clicks', () => {
    expect(shortestPath(edges, 'a', 'd')).toEqual(['a', 'x', 'd']);
  });

  it('follows links in their direction only', () => {
    expect(shortestPath([edge('a', 'b')], 'b', 'a')).toBeNull();
  });

  it('is one page for the same page', () => {
    expect(shortestPath(edges, 'c', 'c')).toEqual(['c']);
  });

  it('is null when no run of links leads there, or a page is unknown', () => {
    expect(shortestPath(edges, 'a', 'zzz')).toBeNull();
    expect(shortestPath([], 'a', 'b')).toBeNull();
  });

  it('survives a cycle', () => {
    expect(shortestPath([edge('a', 'b'), edge('b', 'a'), edge('b', 'c')], 'a', 'c')).toEqual(['a', 'b', 'c']);
  });
});
