/**
 * Link map, the graph views (Diagram, 3D, Tree): the part with no drawing. Two trees over the pages of a crawl
 * and the places of their nodes (mock `il-graph-layout.js`).
 *
 * The two trees:
 * - `sectionTree`: the addresses of the site, part by part. `/blog/post` hangs under `/blog`, which hangs under the
 *   home page. A part of an address that is no page itself is a node too, with an id that starts with `FOLDER`.
 * - `linkTree`: how the links lead from the home page. A page hangs under the page that links to it on the shortest
 *   way from home, so a page is on the tree once however many pages link to it. Pages no link leads to hang under
 *   a root of their own, `UNREACHED`.
 *
 * Places: `seed` fans every branch out around its parent, `createSim` and `tick` let springs and pushes settle that
 * into the diagram (two or three dimensions), `tidyTree` gives the rows and columns of the tree. Nothing is random:
 * the same crawl gives the same picture.
 */

export const UNREACHED = '~unreached';
export const FOLDER = '~f:';
/** The root of the address tree when the crawl has no home page among its pages. */
export const SITE = '~site';

export interface GraphTree {
  roots: string[];
  parent: Map<string, string | null>;
  children: Map<string, string[]>;
  depth: Map<string, number>;
}

export interface SectionTree extends GraphTree {
  /** The address of every node that is no page. */
  folders: Map<string, string>;
}

function build(roots: string[], parent: Map<string, string | null>): GraphTree {
  const children = new Map<string, string[]>([...parent.keys()].map((id) => [id, []]));
  for (const [id, up] of parent) {
    if (up !== null) children.get(up)?.push(id);
  }
  const depth = new Map<string, number>(roots.map((root) => [root, 0]));
  const walk = [...roots];
  for (let at = 0; at < walk.length; at += 1) {
    const id = walk[at] ?? '';
    const steps = depth.get(id) ?? 0;
    for (const child of children.get(id) ?? []) {
      depth.set(child, steps + 1);
      walk.push(child);
    }
  }
  return { roots, parent, children, depth };
}

/**
 * `links` in the order they are given: the first link on the shortest way wins. With no home page every page is
 * under `UNREACHED`.
 */
export function linkTree(input: {
  pages: readonly { id: string }[];
  links: readonly { from: string; to: string }[];
  home: string | null;
}): GraphTree {
  const { pages, links, home } = input;
  const next = new Map<string, string[]>(pages.map((page) => [page.id, []]));
  for (const link of links) {
    if (next.has(link.to)) next.get(link.from)?.push(link.to);
  }
  const parent = new Map<string, string | null>();
  if (home !== null && next.has(home)) {
    parent.set(home, null);
    const queue = [home];
    for (let at = 0; at < queue.length; at += 1) {
      const id = queue[at] ?? '';
      for (const to of next.get(id) ?? []) {
        if (parent.has(to)) continue;
        parent.set(to, id);
        queue.push(to);
      }
    }
  }
  const roots = [...parent.keys()].slice(0, 1);
  const lost = pages.filter((page) => !parent.has(page.id));
  if (lost.length > 0) {
    parent.set(UNREACHED, null);
    for (const page of lost) parent.set(page.id, UNREACHED);
    roots.push(UNREACHED);
  }
  return build(roots, parent);
}

const partsOf = (path: string): string[] => path.split('/').filter(Boolean);

export function sectionTree(input: {
  pages: readonly { id: string; path: string }[];
  home: string | null;
}): SectionTree {
  const { pages } = input;
  const root = input.home !== null && pages.some((page) => page.id === input.home) ? input.home : SITE;
  // The first page on an address owns it; a second one hangs beside it
  const owner = new Map<string, string>([['/', root]]);
  for (const page of pages) {
    const key = `/${partsOf(page.path).join('/')}`;
    if (!owner.has(key)) owner.set(key, page.id);
  }
  const parent = new Map<string, string | null>([[root, null]]);
  const folders = new Map<string, string>();
  if (root === SITE) folders.set(SITE, '/');
  const nodeAt = (parts: readonly string[]): string => {
    if (parts.length === 0) return root;
    const key = `/${parts.join('/')}`;
    const id = owner.get(key) ?? `${FOLDER}${key}`;
    if (!parent.has(id)) {
      if (!owner.has(key)) folders.set(id, key);
      parent.set(id, nodeAt(parts.slice(0, -1)));
    }
    return id;
  };
  for (const page of pages) {
    if (page.id === root) continue;
    const parts = partsOf(page.path);
    const id = nodeAt(parts);
    // A second page on an address that has an owner already
    if (id !== page.id) parent.set(page.id, parts.length === 0 ? root : nodeAt(parts.slice(0, -1)));
  }
  return { ...build([root], parent), folders };
}

export interface ShownTree {
  roots: string[];
  ids: string[];
  /** The shown children of a shown node. */
  kids: Map<string, string[]>;
  /** How many nodes a shown node keeps out of view below it. */
  hidden: Map<string, number>;
}

const NONE: readonly string[] = [];

/** The nodes in view: from `root` (or every root) down, not below a folded node and not deeper than `level` steps. */
export function visible(
  tree: GraphTree,
  options: { root?: string | null; collapsed?: ReadonlySet<string>; level?: number } = {},
): ShownTree {
  const { root = null, collapsed = new Set<string>(), level = Number.POSITIVE_INFINITY } = options;
  const roots = root !== null && tree.parent.has(root) ? [root] : tree.roots;
  const ids: string[] = [];
  const kids = new Map<string, string[]>();
  const hidden = new Map<string, number>();
  const below = (id: string): number =>
    (tree.children.get(id) ?? NONE).reduce((sum, child) => sum + 1 + below(child), 0);
  const walk = (id: string, steps: number): void => {
    ids.push(id);
    const open = steps < level && !collapsed.has(id);
    const shown = open ? (tree.children.get(id) ?? []) : [];
    kids.set(id, shown);
    if (!open) {
      const count = below(id);
      if (count > 0) hidden.set(id, count);
    }
    for (const child of shown) walk(child, steps + 1);
  };
  for (const id of roots) walk(id, 0);
  return { roots, ids, kids, hidden };
}

/** Pixels between a page and the page it hangs under, at link length 1. */
export const LINK = 34;
const GOLDEN_ANGLE = 2.399963;

export type Place3 = readonly [number, number, number];

/**
 * Places to start from: every root in the middle of its own circle, every branch in a wedge as wide as its number
 * of leaves. In three dimensions the wedges also climb and fall, so the settled diagram has depth.
 */
export function seed(shown: ShownTree, options: { dims?: 2 | 3; length?: number } = {}): Map<string, Place3> {
  const { dims = 2, length = 1 } = options;
  const kidsOf = (id: string): readonly string[] => shown.kids.get(id) ?? NONE;
  const leaves = new Map<string, number>();
  const count = (id: string): number => {
    const total = kidsOf(id).reduce((sum, child) => sum + count(child), 0) || 1;
    leaves.set(id, total);
    return total;
  };
  const deep = (id: string): number => kidsOf(id).reduce((most, child) => Math.max(most, 1 + deep(child)), 0);
  const places = new Map<string, Place3>();
  let left = 0;
  shown.roots.forEach((root, index) => {
    count(root);
    // Room for the branches of this root: enough that two roots do not start inside each other, and no more
    const radius = (deep(root) + 1) * LINK * length * 1.1;
    const centre = index === 0 ? 0 : left + radius;
    left = centre + radius + LINK * 2;
    const place = (id: string, from: number, to: number, steps: number, lift: number): void => {
      const angle = (from + to) / 2;
      const r = steps * LINK * length * 1.6;
      places.set(id, [centre + r * Math.cos(angle), r * Math.sin(angle), dims === 3 ? lift : 0]);
      let at = from;
      kidsOf(id).forEach((child, order) => {
        const share = leaves.get(child) ?? 1;
        const span = ((to - from) * share) / (leaves.get(id) ?? 1);
        // Golden-angle steps spread the branches of one page over heights without a random number
        const rise =
          dims === 3
            ? lift + Math.sin((order + 1) * GOLDEN_ANGLE + steps) * LINK * length * (1.2 + Math.sqrt(share) * 0.35)
            : 0;
        place(child, at, at + span, steps + 1, rise);
        at += span;
      });
    };
    place(root, 0, Math.PI * 2, 0, 0);
  });
  return places;
}

// Weak between plain pages, so the pages of one hub pack into rings around it; a hub's mass does the rest
const CHARGE = 55;
const CHARGE_REACH = 360;
const SPRING = 0.55;
const GRAVITY = 0.012;
const DRAG = 0.58;
const ALPHA_MIN = 0.004;
// The grid of the settling: cells are numbered so that a neighbour is a fixed step away
const CELL_SHIFT = 2048;
const CELL_SPAN = 4096;
const CELL_NEIGHBOURS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => dx * CELL_SPAN + dy));
// Steps of the settling: a small graph takes them all, a big one as many as the budget of nodes times steps allows
const STEPS_MOST = 365;
const STEPS_LEAST = 36;
const STEP_BUDGET = 60_000;

interface SimNode {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Where its root started: what gravity pulls it to. */
  hx: number;
  hy: number;
  r: number;
  mass: number;
  /** The index of the node it hangs under, or -1. */
  up: number;
}

export interface GraphSim {
  nodes: SimNode[];
  springs: { a: number; b: number; length: number }[];
  dims: 2 | 3;
}

export function createSim(
  shown: ShownTree,
  places: ReadonlyMap<string, Place3>,
  options: { dims?: 2 | 3; length?: number; radius?: (id: string) => number } = {},
): GraphSim {
  const { dims = 2, length = 1, radius = () => 4 } = options;
  const index = new Map(shown.ids.map((id, i) => [id, i]));
  const rootOf = new Map<string, string>();
  const mark = (id: string, root: string): void => {
    rootOf.set(id, root);
    for (const child of shown.kids.get(id) ?? NONE) mark(child, root);
  };
  for (const root of shown.roots) mark(root, root);
  const nodes = shown.ids.map((id): SimNode => {
    const [x, y, z] = places.get(id) ?? [0, 0, 0];
    const [hx, hy] = places.get(rootOf.get(id) ?? id) ?? [0, 0, 0];
    const fans = (shown.kids.get(id) ?? NONE).length;
    return { id, x, y, z, vx: 0, vy: 0, vz: 0, hx, hy, r: radius(id), mass: 1 + 2.2 * Math.sqrt(fans), up: -1 };
  });
  const springs: GraphSim['springs'] = [];
  shown.ids.forEach((id, a) => {
    for (const child of shown.kids.get(id) ?? NONE) {
      const b = index.get(child);
      const node = b === undefined ? undefined : nodes[b];
      if (b === undefined || node === undefined) continue;
      const grand = (shown.kids.get(child) ?? NONE).length;
      node.up = a;
      // A page with pages of its own stands further out than its plain sisters, so its fan has room
      springs.push({ a, b, length: LINK * length * (grand > 0 ? 1.7 + 0.22 * Math.sqrt(grand) : 1) });
    }
  });
  return { nodes, springs, dims };
}

/** One pair of nodes pushing each other apart. */
function repel(sim: GraphSim, i: number, j: number, alpha: number): void {
  const a = sim.nodes[i];
  const b = sim.nodes[j];
  if (a === undefined || b === undefined) return;
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let dz = sim.dims === 2 ? 0 : b.z - a.z;
  let d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > CHARGE_REACH * CHARGE_REACH) return;
  if (d2 < 0.01) {
    // Two nodes on one spot part along a direction their order gives
    dx = Math.cos(i * GOLDEN_ANGLE) * 0.1;
    dy = Math.sin(i * GOLDEN_ANGLE) * 0.1;
    dz = 0;
    d2 = 0.01;
  }
  const d = Math.sqrt(d2);
  let push = (alpha * CHARGE) / d2;
  const overlap = a.r + b.r + 2 - d;
  // Two dots never rest on each other, whatever the springs want
  if (overlap > 0) push += (overlap * 0.35) / d;
  // A page with many pages under it pushes other branches away, not its own pages: those pack around it
  const kin = a.up === j || b.up === i;
  const pa = push * (kin ? 1 : b.mass);
  const pb = push * (kin ? 1 : a.mass);
  a.vx -= dx * pa;
  a.vy -= dy * pa;
  a.vz -= dz * pa;
  b.vx += dx * pb;
  b.vy += dy * pb;
  b.vz += dz * pb;
}

/** One step of the settling. `alpha` (1 down to 0) scales every force, so the diagram comes to rest. */
export function tick(sim: GraphSim, alpha: number): void {
  const { nodes, springs, dims } = sim;
  const flat = dims === 2;
  // Nodes further apart than the reach do not push each other: a grid of that size finds the pairs that do
  // A cell has one number: its column and row, each moved into the positive and packed side by side
  const cells = new Map<number, number[]>();
  const keys = nodes.map((node) => {
    const cx = Math.floor(node.x / CHARGE_REACH) + CELL_SHIFT;
    const cy = Math.floor(node.y / CHARGE_REACH) + CELL_SHIFT;
    return cx * CELL_SPAN + cy;
  });
  keys.forEach((key, i) => {
    const list = cells.get(key);
    if (list === undefined) cells.set(key, [i]);
    else list.push(i);
  });
  for (let i = 0; i < nodes.length; i += 1) {
    const key = keys[i] ?? 0;
    for (const around of CELL_NEIGHBOURS) {
      const list = cells.get(key + around);
      if (list === undefined) continue;
      for (const j of list) {
        if (j > i) repel(sim, i, j, alpha);
      }
    }
  }
  for (const spring of springs) {
    const a = nodes[spring.a];
    const b = nodes[spring.b];
    if (a === undefined || b === undefined) continue;
    const dx = b.x + b.vx - a.x - a.vx;
    const dy = b.y + b.vy - a.y - a.vy;
    const dz = flat ? 0 : b.z + b.vz - a.z - a.vz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
    const pull = ((d - spring.length) / d) * alpha * SPRING;
    // The child comes to its parent more than the parent goes to the child: a fan forms around a steady middle
    b.vx -= dx * pull * 0.8;
    b.vy -= dy * pull * 0.8;
    b.vz -= dz * pull * 0.8;
    a.vx += dx * pull * 0.2;
    a.vy += dy * pull * 0.2;
    a.vz += dz * pull * 0.2;
  }
  for (const node of nodes) {
    node.vx = (node.vx - (node.x - node.hx) * GRAVITY * alpha) * DRAG;
    node.vy = (node.vy - (node.y - node.hy) * GRAVITY * alpha) * DRAG;
    node.vz = flat ? 0 : (node.vz - node.z * GRAVITY * alpha) * DRAG;
    node.x += node.vx;
    node.y += node.vy;
    node.z += node.vz;
  }
}

/**
 * Runs the settling to its end at once. A big graph takes fewer, larger steps: it starts from the fan `seed` gave
 * it, which is near its rest already, and the reader must not wait for it.
 */
export function settle(sim: GraphSim): GraphSim {
  const steps = Math.round(Math.min(STEPS_MOST, Math.max(STEPS_LEAST, STEP_BUDGET / Math.max(1, sim.nodes.length))));
  const decay = ALPHA_MIN ** (1 / steps);
  for (let alpha = 1; alpha > ALPHA_MIN; alpha *= decay) tick(sim, alpha);
  return sim;
}

/**
 * The tree: `[level, row]` for every node. Leaves take one row each in order, a parent stands at the middle of
 * its children, and the next root starts a row below the last.
 */
export function tidyTree(shown: ShownTree): { spots: Map<string, readonly [number, number]>; rows: number } {
  const spots = new Map<string, readonly [number, number]>();
  let row = 0;
  const place = (id: string, level: number): void => {
    const kids = shown.kids.get(id) ?? NONE;
    const first = kids[0];
    const last = kids[kids.length - 1];
    if (first === undefined || last === undefined) {
      spots.set(id, [level, row]);
      row += 1;
      return;
    }
    for (const child of kids) place(child, level + 1);
    spots.set(id, [level, ((spots.get(first)?.[1] ?? 0) + (spots.get(last)?.[1] ?? 0)) / 2]);
  };
  shown.roots.forEach((root, index) => {
    if (index > 0) row += 1;
    place(root, 0);
  });
  return { spots, rows: row };
}
