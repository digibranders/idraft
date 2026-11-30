export type Pt = readonly [number, number];

export interface Cloud {
  x: number;
  y: number;
  /** Radius in the same unit as the points. */
  radius: number;
}

/** How far along the way to the facing edge of its cloud each end of a link is drawn out before it turns. */
const PULL = 0.85;

/**
 * The two control points of the curve of a link between pages of two different groups. Each end is drawn towards
 * the edge of its own cloud that faces the other, so the links between the same two clouds leave together, cross
 * the gap as one fan and spread again on the far side. Two points in one place (no direction) give a straight line.
 */
export function bundleControls(a: Pt, b: Pt, from: Cloud, to: Cloud, pull: number = PULL): readonly [Pt, Pt] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return [a, b];
  const ux = dx / length;
  const uy = dy / length;
  const gate = (cloud: Cloud, sign: number): Pt => [
    cloud.x + sign * ux * cloud.radius,
    cloud.y + sign * uy * cloud.radius,
  ];
  const near = gate(from, 1);
  const far = gate(to, -1);
  return [
    [a[0] + (near[0] - a[0]) * pull, a[1] + (near[1] - a[1]) * pull],
    [b[0] + (far[0] - b[0]) * pull, b[1] + (far[1] - b[1]) * pull],
  ];
}
