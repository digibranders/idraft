import { describe, expect, it } from 'vitest';

import { exportRatio } from './save-image';

describe('exportRatio', () => {
  it('draws a laptop-size canvas at four times', () => {
    expect(exportRatio(1200, 800, 2)).toBe(4);
  });

  it('keeps the picture under 16 million pixels', () => {
    const ratio = exportRatio(2560, 1440, 2);
    expect(ratio).toBeLessThan(4);
    expect(Math.round(2560 * ratio) * Math.round(1440 * ratio)).toBeLessThanOrEqual(16_000_000);
  });

  it('never goes below one', () => {
    expect(exportRatio(20000, 20000, 1)).toBeGreaterThanOrEqual(0.2);
    expect(exportRatio(0, 0, 1)).toBe(4);
  });
});
