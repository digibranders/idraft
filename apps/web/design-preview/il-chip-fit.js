/**
 * Internal links, the chips under the columns of a fan: the same rules as the app's `chip-fit.ts`. Two chips on one
 * line would run into each other on a narrow canvas, so their words give way: the whole label where it fits, else as
 * many of its leading words as fit with an ellipsis, else its first word (the count).
 */
// Two chips whose centres are closer than this (screen pixels) up and down are on the same line
const SAME_LINE = 24;
// Air kept between two chips on the same line
const GAP = 8;

/**
 * @param {Array<{x: number, y: number, label: string}>} chips
 * @param {(text: string) => number} measure the width of a text in the font the chips use
 * @param {number} pad the room a chip keeps on each side of its words
 * @returns {string[]}
 */
export function fitChipLabels(chips, measure, pad) {
  return chips.map((chip, at) => {
    let room = Number.POSITIVE_INFINITY;
    chips.forEach((other, to) => {
      if (to === at || Math.abs(other.y - chip.y) > SAME_LINE) return;
      room = Math.min(room, Math.abs(other.x - chip.x) - GAP);
    });
    const words = chip.label.split(' ');
    const wide = (text) => measure(text) + 2 * pad;
    if (wide(chip.label) <= room) return chip.label;
    for (let count = words.length - 1; count >= 1; count -= 1) {
      const cut = `${words.slice(0, count).join(' ')}…`;
      if (wide(cut) <= room) return cut;
    }
    return words[0];
  });
}
