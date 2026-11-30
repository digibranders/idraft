/**
 * Link map at rest (plan 14, R4): the links between two groups are drawn as one ribbon from hub to hub, as wide as
 * their number says, instead of one by one. Pure: counting, width and the curve; the canvas draws them.
 */
export interface Ribbon<G extends { key: string }> {
  /** The group with the smaller key, and the other. */
  a: G;
  b: G;
  /** Links between the two groups, and each way: from `a` to `b`, from `b` to `a`. */
  n: number;
  ab: number;
  ba: number;
}

/** Counts the links that join two different groups, the biggest ribbon first. Links inside a group are not counted. */
export function ribbonsOf<G extends { key: string }>(links: Iterable<readonly [G, G]>): Ribbon<G>[] {
  const found = new Map<string, Ribbon<G>>();
  for (const [from, to] of links) {
    if (from === to || from.key === to.key) continue;
    const first = from.key < to.key;
    const a = first ? from : to;
    const b = first ? to : from;
    const key = `${a.key}\u0000${b.key}`;
    let ribbon = found.get(key);
    if (ribbon === undefined) {
      ribbon = { a, b, n: 0, ab: 0, ba: 0 };
      found.set(key, ribbon);
    }
    ribbon.n += 1;
    if (first) ribbon.ab += 1;
    else ribbon.ba += 1;
  }
  return [...found.values()].sort((m, n) => n.n - m.n || (m.a.key + m.b.key < n.a.key + n.b.key ? -1 : 1));
}

/** Width of a ribbon in pixels: 1.5 for the thinnest, 6.5 for the one with the most links. */
export const ribbonWidth = (n: number, max: number): number => 1.5 + 5 * Math.sqrt(n / Math.max(1, max));

export type Pt = readonly [number, number];

/** The control point of the curve of ribbon number `index` between two hubs: bent a little, alternately each way. */
export function ribbonBend(a: Pt, b: Pt, index: number): Pt {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const bend = length * 0.08 * (index % 2 === 0 ? 1 : -1);
  return [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / length) * bend, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / length) * bend];
}

/** Whether a point is near enough to the curve (a quadratic from `a` through `c` to `b`) to point at the ribbon. */
export function nearRibbon(p: Pt, a: Pt, c: Pt, b: Pt, width: number): boolean {
  const reach = Math.max(7, width / 2 + 4);
  for (let step = 0; step <= 24; step += 1) {
    const along = step / 24;
    const rest = 1 - along;
    const x = rest * rest * a[0] + 2 * rest * along * c[0] + along * along * b[0];
    const y = rest * rest * a[1] + 2 * rest * along * c[1] + along * along * b[1];
    if (Math.hypot(x - p[0], y - p[1]) <= reach) return true;
  }
  return false;
}
