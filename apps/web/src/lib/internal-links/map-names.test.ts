import { describe, expect, it } from 'vitest';

import { MAX_NAMES, nameBudget, overlaps } from './map-names';

describe('nameBudget', () => {
  it('is small at 100 percent and grows as the reader zooms in', () => {
    expect(nameBudget(1)).toBeLessThanOrEqual(15);
    expect(nameBudget(2)).toBeGreaterThan(nameBudget(1));
    expect(nameBudget(4)).toBeGreaterThan(nameBudget(2));
  });

  it('keeps a floor when zoomed out and a cap when zoomed in', () => {
    expect(nameBudget(0.3)).toBe(6);
    expect(nameBudget(8)).toBe(MAX_NAMES);
  });
});

describe('overlaps', () => {
  it('is true for boxes that share room and false for boxes that only touch', () => {
    expect(overlaps([0, 0, 10, 10], [5, 5, 15, 15])).toBe(true);
    expect(overlaps([0, 0, 10, 10], [10, 0, 20, 10])).toBe(false);
    expect(overlaps([0, 0, 10, 10], [0, 20, 10, 30])).toBe(false);
  });
});
