import { describe, expect, it } from 'vitest';

import { bundleControls } from './map-bundle';

const left = { x: 0, y: 0, radius: 50 };
const right = { x: 400, y: 0, radius: 50 };

describe('bundleControls', () => {
  it('draws both ends towards the facing edges of their clouds', () => {
    const [c1, c2] = bundleControls([-20, 30], [420, -30], left, right);
    expect(c1[0]).toBeGreaterThan(30);
    expect(c2[0]).toBeLessThan(370);
  });

  it('brings links between the same two clouds closer together mid way than at their ends', () => {
    const mid = (a: readonly [number, number], b: readonly [number, number]): number => {
      const [c1, c2] = bundleControls(a, b, left, right);
      return (a[1] + 3 * c1[1] + 3 * c2[1] + b[1]) / 8;
    };
    const spreadEnds = Math.abs(-40 - 40);
    const spreadMid = Math.abs(mid([-10, -40], [410, -40]) - mid([10, 40], [390, 40]));
    expect(spreadMid).toBeLessThan(spreadEnds / 2);
  });

  it('is a straight line when the clouds share a place', () => {
    const a: readonly [number, number] = [1, 2];
    const b: readonly [number, number] = [5, 6];
    expect(bundleControls(a, b, left, left)).toEqual([a, b]);
  });
});
