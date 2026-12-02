/**
 * Internal links, Link map, site graph: the part with no DOM. Two trees over the crawl and the places of their
 * nodes. `il-graph-layout.check.mjs` runs all of it on the production graph in Node.
 *
 * The two trees:
 * - `crawlTree`: how the crawl first reached every page. The home page is the root and a page hangs under the page
 *   that linked to it first on the shortest way from home, so a page is on the tree once however many pages link to
 *   it. Menu and footer links count here (a crawler follows them), unlike on the rest of the Link map. Pages no
 *   followed link leads to hang under a root of their own, `UNREACHED`.
 * - `sectionTree`: the addresses of the site, part by part. `/blog/post` hangs under `/blog`, which hangs under the
 *   home page. A part of an address that is no page itself (a folder) is a node too, with an id that starts with
 *   `FOLDER`.
 *
 * Places: `seed` fans every branch out around its parent, `createSim` and `tick` let springs and pushes settle that
 * into the diagram (two or three dimensions), `tidyTree` gives the rows and columns of the tree graph. Nothing is
 * random: the same crawl gives the same picture.
 */

export const UNREACHED = '~unreached';
export const FOLDER = '~f:';

function build(roots, parent) {
  const children = new Map([...parent.keys()].map((id) => [id, []]));
  parent.forEach((up, id) => {
    if (up !== null) children.get(up).push(id);
  });
  const depth = new Map();
  const walk = [...roots];
  roots.forEach((root) => depth.set(root, 0));
  while (walk.length > 0) {
    const id = walk.shift();
    children.get(id).forEach((child) => {
      depth.set(child, depth.get(id) + 1);
      walk.push(child);
    });
  }
  return { roots, parent, children, depth };
}

/**
 * @param {{ pages: Array<{id: string, redirect?: string}>, links: Array<{from: string, to: string, rel?: string}>, home: string }} input
 *   `links` in the order the crawl found them: the first link on the shortest way wins, as a crawler would have it.
 * @returns {{ roots: string[], parent: Map<string, string | null>, children: Map<string, string[]>, depth: Map<string, number> }}
 */
export function crawlTree({ pages, links, home }) {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const next = new Map(pages.map((page) => [page.id, []]));
  links.forEach((link) => {
    if (link.rel !== 'nofollow' && next.has(link.from) && byId.has(link.to)) next.get(link.from).push(link.to);
  });
  const parent = new Map([[home, null]]);
  const queue = [home];
  while (queue.length > 0) {
    const id = queue.shift();
    const page = byId.get(id);
    const targets = page.redirect && byId.has(page.redirect) ? [page.redirect] : next.get(id);
    targets.forEach((to) => {
      if (parent.has(to)) return;
      parent.set(to, id);
      queue.push(to);
    });
  }
  const lost = pages.filter((page) => !parent.has(page.id));
  if (lost.length === 0) return build([home], parent);
  parent.set(UNREACHED, null);
  lost.forEach((page) => parent.set(page.id, UNREACHED));
  return build([home, UNREACHED], parent);
}

const partsOf = (path) => path.split('/').filter(Boolean);

/**
 * @param {{ pages: Array<{id: string, path: string, status: number}>, home: string }} input
 * @returns {{ roots: string[], parent: Map<string, string | null>, children: Map<string, string[]>, depth: Map<string, number>, folders: Map<string, string> }}
 *   `folders` gives the address of every node that is no page.
 */
export function sectionTree({ pages, home }) {
  // A live page owns its address; a redirect on the same address hangs beside it
  const owner = new Map([['/', home]]);
  [...pages].sort((a, b) => Number(b.status === 200) - Number(a.status === 200)).forEach((page) => {
    const key = `/${partsOf(page.path).join('/')}`;
    if (!owner.has(key)) owner.set(key, page.id);
  });
  const parent = new Map([[home, null]]);
  const folders = new Map();
  const nodeAt = (parts) => {
    if (parts.length === 0) return home;
    const key = `/${parts.join('/')}`;
    const id = owner.get(key) ?? `${FOLDER}${key}`;
    if (!parent.has(id)) {
      if (!owner.has(key)) folders.set(id, key);
      parent.set(id, nodeAt(parts.slice(0, -1)));
    }
    return id;
  };
  pages.forEach((page) => {
    if (page.id === home) return;
    const parts = partsOf(page.path);
    const id = nodeAt(parts);
    // A second address on a path that has an owner already
    if (id !== page.id) parent.set(page.id, nodeAt(parts.slice(0, -1)));
  });
  return { ...build([home], parent), folders };
}

/**
 * The nodes in view: from `root` (or every root) down, not below a folded node and not deeper than `level` steps.
 * `kids` gives the shown children of a shown node, `hidden` how many nodes a shown node keeps out of view below it.
 */
export function visible(tree, { root = null, collapsed = new Set(), level = Infinity } = {}) {
  const roots = root && tree.parent.has(root) ? [root] : tree.roots;
  const ids = [];
  const kids = new Map();
  const hidden = new Map();
  const below = (id) => tree.children.get(id).reduce((sum, child) => sum + 1 + below(child), 0);
  const walk = (id, steps) => {
    ids.push(id);
    const open = steps < level && !collapsed.has(id);
    kids.set(id, open ? tree.children.get(id) : []);
    if (!open) {
      const count = below(id);
      if (count > 0) hidden.set(id, count);
    }
    kids.get(id).forEach((child) => walk(child, steps + 1));
  };
  roots.forEach((id) => walk(id, 0));
  return { roots, ids, kids, hidden };
}

// Pixels between a page and the page it hangs under, at link length 1
export const LINK = 34;

/**
 * Places to start from: every root in the middle of its own circle, every branch in a wedge as wide as its number
 * of leaves. In three dimensions the wedges also climb and fall, so the settled diagram has depth.
 *
 * @returns {Map<string, [number, number, number]>}
 */
export function seed(shown, { dims = 2, length = 1 } = {}) {
  const { roots, kids } = shown;
  const leaves = new Map();
  const count = (id) => {
    const total = kids.get(id).reduce((sum, child) => sum + count(child), 0) || 1;
    leaves.set(id, total);
    return total;
  };
  const reach = new Map();
  const deep = (id) => {
    const most = kids.get(id).reduce((max, child) => Math.max(max, 1 + deep(child)), 0);
    reach.set(id, most);
    return most;
  };
  const places = new Map();
  let left = 0;
  roots.forEach((root, index) => {
    count(root);
    // Room for the branches of this root: enough that two roots do not start inside each other, and no more
    const radius = (deep(root) + 1) * LINK * length * 1.1;
    const centre = index === 0 ? 0 : left + radius;
    left = centre + radius + LINK * 2;
    const place = (id, from, to, steps, lift) => {
      const angle = (from + to) / 2;
      const r = steps * LINK * length * 1.6;
      places.set(id, [centre + r * Math.cos(angle), r * Math.sin(angle), dims === 3 ? lift : 0]);
      let at = from;
      kids.get(id).forEach((child, order) => {
        const span = ((to - from) * leaves.get(child)) / leaves.get(id);
        // Golden-angle steps spread the branches of one page over heights without a random number
        const rise = dims === 3 ? lift + Math.sin((order + 1) * 2.399963 + steps) * LINK * length * (1.2 + Math.sqrt(leaves.get(child)) * 0.35) : 0;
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
export const ALPHA_MIN = 0.004;
export const ALPHA_DECAY = 0.985;

/**
 * @param {{ ids: string[], kids: Map<string, string[]>, roots: string[] }} shown
 * @param {Map<string, [number, number, number]>} places where every node starts
 * @param {{ dims?: 2 | 3, length?: number, radius?: (id: string) => number }} [options]
 */
export function createSim(shown, places, { dims = 2, length = 1, radius = () => 4 } = {}) {
  const index = new Map(shown.ids.map((id, i) => [id, i]));
  const rootOf = new Map();
  const mark = (id, root) => {
    rootOf.set(id, root);
    shown.kids.get(id).forEach((child) => mark(child, root));
  };
  shown.roots.forEach((root) => mark(root, root));
  const nodes = shown.ids.map((id) => {
    const [x, y, z] = places.get(id);
    const [hx, hy] = places.get(rootOf.get(id));
    const fans = shown.kids.get(id).length;
    return { id, x, y, z, vx: 0, vy: 0, vz: 0, hx, hy, r: radius(id), mass: 1 + 2.2 * Math.sqrt(fans), up: -1, fixed: false };
  });
  const springs = [];
  shown.ids.forEach((id) => {
    shown.kids.get(id).forEach((child) => {
      const grand = shown.kids.get(child).length;
      // A page with pages of its own stands further out than its plain sisters, so its fan has room
      nodes[index.get(child)].up = index.get(id);
      springs.push({ a: index.get(id), b: index.get(child), length: LINK * length * (grand > 0 ? 1.7 + 0.22 * Math.sqrt(grand) : 1) });
    });
  });
  return { nodes, springs, dims, index };
}

/** One step of the settling. `alpha` (1 down to 0) scales every force, so the diagram comes to rest. */
export function tick(sim, alpha) {
  const { nodes, springs, dims } = sim;
  const flat = dims === 2;
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dz = flat ? 0 : b.z - a.z;
      let d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > CHARGE_REACH * CHARGE_REACH) continue;
      if (d2 < 0.01) {
        // Two nodes on one spot part along a direction their order gives
        dx = Math.cos(i * 2.399963) * 0.1;
        dy = Math.sin(i * 2.399963) * 0.1;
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
  }
  springs.forEach((spring) => {
    const a = nodes[spring.a];
    const b = nodes[spring.b];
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
  });
  nodes.forEach((node) => {
    if (node.fixed) {
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      return;
    }
    node.vx = (node.vx - (node.x - node.hx) * GRAVITY * alpha) * DRAG;
    node.vy = (node.vy - (node.y - node.hy) * GRAVITY * alpha) * DRAG;
    node.vz = flat ? 0 : (node.vz - node.z * GRAVITY * alpha) * DRAG;
    node.x += node.vx;
    node.y += node.vy;
    node.z += node.vz;
  });
}

/** Runs the settling to its end at once: for reduced motion, and for the check. */
export function settle(sim, from = 1) {
  for (let alpha = from; alpha > ALPHA_MIN; alpha *= ALPHA_DECAY) tick(sim, alpha);
  return sim;
}

/**
 * The tree graph: `[level, row]` for every node. Leaves take one row each in order, a parent stands at the middle
 * of its children, and the next root starts a row below the last.
 *
 * @returns {{ spots: Map<string, [number, number]>, rows: number, levels: number }}
 */
export function tidyTree(shown) {
  const spots = new Map();
  let row = 0;
  let levels = 0;
  const place = (id, level) => {
    levels = Math.max(levels, level);
    const kids = shown.kids.get(id);
    if (kids.length === 0) {
      spots.set(id, [level, row]);
      row += 1;
      return;
    }
    kids.forEach((child) => place(child, level + 1));
    spots.set(id, [level, (spots.get(kids[0])[1] + spots.get(kids[kids.length - 1])[1]) / 2]);
  };
  shown.roots.forEach((root, index) => {
    if (index > 0) row += 1;
    place(root, 0);
  });
  return { spots, rows: row, levels };
}
