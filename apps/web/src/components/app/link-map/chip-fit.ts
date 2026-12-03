/** Two chips whose centres are closer than this (screen pixels) up and down are on the same line. */
const SAME_LINE = 24;
/** Air kept between two chips on the same line. */
const GAP = 8;

export interface ChipSpot {
  x: number;
  y: number;
  label: string;
}

/**
 * The words each chip of a fan can draw without running into the next one on its line: the whole label where it fits,
 * else as many of its leading words as fit with an ellipsis, else its first word (the count). `measure` is the width of
 * a text in the font the chips use, and `pad` the room a chip keeps on each side of its words.
 */
export function fitChipLabels(chips: readonly ChipSpot[], measure: (text: string) => number, pad: number): string[] {
  return chips.map((chip, at) => {
    let room = Number.POSITIVE_INFINITY;
    chips.forEach((other, to) => {
      if (to === at || Math.abs(other.y - chip.y) > SAME_LINE) return;
      // Each of two neighbours gets half of the way between them
      room = Math.min(room, Math.abs(other.x - chip.x) - GAP);
    });
    const words = chip.label.split(' ');
    const wide = (text: string): number => measure(text) + 2 * pad;
    if (wide(chip.label) <= room) return chip.label;
    for (let count = words.length - 1; count >= 1; count -= 1) {
      const cut = `${words.slice(0, count).join(' ')}…`;
      if (wide(cut) <= room) return cut;
    }
    return words[0] ?? chip.label;
  });
}
