import { describe, expect, it } from 'vitest';

import { linkGraphFixture } from '@/mocks/fixtures/link-graph';

import { clusterLayout, focusLayout, focusReach, stepMotion, type MotionPoint } from './map-cluster';
import { toMapGraph } from './map-graph';

const graph = toMapGraph(linkGraphFixture('r', ['t1', 't2', 't3', 't4'], true), []);
const nodes = graph.nodes.map((node) => ({ id: node.id, in: node.linksIn, out: node.linksOut }));
const groupOf = (id: string): string => graph.byId.get(id)?.section ?? '';

const point = (x: number, y: number, tx: number, ty: number): MotionPoint => ({ x, y, vx: 0, vy: 0, tx, ty });
const key = ([x, y]: readonly [number, number]): string => `${x.toFixed(2)},${y.toFixed(2)}`;

describe('clusterLayout', () => {
  const first = clusterLayout(nodes, groupOf);

  it('gives every page a home of its own inside its group, the same on every run', () => {
    expect(first.homes.size).toBe(nodes.length);
    expect(new Set([...first.homes.values()].map(key)).size).toBe(nodes.length);
    expect([...clusterLayout(nodes, groupOf).homes]).toEqual([...first.homes]);
    for (const group of first.groups) {
      for (const id of group.ids) {
        const [x, y] = first.homes.get(id) ?? [Number.NaN, Number.NaN];
        expect(Math.hypot(x - group.x, y - group.y)).toBeLessThanOrEqual(group.radius);
        expect(groupOf(id)).toBe(group.key);
      }
    }
  });

  it('keeps groups apart', () => {
    first.groups.forEach((a, i) => {
      for (const b of first.groups.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.radius + b.radius);
      }
    });
  });

  it('puts the page with the most links of the largest group nearest its middle', () => {
    const big = first.groups[0];
    expect(big).toBeDefined();
    if (big === undefined) return;
    const degree = new Map(nodes.map((node) => [node.id, node.in + node.out]));
    const distance = (id: string): number => {
      const [x, y] = first.homes.get(id) ?? [0, 0];
      return Math.hypot(x - big.x, y - big.y);
    };
    const nearest = [...big.ids].sort((a, b) => distance(a) - distance(b))[0] ?? '';
    expect(degree.get(nearest)).toBe(Math.max(...big.ids.map((id) => degree.get(id) ?? 0)));
  });

  it('handles no pages, one page and one group', () => {
    expect(clusterLayout([], groupOf).groups).toEqual([]);
    const one = clusterLayout([{ id: 'a', in: 0, out: 0 }], () => 'g');
    expect(one.homes.size).toBe(1);
    expect(one.groups).toHaveLength(1);
    const many = clusterLayout(nodes, () => 'g');
    expect(many.groups).toHaveLength(1);
    expect(many.homes.size).toBe(nodes.length);
  });
});

describe('focusLayout', () => {
  it('puts the page in the middle, its sources on the left and its targets on the right', () => {
    const spots = focusLayout('me', ['a', 'b', 'both'], ['c', 'both', 'd', 'e'], { x: 100, y: 50, radius: 200 });

    expect(spots.get('me')).toEqual([100, 50]);
    for (const id of ['a', 'b']) expect(spots.get(id)?.[0]).toBeLessThan(100);
    for (const id of ['c', 'd', 'e', 'both']) expect(spots.get(id)?.[0]).toBeGreaterThan(100);
    expect(spots.size).toBe(7);
    expect(new Set([...spots.values()].map(key)).size).toBe(7);
  });

  it('still gives sixty neighbours a place each', () => {
    const targets = Array.from({ length: 60 }, (_, i) => `t${i}`);
    const spots = focusLayout('me', [], targets, { x: 0, y: 0, radius: 200 });

    expect(new Set([...spots.values()].map(key)).size).toBe(61);
    expect(focusReach(60)).toBeGreaterThan(focusReach(10));
    expect(focusReach(0)).toBe(1);
  });
});

describe('stepMotion', () => {
  it('brings a released page to its target and to rest, and leaves a held page alone', () => {
    const free = point(120, -80, 0, 0);
    const held = point(40, 40, 0, 0);
    let energy = Number.POSITIVE_INFINITY;
    for (let frame = 0; frame < 240; frame += 1) energy = stepMotion([free, held], 1 / 60, { held });

    expect(Math.hypot(free.x, free.y)).toBeLessThan(0.5);
    expect(energy).toBeLessThan(0.01);
    expect([held.x, held.y]).toEqual([40, 40]);
  });

  it('pushes a resting page aside within the pointer reach, but never the calm page', () => {
    const pushed = point(5, 0, 0, 0);
    for (let frame = 0; frame < 120; frame += 1) stepMotion([pushed], 1 / 60, { pointer: { x: 0, y: 0, radius: 60 } });
    expect(pushed.x).toBeGreaterThan(5);
    expect(pushed.x).toBeLessThan(60);

    const calm = point(5, 0, 0, 0);
    for (let frame = 0; frame < 240; frame += 1) {
      stepMotion([calm], 1 / 60, { pointer: { x: 0, y: 0, radius: 60 }, calm });
    }
    expect(Math.abs(calm.x)).toBeLessThan(0.5);
  });

  it('is not at rest while a page stands still short of its target', () => {
    expect(stepMotion([point(10, 0, 0, 0)], 1 / 60)).toBeGreaterThan(100);
  });

  it('is not thrown off by a pause of seconds', () => {
    const paused = point(300, 0, 0, 0);
    stepMotion([paused], 5);
    expect(Math.abs(paused.x)).toBeLessThanOrEqual(300);
  });
});
