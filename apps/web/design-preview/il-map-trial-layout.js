/**
 * Internal links, Link map trial: the part with no DOM. `clusterLayout` gives every page a home on a ring
 * around the hub of its group, `columnLayout` places a selected page with the pages it links with, `stepMotion` moves the pages
 * towards where they belong. `il-map-trial-layout.check.mjs` runs all three in Node.
 *
 * Rules of the trial:
 * - A page is placed by its group (tier or section), never by a link, so a line on the map is always a link.
 * - The layout is the same every time for the same crawl: no random start.
 * - Pages have a home. Whatever moves them (a drag, the pointer), they come back to it.
 */

// The angle that keeps the pages of one ring from lining up with the ring before it
const GOLDEN_ANGLE = 2.399963;
// Room of one page on its ring
const SPACING = 22;
// Clear space at the middle of a group for its hub (the folder's name), and the step from one ring to the next
export const HUB_ROOM = 66;
const RING_STEP = 24;
const GROUP_GAP = 64;
// A wide canvas gets a wide map: groups are laid along an ellipse this much wider than tall
const STRETCH = 1.55;

/** The radius of each ring of a group of `count` pages, and how many pages stand on it, innermost first. */
function ringsFor(count) {
  const rings = [];
  let left = count;
  for (let k = 0; left > 0; k += 1) {
    const radius = HUB_ROOM + k * RING_STEP;
    const take = Math.min(left, Math.max(6, Math.floor((2 * Math.PI * radius) / SPACING)));
    rings.push({ radius, take });
    left -= take;
  }
  return rings;
}

/**
 * Every group is a hub with its pages on rings around it, the pages with the most links on the innermost ring. The
 * biggest group sits in the middle of the map and the others take the nearest free place around it.
 *
 * @param {Array<{id: string, in: number, out: number}>} nodes
 * @param {(id: string) => string} groupOf the key of the group a page belongs to
 * @returns {{ homes: Map<string, [number, number]>, groups: Array<{ key: string, x: number, y: number, radius: number, ids: string[] }> }}
 */
export function clusterLayout(nodes, groupOf) {
  const byGroup = new Map();
  nodes.forEach((node) => {
    const key = groupOf(node.id);
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(node);
  });
  const groups = [...byGroup.entries()]
    .map(([key, members]) => {
      const rings = ringsFor(members.length);
      return {
        key,
        x: 0,
        y: 0,
        rings,
        radius: rings[rings.length - 1].radius + SPACING,
        ids: members.sort((m, n) => n.in + n.out - (m.in + m.out) || m.id.localeCompare(n.id)).map((node) => node.id),
      };
    })
    .sort((m, n) => n.ids.length - m.ids.length || m.key.localeCompare(n.key));

  const placed = [];
  groups.forEach((group) => {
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
  });

  const homes = new Map();
  groups.forEach((group) => {
    let at = 0;
    group.rings.forEach((ring, k) => {
      for (let j = 0; j < ring.take; j += 1) {
        const angle = k * GOLDEN_ANGLE + (2 * Math.PI * j) / ring.take;
        homes.set(group.ids[at], [group.x + ring.radius * Math.cos(angle), group.y + ring.radius * Math.sin(angle)]);
        at += 1;
      }
    });
  });
  return { homes, groups };
}

// Two arcs around the selected page: rows are this far apart (pixels)
const ROW = 30;

/**
 * The selected page in the middle, with two arcs around it like brackets: pages that link to it on the left, pages
 * it links to on the right, most linked first, so the direction of a link reads from where the page stands and names
 * never share a row. A page that does both stands on the right. Each side shows at most `limit` pages; the rest are counted in
 * a chip under the column.
 *
 * @param {string} selected
 * @param {Iterable<string>} sources pages that link to the selected page
 * @param {Iterable<string>} targets pages the selected page links to
 * @param {{ x: number, y: number, gap: number, limit: number, rank: (id: string) => number, scale?: number }} place the middle, the
 *   widest distance of an arc from it, the rows an arc may have, and how much a page matters (more first)
 * @returns {{ spots: Map<string, [number, number]>, chips: Array<{ side: 'left' | 'right', count: number, x: number, y: number }> }}
 */
export function columnLayout(selected, sources, targets, { x, y, gap, limit, rank, scale = 1 }) {
  const row = ROW * scale;
  const order = (ids) => [...ids].sort((a, b) => rank(b) - rank(a) || a.localeCompare(b));
  const right = order(new Set(targets));
  const taken = new Set(right);
  const left = order(new Set(sources)).filter((id) => !taken.has(id));
  const spots = new Map([[selected, [x, y]]]);
  const chips = [];
  const column = (ids, side) => {
    const shown = ids.slice(0, Math.max(1, limit));
    const top = y - ((shown.length - 1) * row) / 2;
    const half = (Math.max(shown.length, 2) * row) / 2;
    shown.forEach((id, i) => {
      const dy = top + i * row - y;
      // On an ellipse: the middle of an arc is the farthest from the selected page, its ends curl in towards it
      const across = Math.sqrt(Math.max(0, 1 - (dy / (half * 1.12)) ** 2));
      spots.set(id, [x + side * gap * across, top + i * row]);
    });
    if (ids.length > shown.length) chips.push({ side: side < 0 ? 'left' : 'right', count: ids.length - shown.length, x: x + side * gap, y: top + shown.length * row });
  };
  column(left, -1);
  column(right, 1);
  return { spots, chips };
}

// How hard a page is pulled to its target and how fast it loses speed: a little springy, never bouncy
const PULL = 38;
const SLOW = 9;
// How hard the pointer pushes a page at its very tip; the push fades to nothing at the edge of its reach
const PUSH = 900;
// A hidden tab can hand over seconds at once: a step never covers more than this
const MAX_STEP = 1 / 30;

/**
 * Moves every page one step towards its target (`tx`, `ty`), in place. The pointer pushes pages within its reach
 * aside, except the calm page (the one pointed at, so it can be clicked). The held page is left alone: the hand
 * that drags it places it.
 *
 * @param {Array<{x: number, y: number, vx: number, vy: number, tx: number, ty: number}>} points
 * @param {number} seconds since the step before
 * @param {{ pointer?: { x: number, y: number, radius: number, push?: number } | null, held?: object | null, calm?: object | null }} [forces]
 * @returns {number} the most energy left in any page (its speed and its way to go, as a spring holds them), so the
 *   caller knows when the map has come to rest: a page that stands still but short of its target is not at rest
 */
export function stepMotion(points, seconds, { pointer = null, held = null, calm = null } = {}) {
  const dt = Math.min(seconds, MAX_STEP);
  let energy = 0;
  points.forEach((point) => {
    if (point === held) return;
    let ax = PULL * (point.tx - point.x) - SLOW * point.vx;
    let ay = PULL * (point.ty - point.y) - SLOW * point.vy;
    if (pointer && point !== calm) {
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
    energy = Math.max(energy, point.vx ** 2 + point.vy ** 2 + PULL * ((point.tx - point.x) ** 2 + (point.ty - point.y) ** 2));
  });
  return energy;
}
