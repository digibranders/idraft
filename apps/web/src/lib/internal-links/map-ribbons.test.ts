import { describe, expect, it } from 'vitest';

import { nearRibbon, ribbonBend, ribbonsOf, ribbonWidth } from './map-ribbons';

const g = (key: string): { key: string } => ({ key });
const [x, y, z] = [g('x'), g('y'), g('z')] as [{ key: string }, { key: string }, { key: string }];

describe('ribbonsOf', () => {
  it('counts the links between two groups and each way, and skips links inside a group', () => {
    const ribbons = ribbonsOf([
      [x, y],
      [x, y],
      [y, x],
      [x, x],
      [z, y],
    ]);
    expect(ribbons).toHaveLength(2);
    expect(ribbons[0]).toEqual({ a: x, b: y, n: 3, ab: 2, ba: 1 });
    expect(ribbons[1]).toEqual({ a: y, b: z, n: 1, ab: 0, ba: 1 });
  });

  it('is empty with no links', () => {
    expect(ribbonsOf([])).toEqual([]);
  });
});

describe('ribbonWidth', () => {
  it('grows with the share of the biggest ribbon and never divides by zero', () => {
    expect(ribbonWidth(100, 100)).toBeCloseTo(6.5);
    expect(ribbonWidth(1, 100)).toBeLessThan(ribbonWidth(25, 100));
    expect(Number.isFinite(ribbonWidth(0, 0))).toBe(true);
  });
});

describe('ribbonBend and nearRibbon', () => {
  it('bends alternately and finds the curve by the pointer', () => {
    const a: [number, number] = [0, 0];
    const b: [number, number] = [200, 0];
    const up = ribbonBend(a, b, 0);
    const down = ribbonBend(a, b, 1);
    expect(up[1]).toBeCloseTo(-down[1]);
    expect(up[0]).toBeCloseTo(100);
    expect(nearRibbon([100, up[1] / 2], a, up, b, 4)).toBe(true);
    expect(nearRibbon([100, 80], a, up, b, 4)).toBe(false);
    expect(ribbonBend(a, a, 0).every(Number.isFinite)).toBe(true);
  });

  it('finds a long straight band at any point along it, not only at sample points', () => {
    const a: [number, number] = [0, 0];
    const b: [number, number] = [1200, 0];
    const straight: [number, number] = [600, 0];
    // 25 samples would stand 50 pixels apart: a pointer 25 pixels from the nearest sample, on the band, must still hit
    for (const x of [13, 37, 61, 480, 1011, 1199]) expect(nearRibbon([x, 0], a, straight, b, 4)).toBe(true);
    expect(nearRibbon([300, 9], a, straight, b, 4)).toBe(false);
    expect(nearRibbon([-30, 0], a, straight, b, 4)).toBe(false);
  });
});
