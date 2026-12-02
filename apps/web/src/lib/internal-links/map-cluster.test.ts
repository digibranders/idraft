import { describe, expect, it } from 'vitest';

import { linkGraphFixture } from '@/mocks/fixtures/link-graph';

import { HUB_ROOM, clusterLayout, columnLayout, ringsFor, stepMotion, type MotionPoint } from './map-cluster';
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

describe('ringsFor', () => {
  it('opens a ring only when the one before is full, the first at the hub room', () => {
    expect(ringsFor(0)).toEqual([]);
    expect(ringsFor(3)).toEqual([{ radius: HUB_ROOM, take: 3 }]);
    const rings = ringsFor(100);
    expect(rings[0]?.radius).toBe(HUB_ROOM);
    expect(rings.reduce((sum, ring) => sum + ring.take, 0)).toBe(100);
    expect(rings.slice(0, -1).every((ring, i) => ring.take >= 6 && (rings[i + 1]?.radius ?? 0) > ring.radius)).toBe(
      true,
    );
  });
});

describe('clusterLayout on rings', () => {
  const first = clusterLayout(nodes, groupOf);

  it('stands the most linked page of the largest group on the innermost ring and keeps the hub room clear', () => {
    const big = first.groups[0];
    expect(big).toBeDefined();
    if (big === undefined) return;
    const degree = new Map(nodes.map((node) => [node.id, node.in + node.out]));
    const top = [...big.ids].sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0))[0] ?? '';
    const [x, y] = first.homes.get(top) ?? [0, 0];
    expect(Math.hypot(x - big.x, y - big.y)).toBeCloseTo(HUB_ROOM, 6);
    for (const group of first.groups) {
      for (const id of group.ids) {
        const [px, py] = first.homes.get(id) ?? [0, 0];
        expect(Math.hypot(px - group.x, py - group.y)).toBeGreaterThanOrEqual(HUB_ROOM - 1e-6);
      }
    }
  });

  it('gives a graph of a few hundred pages a distinct home to each', () => {
    const many = Array.from({ length: 387 }, (_, i) => ({ id: `p${i}`, in: i % 7, out: i % 3 }));
    const laid = clusterLayout(many, (id) => (Number(id.slice(1)) % 4 === 0 ? 'a' : 'b'));
    expect(new Set([...laid.homes.values()].map(key)).size).toBe(387);
    expect([...laid.homes.values()].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  });
});

describe('columnLayout', () => {
  const rank = (id: string): number => ({ a: 5, b: 9, both: 1, c: 2, d: 8, e: 3 })[id] ?? 0;
  const place = { x: 100, y: 50, gap: 200, limit: 12, rank };

  it('puts the page in the middle, its sources on the left and its targets on the right, most linked first', () => {
    const { spots, chips } = columnLayout('me', ['a', 'b', 'both'], ['c', 'both', 'd', 'e'], place);

    expect(spots.get('me')).toEqual([100, 50]);
    for (const id of ['a', 'b']) expect(spots.get(id)?.[0]).toBeLessThan(100);
    for (const id of ['c', 'd', 'e', 'both']) expect(spots.get(id)?.[0]).toBeGreaterThan(100);
    expect(spots.size).toBe(7);
    expect(chips).toEqual([]);
    expect(new Set([...spots.values()].map(key)).size).toBe(7);
    expect(spots.get('b')?.[1]).toBeLessThan(spots.get('a')?.[1] ?? 0);
    expect(spots.get('d')?.[1]).toBeLessThan(spots.get('e')?.[1] ?? 0);
    expect(spots.get('e')?.[1]).toBeLessThan(spots.get('c')?.[1] ?? 0);
    const rows = ['a', 'b'].map((id) => spots.get(id)?.[1] ?? 0).sort((m, n) => m - n);
    expect((rows[1] ?? 0) - (rows[0] ?? 0)).toBeGreaterThanOrEqual(28);
  });

  it('spreads the rows out and packs them in with its scale', () => {
    const rowsAt = (scale: number): number[] => {
      const { spots } = columnLayout('me', [], ['a', 'b', 'c'], {
        x: 0,
        y: 0,
        gap: 200,
        limit: 12,
        rank: () => 0,
        scale,
      });
      return ['a', 'b', 'c'].map((id) => spots.get(id)?.[1] ?? 0);
    };
    const pitch = (rows: number[]): number => (rows[1] ?? 0) - (rows[0] ?? 0);
    expect(pitch(rowsAt(2))).toBeCloseTo(pitch(rowsAt(1)) * 2);
    expect(pitch(rowsAt(0.5))).toBeCloseTo(pitch(rowsAt(1)) / 2);
  });

  it('shows the limit on each side, counts the rest in a chip and keeps every shown page apart', () => {
    const left = Array.from({ length: 91 }, (_, i) => `s${i}`);
    const right = Array.from({ length: 18 }, (_, i) => `t${i}`);
    const many = columnLayout('me', left, right, { x: 0, y: 0, gap: 200, limit: 12, rank: () => 0 });

    expect(many.spots.size).toBe(25);
    expect(many.chips.map((chip) => [chip.side, chip.count])).toEqual([
      ['left', 79],
      ['right', 6],
    ]);
    expect(new Set([...many.spots.values()].map(key)).size).toBe(25);
  });

  it('gives the selected page a place with no neighbours and with a limit of zero', () => {
    expect(columnLayout('me', [], [], { ...place, x: 1, y: 2 }).spots.size).toBe(1);
    expect(columnLayout('me', ['a'], [], { ...place, limit: 0 }).spots.size).toBe(2);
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
