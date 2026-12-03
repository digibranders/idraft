import { describe, expect, it } from 'vitest';

import { fitChipLabels } from './chip-fit';

// One pixel a character keeps the arithmetic plain
const measure = (text: string): number => text.length;

describe('fitChipLabels', () => {
  it('keeps the whole label of a chip that has its line to itself', () => {
    const [label] = fitChipLabels([{ x: 100, y: 500, label: '+89 less linked: open the list' }], measure, 0);
    expect(label).toBe('+89 less linked: open the list');
  });

  it('keeps both whole labels where the chips are far enough apart', () => {
    const labels = fitChipLabels(
      [
        { x: 100, y: 500, label: '+89 less linked' },
        { x: 400, y: 500, label: '+15 less linked' },
      ],
      measure,
      6,
    );
    expect(labels).toEqual(['+89 less linked', '+15 less linked']);
  });

  it('cuts the words of two chips that would run into each other, keeping the count', () => {
    const labels = fitChipLabels(
      [
        { x: 100, y: 500, label: '+89 less linked: open the list' },
        { x: 130, y: 504, label: '+15 less linked: open the list' },
      ],
      measure,
      6,
    );
    for (const label of labels) {
      expect(label.length + 12).toBeLessThanOrEqual(30 - 8);
      expect(label.startsWith('+')).toBe(true);
    }
  });

  it('falls back to the count alone when not even a word fits', () => {
    const labels = fitChipLabels(
      [
        { x: 100, y: 500, label: '+89 less linked: open the list' },
        { x: 104, y: 500, label: '+15 less linked: open the list' },
      ],
      measure,
      6,
    );
    expect(labels).toEqual(['+89', '+15']);
  });

  it('ignores a chip on another line', () => {
    const labels = fitChipLabels(
      [
        { x: 100, y: 100, label: '+89 less linked' },
        { x: 104, y: 500, label: '+15 less linked' },
      ],
      measure,
      6,
    );
    expect(labels).toEqual(['+89 less linked', '+15 less linked']);
  });
});
