export type Arrow = 'left' | 'right' | 'up' | 'down';

export interface Place {
  id: string;
  x: number;
  y: number;
}

const AXIS: Readonly<Record<Arrow, readonly [number, number]>> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

/**
 * The page an arrow key goes to: of the candidates lying in that direction, the one nearest, with a sideways miss
 * counting double so a page straight ahead beats a nearer one at the edge of the cone. Null when none lies that way.
 */
export function nearestInDirection(from: Place, candidates: readonly Place[], arrow: Arrow): string | null {
  const [ax, ay] = AXIS[arrow];
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const place of candidates) {
    if (place.id === from.id) continue;
    const dx = place.x - from.x;
    const dy = place.y - from.y;
    const along = dx * ax + dy * ay;
    const across = Math.abs(dx * ay - dy * ax);
    // Outside a quarter turn centred on the arrow is not "that way"
    if (along <= 0 || across > along) continue;
    const score = along + 2 * across;
    if (score < bestScore || (score === bestScore && best !== null && place.id < best)) {
      best = place.id;
      bestScore = score;
    }
  }
  return best;
}
