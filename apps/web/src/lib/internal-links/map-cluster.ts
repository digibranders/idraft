/**
 * Link map, canvas style (plan 12): the part with no drawing. `clusterLayout` gives every page a home inside the
 * cloud of its group, `focusLayout` places a selected page with the pages it links with, `stepMotion` moves the
 * pages towards where they belong.
 *
 * Rules:
 * - A page is placed by its group (tier or section), never by a link, so a line on the map is always a link.
 * - The layout is the same every time for the same crawl: no random start.
 * - Pages have a home. Whatever moves them (a drag, the pointer), they come back to it.
 */

/** The sunflower angle: every next page lands in the widest gap left by the ones before it. */
const GOLDEN_ANGLE = 2.399963;
/** Room of one page inside its group. */
const SPACING = 22;
/** Keeps the first page of a group a step off its very middle, so the spiral opens evenly. */
const CORE = 1;
const GROUP_GAP = 64;
/** A wide canvas gets a wide map: groups are laid along an ellipse this much wider than tall. */
const STRETCH = 1.55;

export type Spot = readonly [number, number];

export interface ClusterNode {
  id: string;
  /** Links in and links out among the pages on the map. */
  in: number;
  out: number;
}

export interface ClusterGroup {
  key: string;
  x: number;
  y: number;
  radius: number;
  /** The pages of the group, the one with the most links first. */
  ids: string[];
}

export interface ClusterResult {
  homes: Map<string, Spot>;
  groups: ClusterGroup[];
}

/**
 * Groups are discs: the pages of a group spiral out from its middle, the page with the most links first. The
 * biggest group sits in the middle of the map and the others take the nearest free place around it.
 */
export function clusterLayout(nodes: readonly ClusterNode[], groupOf: (id: string) => string): ClusterResult {
  const byGroup = new Map<string, ClusterNode[]>();
  for (const node of nodes) {
    const key = groupOf(node.id);
    const list = byGroup.get(key);
    if (list === undefined) byGroup.set(key, [node]);
    else list.push(node);
  }
  const groups: ClusterGroup[] = [...byGroup.entries()]
    .map(([key, members]) => ({
      key,
      x: 0,
      y: 0,
      radius: SPACING * Math.sqrt(members.length + CORE) + SPACING / 2,
      ids: [...members]
        .sort((a, b) => b.in + b.out - (a.in + a.out) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((node) => node.id),
    }))
    .sort((a, b) => b.ids.length - a.ids.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const placed: ClusterGroup[] = [];
  for (const group of groups) {
    // Walk outwards along a spiral until the group touches no group placed before it
    for (let turn = 0; ; turn += 0.2) {
      const reach = placed.length === 0 ? 0 : 9 * turn;
      const x = reach * Math.cos(turn) * STRETCH;
      const y = reach * Math.sin(turn);
      if (placed.every((other) => Math.hypot(x - other.x, y - other.y) >= group.radius + other.radius + GROUP_GAP)) {
        group.x = x;
        group.y = y;
        break;
      }
    }
    placed.push(group);
  }

  const homes = new Map<string, Spot>();
  for (const group of groups) {
    group.ids.forEach((id, i) => {
      const reach = SPACING * Math.sqrt(i + CORE);
      homes.set(id, [group.x + reach * Math.cos(i * GOLDEN_ANGLE), group.y + reach * Math.sin(i * GOLDEN_ANGLE)]);
    });
  }
  return { homes, groups };
}

/** Pages on one arc before a second ring opens behind it. */
const PER_RING = 12;
const RING_STEP = 0.42;
/** Half of the angle an arc spans, in radians: the arcs leave the top and the bottom free. */
const ARC = 1.15;

/** How far the outermost ring of a fan of `count` pages reaches, in radii of the first ring. */
export const focusReach = (count: number): number => 1 + RING_STEP * Math.max(0, Math.ceil(count / PER_RING) - 1);

/**
 * The selected page in the middle. Pages that link to it fan out on the left, pages it links to on the right, so
 * the direction of a link reads from where the page stands. A page that does both stands on the right.
 */
export function focusLayout(
  selected: string,
  sources: Iterable<string>,
  targets: Iterable<string>,
  place: { x: number; y: number; radius: number },
): Map<string, Spot> {
  const { x, y, radius } = place;
  const right = [...new Set(targets)];
  const taken = new Set(right);
  const left = [...new Set(sources)].filter((id) => !taken.has(id));
  const spots = new Map<string, Spot>([[selected, [x, y]]]);
  const fan = (ids: readonly string[], middle: number): void => {
    const rings = Math.ceil(ids.length / PER_RING);
    ids.forEach((id, i) => {
      const angle = middle + ARC * ((2 * i + 1) / ids.length - 1);
      const reach = radius * (1 + RING_STEP * (i % rings));
      spots.set(id, [x + reach * Math.cos(angle), y + reach * Math.sin(angle)]);
    });
  };
  fan(left, Math.PI);
  fan(right, 0);
  return spots;
}

/** How hard a page is pulled to its target and how fast it loses speed: a little springy, never bouncy. */
const PULL = 38;
const SLOW = 9;
/** How hard the pointer pushes a page at its very tip; the push fades to nothing at the edge of its reach. */
const PUSH = 900;
/** A hidden tab can hand over seconds at once: a step never covers more than this. */
const MAX_STEP = 1 / 30;

export interface MotionPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
}

export interface MotionForces {
  pointer?: { x: number; y: number; radius: number; push?: number } | null;
  held?: MotionPoint | null;
  calm?: MotionPoint | null;
}

/**
 * Moves every page one step towards its target (`tx`, `ty`), in place. The pointer pushes pages within its reach
 * aside, except the calm page (the one pointed at, so it can be clicked). The held page is left alone: the hand
 * that drags it places it. Returns the most energy left in any page (its speed and its way to go, as a spring
 * holds them), so the caller knows when the map has come to rest: a page that stands still but short of its
 * target is not at rest.
 */
export function stepMotion(
  points: readonly MotionPoint[],
  seconds: number,
  { pointer = null, held = null, calm = null }: MotionForces = {},
): number {
  const dt = Math.min(seconds, MAX_STEP);
  let energy = 0;
  for (const point of points) {
    if (point === held) continue;
    let ax = PULL * (point.tx - point.x) - SLOW * point.vx;
    let ay = PULL * (point.ty - point.y) - SLOW * point.vy;
    if (pointer !== null && point !== calm) {
      const ox = point.x - pointer.x;
      const oy = point.y - pointer.y;
      const distance = Math.hypot(ox, oy);
      if (distance < pointer.radius) {
        const push = (pointer.push ?? PUSH) * (1 - distance / pointer.radius);
        // A page right under the pointer has no direction of its own: it gives way to the right
        ax += distance > 0.01 ? (ox / distance) * push : push;
        ay += distance > 0.01 ? (oy / distance) * push : 0;
      }
    }
    point.vx += ax * dt;
    point.vy += ay * dt;
    point.x += point.vx * dt;
    point.y += point.vy * dt;
    energy = Math.max(
      energy,
      point.vx ** 2 + point.vy ** 2 + PULL * ((point.tx - point.x) ** 2 + (point.ty - point.y) ** 2),
    );
  }
  return energy;
}
