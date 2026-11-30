/** The most names at one time, whatever the zoom. */
export const MAX_NAMES = 300;

/**
 * How many names the map shows at a zoom. A few at 100 percent so a dense cloud stays readable, then more as the
 * reader zooms in: the number grows with the square of the zoom, as the room on screen does.
 */
export function nameBudget(zoom: number): number {
  return Math.min(MAX_NAMES, Math.max(6, Math.round(12 * zoom * zoom)));
}

/** A box as left, top, right, bottom. */
export type Box = readonly [number, number, number, number];

export const overlaps = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
