import type { GraphTree } from './graph-tree';

/**
 * Link map, the choices of its views (no drawing). The map has five views: three ways to draw the crawl as a tree
 * (`diagram`, `3d`, `tree`), the Hubs view of the tiers, and the Click paths ladder. A tree view hangs the pages by
 * their address or by the links that lead to them from the home page.
 */
export type MapViewId = 'diagram' | '3d' | 'tree' | 'hubs' | 'paths';
export type GraphLayout = Exclude<MapViewId, 'hubs' | 'paths'>;
export type MapTreeId = 'address' | 'links';

export const MAP_VIEWS: readonly MapViewId[] = ['diagram', '3d', 'tree', 'hubs', 'paths'];

export const parseMapView = (value: string | null | undefined): MapViewId | null =>
  MAP_VIEWS.find((view) => view === value) ?? null;

export type GraphSize = 'depth' | 'in' | 'out';
export type GraphNames = 'auto' | 'all' | 'none';
export type GraphOrient = 'lr' | 'tb' | 'rl' | 'bt';
export type GraphCanvasTone = 'auto' | 'theme' | 'night';

/** What the canvas draws with; a change of `size`, `length` or `orient` is a new picture. */
export interface GraphOptions {
  size: GraphSize;
  /** A multiplier of the size of every dot. */
  dot: number;
  /** A multiplier of the length of a line of the diagram. */
  length: number;
  opacity: number;
  width: number;
  names: GraphNames;
  /** A dragged page stays where it is dropped (Diagram only). */
  fix: boolean;
  orient: GraphOrient;
  /** A pattern: the addresses it matches carry a ring. Empty for none. */
  match: string;
}

export interface GraphSettings extends GraphOptions {
  /** Levels of the tree in view; 0 for all. */
  level: number;
  /** Pages are coloured by their level instead of their tier or section. */
  byLevel: boolean;
  canvas: GraphCanvasTone;
}

export const GRAPH_DEFAULTS: GraphSettings = {
  size: 'depth',
  dot: 1,
  length: 1,
  opacity: 0.7,
  width: 1,
  names: 'auto',
  fix: false,
  orient: 'lr',
  match: '',
  level: 0,
  byLevel: false,
  canvas: 'auto',
};

// The reader's settings last as long as the page is open: leaving the tab and coming back keeps them
let keptSettings: GraphSettings = GRAPH_DEFAULTS;
export const readGraphSettings = (): GraphSettings => keptSettings;
export function keepGraphSettings(settings: GraphSettings): void {
  keptSettings = settings;
}

/** A canvas in 3D is a night canvas unless the reader says otherwise: depth reads best on dark. */
export const isNightGraph = (tone: GraphCanvasTone, layout: GraphLayout): boolean =>
  tone === 'night' || (tone === 'auto' && layout === '3d');

/** True when the text is empty or a pattern a browser can read. */
export function isPattern(text: string): boolean {
  try {
    new RegExp(text, 'i');
    return true;
  } catch {
    return false;
  }
}

export interface LinkIndex {
  linksIn: Map<string, Set<string>>;
  linksOut: Map<string, Set<string>>;
}

/** The pages that link to each page and that it links to, one entry per pair of pages. */
export function linkIndex(ids: Iterable<string>, edges: readonly { from: string; to: string }[]): LinkIndex {
  const linksIn = new Map<string, Set<string>>();
  const linksOut = new Map<string, Set<string>>();
  for (const id of ids) {
    linksIn.set(id, new Set());
    linksOut.set(id, new Set());
  }
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const into = linksIn.get(edge.to);
    const out = linksOut.get(edge.from);
    if (into === undefined || out === undefined) continue;
    into.add(edge.from);
    out.add(edge.to);
  }
  return { linksIn, linksOut };
}

/**
 * A tree gives every page a row, so a page with more pages under it than this starts folded there: the first
 * screen shows the root and the names of its first level, not a wedge of lines.
 */
export const TREE_FOLD = 12;

export function bigBranches(tree: GraphTree): Set<string> {
  const big = new Set<string>();
  for (const [id, kids] of tree.children) {
    if (kids.length > TREE_FOLD && !tree.roots.includes(id)) big.add(id);
  }
  return big;
}

/** A node and every node above it, the node first. */
export function chainOf(tree: GraphTree, id: string): string[] {
  const chain: string[] = [];
  for (let at: string | null | undefined = id; at != null && tree.parent.has(at); at = tree.parent.get(at)) {
    chain.push(at);
  }
  return chain;
}

export interface GraphScope {
  root: string | null;
  collapsed: ReadonlySet<string>;
  level: number;
}

/**
 * What is in view, changed so that the selected page is: its branch unfolded, the levels down to it shown, and the
 * whole site instead of a branch it is not in. A page chosen in the search box or a list must not stay out of sight.
 */
export function scopeFor(tree: GraphTree, scope: GraphScope, selected: string | null): GraphScope {
  const root = scope.root !== null && tree.parent.has(scope.root) ? scope.root : null;
  // A branch shown alone is open while it is alone
  const collapsed = new Set(scope.collapsed);
  if (root !== null) collapsed.delete(root);
  const level = scope.level > 0 ? scope.level : Number.POSITIVE_INFINITY;
  if (selected === null || !tree.parent.has(selected)) return { root, collapsed, level };
  const chain = chainOf(tree, selected);
  for (const id of chain.slice(1)) collapsed.delete(id);
  const within = root === null || chain.includes(root) ? root : null;
  const from = within === null ? 0 : (tree.depth.get(within) ?? 0);
  return { root: within, collapsed, level: Math.max(level, (tree.depth.get(selected) ?? 0) - from) };
}

/** The links a menu chose to light: into or out of one page, or of every page of a branch. */
export interface GraphOverlay {
  id: string;
  dir: 'in' | 'out';
  branch: boolean;
}

export interface GraphLight {
  pairs: (readonly [string, string])[];
  inside: Set<string>;
  lit: Set<string>;
  /** The pages at the other end of the links. */
  others: number;
}

/** Only what is in view counts: a number of links the picture does not draw would not be believed. */
export function overlayLight(
  tree: GraphTree,
  shown: ReadonlySet<string>,
  index: LinkIndex,
  overlay: GraphOverlay,
): GraphLight {
  const inside = new Set<string>([overlay.id]);
  if (overlay.branch) {
    const walk = [overlay.id];
    for (let at = 0; at < walk.length; at += 1) {
      for (const child of tree.children.get(walk[at] ?? '') ?? []) {
        inside.add(child);
        walk.push(child);
      }
    }
  }
  const pairs: (readonly [string, string])[] = [];
  const others = new Set<string>();
  for (const id of inside) {
    if (!shown.has(id)) continue;
    for (const other of (overlay.dir === 'in' ? index.linksIn : index.linksOut).get(id) ?? []) {
      if (inside.has(other) || !shown.has(other)) continue;
      pairs.push(overlay.dir === 'in' ? [other, id] : [id, other]);
      others.add(other);
    }
  }
  return { pairs, inside, lit: new Set([...inside, ...others]), others: others.size };
}
