'use client';

import { useEffect, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react';

import { isDarkTheme, readColorToken } from '@/lib/design/read-tokens';

import { fitChipLabels } from './chip-fit';
import { exportRatio, savePng } from './save-image';
import {
  FOLDER,
  SITE,
  UNREACHED,
  createSim,
  seed,
  settle,
  tidyTree,
  type GraphTree,
  type Place3,
  type ShownTree,
} from '@/lib/internal-links/graph-tree';
import type { GraphLayout, GraphOptions } from '@/lib/internal-links/graph-view';
import { columnLayout, stepMotion, type ColumnChip, type MotionPoint } from '@/lib/internal-links/map-cluster';
import type { MapFocus } from '@/lib/internal-links/map-focus';
import { nearestInDirection, type Arrow } from '@/lib/internal-links/map-keys';

import type { PointStyle } from './draw-map';
import { MAP_FOOT } from './map-room';

/**
 * The Link map as a tree of the whole crawl on one canvas (mock `il-graph.js`): a diagram, the same in three
 * dimensions, or a tree in rows and columns. The lines are the tree (the address, or the shortest way from the
 * home page), never every link, which is what keeps a whole site readable.
 *
 * It behaves as the Hubs view does, with the same motion (`map-cluster`):
 * - Pages have a home and spring back to it. Dragging a page pulls its branch along. Near the pointer the dots
 *   brighten and give way a little.
 * - Pointing at a page lights its links (in: green and dotted, out: blue and solid), names the pages it links
 *   with and marks its way back to the root.
 * - A selected page stands in the middle with the pages that link to it on the left and the pages it links to on
 *   the right; every other page leaves.
 * - Scroll zooms, a drag on the background moves the graph (in 3D it turns it; with Shift it moves it). Reduced
 *   motion places everything at once.
 *
 * With focus on the canvas the arrow keys move between pages, Enter selects, plus and minus zoom, and the menu
 * key opens the menu of the page the keys stand on.
 */

export type GraphColour = 'group' | 'depth';

/** The links a menu chose to light: of one page, or of a whole branch. */
export interface GraphLight {
  pairs: readonly (readonly [string, string])[];
  inside: ReadonlySet<string>;
  lit: ReadonlySet<string>;
}

export interface GraphMenuAt {
  /** The node under the pointer, or null for the background. */
  id: string | null;
  x: number;
  y: number;
}

export interface LinkGraphCanvasHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
  /** Brings the given pages into view. */
  frame: (ids: readonly string[]) => void;
  /** Downloads the picture as it stands. */
  save: (fileName: string) => void;
  /** Where a node is on the canvas now, in CSS pixels; null for a node that is not in view. */
  screenOf: (id: string) => readonly [number, number] | null;
}

export interface LinkGraphCanvasProps {
  /** The crawl: where the dots stood is kept from one picture of it to the next, so layouts flow into each other. */
  dataKey: string;
  /** Which tree of the crawl this is: places and views are kept for each. */
  treeKey: string;
  tree: GraphTree;
  /** The nodes in view. A new one is a new picture. */
  shown: ShownTree;
  /** The address of every node that is no page. */
  folders: ReadonlyMap<string, string>;
  layout: GraphLayout;
  options: GraphOptions;
  colourBy: GraphColour;
  /** Read once per picture and again when the theme or `colourBy` changes: pass stable functions. */
  styleOf: (id: string) => PointStyle;
  nameOf: (id: string) => string;
  pathOf: (id: string) => string;
  /** The pages that link to a page and that it links to, among the pages of the crawl. */
  linksIn: ReadonlyMap<string, ReadonlySet<string>>;
  linksOut: ReadonlyMap<string, ReadonlySet<string>>;
  focus: MapFocus;
  light: GraphLight | null;
  /** Width of the docked panel (0 when it is closed): the graph is centred in the room left of it. */
  panelRoom: number;
  /** Room the controls on top of the canvas take. */
  topRoom: number;
  /** The words drawn on the canvas, translated by the caller. */
  words: {
    chip: (count: number) => string;
    outside: (count: number) => string;
    /** The second line of the plate of a node. */
    facts: (id: string) => string;
    site: string;
    unreached: string;
  };
  describe: (id: string) => string;
  label: string;
  reducedMotion: boolean;
  /** True while something over the graph has the keys or the pointer. */
  blocked?: () => boolean;
  /** A page was clicked (its id), or the background (null). */
  onSelect: (id: string | null) => void;
  onMore: (side: 'left' | 'right') => void;
  /** A node with pages under it was double-clicked. */
  onFold: (id: string) => void;
  onMenu: (at: GraphMenuAt) => void;
  /** The zoom changed: a whole percent. */
  onZoom: (percent: number) => void;
  onPress?: () => void;
  ref?: Ref<LinkGraphCanvasHandle>;
}

type Kind = 'page' | 'section' | 'unreached';

interface GraphPoint extends MotionPoint {
  id: string;
  kind: Kind;
  name: string;
  path: string;
  /** Steps under the root in view. */
  rel: number;
  kids: number;
  hidden: number;
  up: GraphPoint | null;
  hx: number;
  hy: number;
  hz: number;
  z: number;
  tz: number;
  alpha: number;
  goal: number;
  r: number;
  phase: number;
  sx: number;
  sy: number;
  sr: number;
  sz: number;
  fog: number;
  near: number;
  colour: string;
  rim: string | null;
  hollow: boolean;
  textWidth: number;
}

interface GraphChip extends ColumnChip {
  world: Place3;
  box: readonly [number, number, number, number] | null;
}

interface View {
  k: number;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
}

type Hover = { page: GraphPoint; chip?: undefined } | { chip: GraphChip; page?: undefined };

interface Press {
  at: readonly [number, number];
  view: View;
  target: Hover | null;
  moved: boolean;
  shift: boolean;
}

interface Engine {
  handle: LinkGraphCanvasHandle;
  retarget: () => void;
  repaint: () => void;
  destroy: () => void;
}

export const GRAPH_ZOOM = { min: 0.08, max: 8 } as const;
const DIM = 0.14;
const IN_DASH = [1, 5];
const NAME_SIZE = 11;
// Tree: pixels between two levels and between two rows
const LEVEL = 230;
const ROW = 18;
// Pixels around the pointer in which dots brighten and give way, and how hard they are pushed
const REACH = 72;
const NUDGE = 300;
// How much of a dragged page's way the pages of its branch follow
const FOLLOW = 0.45;
// Around a selected page: pages shown on each side, pixels between two of them, and the room their names keep
const FAN_LIMIT = 12;
const FAN_ROW = 30;
/** How far a zoom spreads a fan out, or packs it in, from the way it opened. */
const FAN_SCALE = { min: 0.7, max: 2.5 } as const;
/** The fewest rows a column of a fan keeps. */
const FAN_MIN_ROWS = 4;
const NAME_ROOM = 235;
// A graph in 3D seen for the first time turns slowly for this long, so its depth shows
const TURN_MS = 3200;
const CLICK_SLOP = 4;
// A double-click folds a branch: a click waits this long to see whether a second one follows
const CLICK_WAIT = 230;
const KEY_ZOOM = 1.4;
const GOLDEN_ANGLE = 2.399963;
const ARROWS: Readonly<Record<string, Arrow>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};
const NO_IDS: ReadonlySet<string> = new Set();

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

// What survives a new picture: the places a layout worked out, the pages the reader dropped somewhere else, where
// the reader looked, and where every dot stood last (so the next picture of the same crawl flows out of this one)
const KEPT_PICTURES = 6;
const KEPT_VIEWS = 40;
const keptPlaces = new Map<string, Map<string, Place3>>();
const dropped = new Map<string, Map<string, Place3>>();
const keptViews = new Map<string, View>();
let rest: { data: string; at: Map<string, Place3>; view: View | null; cursor: string | null } = {
  data: '',
  at: new Map(),
  view: null,
  cursor: null,
};

function palette(scope: Element): { colour: (token: string) => string; forget: () => void } {
  const cache = new Map<string, string>();
  return {
    colour: (token) => {
      const known = cache.get(token);
      if (known !== undefined) return known;
      const value = readColorToken(`--${token}`, scope);
      cache.set(token, value);
      return value;
    },
    forget: () => cache.clear(),
  };
}

/** The three channels of an opaque hex colour; black for anything else. */
function channels(hex: string): readonly [number, number, number] {
  const found = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (found === null) return [0, 0, 0];
  return [
    Number.parseInt(found[1] ?? '0', 16),
    Number.parseInt(found[2] ?? '0', 16),
    Number.parseInt(found[3] ?? '0', 16),
  ];
}

function mix(a: readonly number[], b: readonly number[], share: number): string {
  const at = (i: number): string =>
    Math.round((a[i] ?? 0) + ((b[i] ?? 0) - (a[i] ?? 0)) * share)
      .toString(16)
      .padStart(2, '0');
  return `#${at(0)}${at(1)}${at(2)}`;
}

function patternOf(text: string): RegExp | null {
  if (text.trim() === '') return null;
  try {
    return new RegExp(text, 'i');
  } catch {
    return null;
  }
}

/** The canvas engine of one picture: everything that changes per frame lives here, never in React state. */
function createEngine(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  read: () => LinkGraphCanvasProps,
  say: (text: string) => void,
): Engine | null {
  const context = canvas.getContext('2d');
  if (context === null) return null;
  const ctx = context;
  const first = read();
  const { tree, shown, layout, folders, linksIn, linksOut } = first;
  const flat = layout !== '3d';
  // Tokens are read from the host, which sits in the app's theme: the canvas is dark when the app is
  const { colour, forget } = palette(host);
  const font = getComputedStyle(host).fontFamily;
  const root = shown.roots[0] ?? '';
  const viewKey = `${first.dataKey}|${first.treeKey}|${layout}|${root}`;
  // Everything the places depend on: which nodes, what each hangs under, and what sizes them
  const sizedBy = first.options.size === 'depth' ? null : first.options.size === 'in' ? linksIn : linksOut;
  const shape = shown.ids
    .map(
      (id) => `${id}>${tree.parent.get(id) ?? ''}${sizedBy === null ? '' : `:${String(sizedBy.get(id)?.size ?? 0)}`}`,
    )
    .join(',');
  const placesKey = `${viewKey}|${String(first.options.length)}|${first.options.size}|${String(first.options.dot)}|${shape}`;
  const upright = first.options.orient === 'tb' || first.options.orient === 'bt';
  const sign = first.options.orient === 'rl' || first.options.orient === 'bt' ? -1 : 1;

  let width = 1;
  let height = 1;
  let ratio = 1;
  let view: View = { k: 1, x: 0, y: 0, yaw: 0.5, pitch: -0.35 };
  let goalView: View | null = null;
  let fitted = true;
  let turnUntil = 0;
  let current = first.focus;
  // True while a selected page stands in the middle with its links fanned out around it
  let fan = false;
  let chips: GraphChip[] = [];
  let fanView = '';
  let fanOutside = 0;
  // The zoom a fan opened at, and the page it opened for: zooming then spreads it out or packs it in from there
  let fanBase = 1;
  let fanFor = '';
  let pointer: readonly [number, number] | null = null;
  let hover: Hover | null = null;
  let press: Press | null = null;
  let held: GraphPoint | null = null;
  // The page the keys stand on
  let cursor: GraphPoint | null = null;
  let raf = 0;
  let last = 0;
  let solid = false;
  let clickTimer = 0;
  let zoomSaid = 0;
  let sized = false;
  let fills = {
    ground: '',
    surface: '',
    line: '',
    text: '',
    strong: '',
    rim: '',
    fold: '',
    mark: '',
    onMark: '',
    in: '',
    out: '',
    shine: '',
  };

  const base = tree.depth.get(root) ?? 0;
  function nameOfNode(id: string): { kind: Kind; name: string; path: string } {
    if (id === UNREACHED) return { kind: 'unreached', name: first.words.unreached, path: '' };
    if (id === SITE) return { kind: 'section', name: first.words.site, path: '/' };
    if (id.startsWith(FOLDER)) {
      const path = folders.get(id) ?? '';
      return { kind: 'section', name: `/${path.split('/').pop() ?? ''}`, path };
    }
    return { kind: 'page', name: first.nameOf(id), path: first.pathOf(id) };
  }
  const points: GraphPoint[] = shown.ids.map((id, i) => ({
    id,
    ...nameOfNode(id),
    rel: (tree.depth.get(id) ?? 0) - base,
    kids: (shown.kids.get(id) ?? []).length,
    hidden: shown.hidden.get(id) ?? 0,
    up: null,
    hx: 0,
    hy: 0,
    hz: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    tz: 0,
    alpha: 1,
    goal: 1,
    r: 3,
    phase: i * GOLDEN_ANGLE,
    sx: 0,
    sy: 0,
    sr: 0,
    sz: 0,
    fog: 1,
    near: 0,
    colour: '',
    rim: null,
    hollow: false,
    textWidth: 0,
  }));
  const byId = new Map(points.map((point) => [point.id, point]));

  const sizeOf = (point: GraphPoint, by: GraphOptions['size']): number => {
    if (by === 'depth') return [11, 7.5, 5.2, 4.2, 3.6][point.rel] ?? 3.2;
    if (point.kind !== 'page') return 3;
    const count = (by === 'in' ? linksIn : linksOut).get(point.id)?.size ?? 0;
    return Math.min(20, 3 + 1.5 * Math.sqrt(count));
  };
  function resize(point: GraphPoint): void {
    const { options } = read();
    point.r = sizeOf(point, options.size) * options.dot;
  }
  for (const point of points) {
    point.up = byId.get(tree.parent.get(point.id) ?? '') ?? null;
    resize(point);
  }

  // Homes: the rows of the tree, or where the springs of the diagram come to rest (worked out at once)
  if (layout === 'tree') {
    const { spots } = tidyTree(shown);
    for (const point of points) {
      const [level, row] = spots.get(point.id) ?? [0, 0];
      [point.hx, point.hy] = upright ? [row * ROW, level * LEVEL * 0.8 * sign] : [level * LEVEL * sign, row * ROW];
    }
  } else {
    let places = keptPlaces.get(placesKey);
    if (places === undefined) {
      const dims = flat ? 2 : 3;
      const { length } = first.options;
      const sim = settle(
        createSim(shown, seed(shown, { dims, length }), { dims, length, radius: (id) => byId.get(id)?.r ?? 4 }),
      );
      places = new Map(sim.nodes.map((node) => [node.id, [node.x, node.y, node.z]]));
      keptPlaces.set(placesKey, places);
      // The oldest picture gives up its places
      for (const key of [...keptPlaces.keys()].slice(0, -KEPT_PICTURES)) {
        keptPlaces.delete(key);
        dropped.delete(key);
      }
    }
    const moved = dropped.get(placesKey);
    for (const point of points) {
      [point.hx, point.hy, point.hz] = moved?.get(point.id) ?? places.get(point.id) ?? [0, 0, 0];
    }
  }
  const middle = (axis: 'hx' | 'hy' | 'hz'): number => {
    if (flat || points.length === 0) return 0;
    const values = points.map((point) => point[axis]);
    return (Math.max(...values) + Math.min(...values)) / 2;
  };
  // In 3D the graph turns about its own middle
  const mid: Place3 = [middle('hx'), middle('hy'), middle('hz')];
  const scene = Math.max(
    120,
    ...points.map((point) => Math.hypot(point.hx - mid[0], point.hy - mid[1], point.hz - mid[2])),
  );

  const dock = (): number => (read().panelRoom > 0 ? read().panelRoom : 0);
  const top = (): number => read().topRoom;
  const centre = (): readonly [number, number] => [(width - dock()) / 2, (height + top() - MAP_FOOT) / 2];
  const viewMark = (): string =>
    [view.k, view.x, view.y, view.yaw, view.pitch, width, height, dock()].map(String).join('|');
  const still = (): boolean => read().reducedMotion;

  /** The colours of the theme in force, and from them the colour of every dot. */
  function paint(): void {
    forget();
    const props = read();
    const ground = channels(colour('surface-subtle'));
    const brand = channels(colour('chart-1'));
    fills = {
      ground: colour('surface-subtle'),
      surface: colour('surface'),
      line: colour('foreground-tertiary'),
      text: colour('foreground-secondary'),
      strong: colour('foreground'),
      rim: colour('border-strong'),
      fold: colour('warning-solid'),
      mark: colour('primary'),
      onMark: colour('primary-foreground'),
      in: colour('chart-positive'),
      out: colour('chart-1'),
      shine: mix(channels(colour('surface')), channels(colour('foreground')), isDarkTheme() ? 0.9 : 0),
    };
    const deepest = Math.max(1, ...points.map((point) => point.rel));
    for (const point of points) {
      point.hollow = point.kind !== 'page';
      point.rim = null;
      if (point.hollow) point.colour = fills.surface;
      // The brand colour, strong near the root and paler with every step
      else if (props.colourBy === 'depth') point.colour = mix(brand, ground, 0.7 * (point.rel / deepest));
      else {
        const style = props.styleOf(point.id);
        point.colour = colour(style.token);
        point.rim = style.outline === undefined ? null : colour(style.outline);
      }
    }
  }

  /** A point of the 3D graph as the reader's eye has it: turned, and how much nearer or further it looks. */
  function turn(x: number, y: number, z: number): readonly [number, number, number, number] {
    const [px, py, pz] = [x - mid[0], y - mid[1], z - mid[2]];
    const x1 = px * Math.cos(view.yaw) + pz * Math.sin(view.yaw);
    const z1 = -px * Math.sin(view.yaw) + pz * Math.cos(view.yaw);
    const y2 = py * Math.cos(view.pitch) - z1 * Math.sin(view.pitch);
    const z2 = py * Math.sin(view.pitch) + z1 * Math.cos(view.pitch);
    const camera = scene * 2.4;
    return [x1, y2, z2, camera / Math.max(camera * 0.2, camera + z2)];
  }

  /** The place in the graph that shows at a spot of the canvas: on the flat canvas, or on the plane facing the reader. */
  function toWorld(sx: number, sy: number): Place3 {
    const [cx, cy] = centre();
    const x1 = (sx - cx) / view.k + view.x;
    const y2 = (sy - cy) / view.k + view.y;
    if (flat) return [x1, y2, 0];
    const py = y2 * Math.cos(view.pitch);
    const z1 = -y2 * Math.sin(view.pitch);
    return [
      x1 * Math.cos(view.yaw) - z1 * Math.sin(view.yaw) + mid[0],
      py + mid[1],
      x1 * Math.sin(view.yaw) + z1 * Math.cos(view.yaw) + mid[2],
    ];
  }

  function project(point: GraphPoint, drift: number): void {
    const [cx, cy] = centre();
    const grow = view.k < 1 ? view.k ** 0.55 : view.k ** 0.75;
    let near = 1;
    let [x, y] = [point.x, point.y];
    point.sz = 0;
    point.fog = 1;
    if (!flat) {
      [x, y, point.sz, near] = turn(point.x, point.y, point.z);
      // Far dots fade into the canvas, which is what gives the picture its depth
      point.fog = 1 - 0.6 * clamp((point.sz + scene) / (2 * scene), 0, 1);
    }
    const sway = drift === 0 ? 0 : 1.3;
    // The view is centred on the picture as the eye has it, so what a fit frames is what is drawn
    point.sx = cx + (x * near - view.x) * view.k + Math.sin(drift * 0.6 + point.phase) * sway;
    point.sy = cy + (y * near - view.y) * view.k + Math.cos(drift * 0.5 + point.phase * 1.7) * sway;
    // Around a selected page no dot is wider than a row leaves room for
    point.sr = Math.max(1.4, fan ? Math.min(point.r * grow * near, 11) : point.r * grow * near);
  }

  const room = (): readonly [number, number] => [
    Math.max(80, width - dock() - 72),
    Math.max(80, height - top() - MAP_FOOT - 40),
  ];

  /** The view that shows the given places whole. */
  function frameOf(places: readonly Place3[], margin = 0, most = 2): { k: number; x: number; y: number } {
    const seen = flat
      ? places
      : places.map((at): readonly [number, number] => {
          const [x, y, , near] = turn(at[0], at[1], at[2]);
          return [x * near, y * near];
        });
    if (seen.length === 0) return { k: 1, x: 0, y: 0 };
    const xs = seen.map((at) => at[0]);
    const ys = seen.map((at) => at[1]);
    const [wide, tall] = room();
    const span = [
      Math.max(1, Math.max(...xs) - Math.min(...xs) + margin),
      Math.max(1, Math.max(...ys) - Math.min(...ys) + margin),
    ];
    // A tree keeps room for the names at the end of its rows
    const names = layout === 'tree' ? 260 : 0;
    return {
      k: clamp(Math.min((wide - names) / (span[0] ?? 1), tall / (span[1] ?? 1)), GRAPH_ZOOM.min, most),
      x: (Math.max(...xs) + Math.min(...xs)) / 2,
      y: (Math.max(...ys) + Math.min(...ys)) / 2,
    };
  }
  function homeView(): { k: number; x: number; y: number; fits: boolean } {
    const whole = frameOf(points.map((point) => [point.hx, point.hy, point.hz]));
    const start = points[0];
    if (layout !== 'tree' || whole.k >= 0.55 || start === undefined) return { ...whole, fits: true };
    // A tree too tall to read whole opens on its root, at full size, with its first branches in view
    const [wide, tall] = room();
    return upright
      ? { k: 1, x: start.hx, y: start.hy + sign * (tall / 2 - 40), fits: false }
      : { k: 1, x: start.hx + sign * (wide / 2 - 150), y: start.hy, fits: false };
  }
  function sayZoom(): void {
    const percent = Math.round((goalView ?? view).k * 100);
    if (percent === zoomSaid) return;
    zoomSaid = percent;
    read().onZoom(percent);
  }
  function moveView(next: { k: number; x: number; y: number }, animate: boolean): void {
    const goal = { ...view, k: next.k, x: next.x, y: next.y };
    if (animate && !still()) goalView = goal;
    else {
      view = goal;
      goalView = null;
    }
    sayZoom();
    wake();
  }

  /** The pages in view that link to a page and that it links to. */
  function linkedOf(point: GraphPoint): { sources: GraphPoint[]; targets: GraphPoint[] } {
    const pick = (ids: ReadonlySet<string> | undefined): GraphPoint[] =>
      [...(ids ?? NO_IDS)].flatMap((id) => byId.get(id) ?? []);
    return { sources: pick(linksIn.get(point.id)), targets: pick(linksOut.get(point.id)) };
  }

  /** Where every page belongs now: at home, or around the selected page; and how much of it shows. */
  function retarget(): void {
    const props = read();
    current = props.focus;
    const light = props.light;
    const selected = light === null && current.selected !== null ? (byId.get(current.selected) ?? null) : null;
    const { sources, targets } = selected === null ? { sources: [], targets: [] } : linkedOf(selected);
    // A page with no link has no fan to open: it stays where it is and the rest of the graph dims
    const hadFan = fan;
    fan = selected !== null && sources.length + targets.length > 0;
    // The fan is laid out for the view as it is now; the frame loop lays it out again when the view changes
    fanView = viewMark();
    chips = [];
    fanOutside = 0;
    let spots: Map<string, Place3> | null = null;
    if (fan && selected !== null) {
      // Pages it links with that a fold or a branch shown alone keeps out of view: said, not silently dropped
      const all = new Set([...(linksIn.get(selected.id) ?? NO_IDS), ...(linksOut.get(selected.id) ?? NO_IDS)]);
      fanOutside = all.size - new Set([...sources, ...targets]).size;
      // Built in pixels around the middle of the room the docked panel leaves, then moved into the graph
      const wide = width - dock();
      const tall = height - top() - MAP_FOOT;
      // A zoom spreads the rows out and packs them in, from the zoom the fan opened at; a fan opened for another
      // page starts afresh
      if (!hadFan || fanFor !== selected.id) {
        fanBase = view.k;
        fanFor = selected.id;
      }
      // ...never so far that the fewest rows a column keeps, and the chip under it, no longer fit above the foot
      const biggest = Math.max(FAN_SCALE.min, Math.min(FAN_SCALE.max, (tall - 60) / (FAN_ROW * FAN_MIN_ROWS)));
      const scale = clamp(view.k / fanBase, FAN_SCALE.min, biggest);
      const gap = Math.max(90, Math.min(250, (wide - 2 * NAME_ROOM) / 2));
      const limit = Math.max(FAN_MIN_ROWS, Math.min(FAN_LIMIT, Math.floor((tall - 60) / (FAN_ROW * scale))));
      const rank = (id: string): number => (linksIn.get(id)?.size ?? 0) + (linksOut.get(id)?.size ?? 0);
      const laid = columnLayout(
        selected.id,
        sources.map((point) => point.id),
        targets.map((point) => point.id),
        { x: wide / 2, y: (height + top() - MAP_FOOT) / 2, gap, limit, rank, scale },
      );
      spots = new Map([...laid.spots].map(([id, [sx, sy]]) => [id, toWorld(sx, sy)]));
      chips = laid.chips.map((chip) => ({ ...chip, world: toWorld(chip.x, chip.y), box: null }));
    }
    const lit = light?.lit ?? current.lit;
    for (const point of points) {
      const spot = spots?.get(point.id);
      [point.tx, point.ty, point.tz] = spot ?? [point.hx, point.hy, point.hz];
      if (spots !== null) point.goal = spot === undefined ? 0 : 1;
      else point.goal = lit !== null && !lit.has(point.id) ? DIM : 1;
    }
    if (cursor !== null && cursor.goal < 0.5) cursor = null;
    wake();
  }

  // -----------------------------------------------------------------------------------------------
  // Drawing

  function branchLine(a: GraphPoint, b: GraphPoint): void {
    ctx.moveTo(a.sx, a.sy);
    if (layout !== 'tree') {
      ctx.lineTo(b.sx, b.sy);
      return;
    }
    const half = upright ? (a.sy + b.sy) / 2 : (a.sx + b.sx) / 2;
    if (upright) ctx.bezierCurveTo(a.sx, half, b.sx, half, b.sx, b.sy);
    else ctx.bezierCurveTo(half, a.sy, half, b.sy, b.sx, b.sy);
  }

  /** A link between two pages: green and dotted into the page in hand, blue and solid out of it, with a slight bow. */
  function linkLine(a: GraphPoint, b: GraphPoint, inward: boolean): void {
    ctx.globalAlpha = Math.min(a.alpha, b.alpha) * Math.min(a.fog, b.fog) * 0.9;
    ctx.strokeStyle = inward ? fills.in : fills.out;
    ctx.lineWidth = inward ? 2.25 : 1.5;
    ctx.setLineDash(inward ? IN_DASH : []);
    const bow = 0.1;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.quadraticCurveTo((a.sx + b.sx) / 2 - (b.sy - a.sy) * bow, (a.sy + b.sy) / 2 + (b.sx - a.sx) * bow, b.sx, b.sy);
    ctx.stroke();
  }

  function words(text: string, x: number, y: number, fill: string, align: CanvasTextAlign): void {
    ctx.textAlign = align;
    ctx.lineWidth = 3;
    ctx.strokeStyle = fills.ground;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  /** The names at rest: the pages that matter most first, and none that would cover another. */
  function drawNames(active: GraphPoint | null, around: ReadonlySet<GraphPoint>, trail: ReadonlySet<string>): void {
    const { options, light } = read();
    const forced = new Set(trail);
    if (light !== null && light.lit.size <= 40) for (const id of light.lit) forced.add(id);
    if (cursor !== null) forced.add(cursor.id);
    const order = points
      .filter((point) => point !== active && !around.has(point) && (point.alpha > 0.5 || forced.has(point.id)))
      .sort(
        (a, b) =>
          Number(forced.has(b.id)) - Number(forced.has(a.id)) || b.r - a.r || b.kids - a.kids || (a.id < b.id ? -1 : 1),
      );
    let budget = Number.POSITIVE_INFINITY;
    if (options.names === 'none') budget = 0;
    else if (options.names === 'auto' && layout !== 'tree') budget = Math.round(16 * Math.max(1, view.k) ** 1.6);
    const turned = layout === 'tree' && upright;
    const boxes: (readonly [number, number, number, number])[] = [];
    for (const point of order) {
      const must = forced.has(point.id);
      if (!must && budget <= 0) continue;
      if (point.sx < -200 || point.sx > width + 200 || point.sy < -40 || point.sy > height + 40) continue;
      // In 3D the dots are the picture: only a page with a branch of its own is named, the rest when pointed at
      if (!must && !flat && options.names === 'auto' && point.kids < 5) continue;
      const text = point.hidden > 0 ? `${point.name} (+${String(point.hidden)})` : point.name;
      if (point.textWidth === 0) point.textWidth = ctx.measureText(text).width;
      const gap = point.sr + 5;
      // In a tree a page with pages under it carries its name before the dot, a leaf after it
      const before = layout === 'tree' && (point.kids > 0 ? sign > 0 : sign < 0);
      const side = before ? -1 : 1;
      const from = side < 0 ? -gap - point.textWidth : gap;
      const box: readonly [number, number, number, number] = turned
        ? [point.sx - 7, point.sy + from, point.sx + 7, point.sy + from + point.textWidth]
        : [point.sx + from, point.sy - 7, point.sx + from + point.textWidth, point.sy + 7];
      if (
        options.names !== 'all' &&
        boxes.some((other) => box[0] < other[2] + 4 && box[2] > other[0] - 4 && box[1] < other[3] && box[3] > other[1])
      ) {
        continue;
      }
      boxes.push(box);
      if (!must) budget -= 1;
      ctx.save();
      ctx.translate(point.sx, point.sy);
      if (turned) ctx.rotate(Math.PI / 2);
      // While a page is pointed at, the names of the pages it does not link with step back
      ctx.globalAlpha = (must ? 1 : Math.min(1, point.alpha) * point.fog) * (active === null ? 1 : 0.3);
      words(text, side * gap, 0, must ? fills.strong : fills.text, side < 0 ? 'right' : 'left');
      ctx.restore();
    }
  }

  /** The name of the page in hand and what it is, on a filled plate so it reads over anything. */
  function plate(point: GraphPoint, above: boolean): void {
    const facts = read().words.facts(point.id);
    ctx.font = `600 ${String(NAME_SIZE)}px ${font}`;
    const wideName = ctx.measureText(point.name).width;
    ctx.font = `${String(NAME_SIZE - 1)}px ${font}`;
    const wide = Math.max(wideName, ctx.measureText(facts).width) + 14;
    // Above the page in the middle of a fan, where no link runs; beside a page that is only pointed at
    const left = clamp(
      above ? point.sx - wide / 2 : point.sx + point.sr + 8,
      8,
      Math.max(8, width - dock() - wide - 8),
    );
    const upper = clamp(above ? point.sy - point.sr - 46 : point.sy - 18, top(), height - MAP_FOOT - 40);
    ctx.globalAlpha = 1;
    ctx.fillStyle = fills.mark;
    ctx.beginPath();
    ctx.roundRect(left, upper, wide, 36, 4);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = fills.onMark;
    ctx.fillText(facts, left + 7, upper + 25);
    ctx.font = `600 ${String(NAME_SIZE)}px ${font}`;
    ctx.fillText(point.name, left + 7, upper + 11);
    ctx.font = `${String(NAME_SIZE)}px ${font}`;
  }

  function ring(point: GraphPoint, show: number, tone: string, wide: number, gap: number): void {
    ctx.globalAlpha = Math.max(show, 0.6);
    ctx.strokeStyle = tone;
    ctx.lineWidth = wide;
    ctx.beginPath();
    ctx.arc(point.sx, point.sy, point.sr + gap, 0, Math.PI * 2);
    ctx.stroke();
  }

  function draw(now: number): void {
    const props = read();
    const { options, light } = props;
    const matcher = patternOf(options.match);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    if (solid) {
      ctx.fillStyle = fills.ground;
      ctx.fillRect(0, 0, width, height);
    }
    const chosen = light === null && current.selected !== null ? (byId.get(current.selected) ?? null) : null;
    const focused = fan ? chosen : null;
    const pointed = focused === null && hover?.page !== undefined ? hover.page : null;
    // A selected page without a fan keeps its plate while nothing else is pointed at; so does the page the keys stand on
    const active = focused ?? pointed ?? chosen ?? cursor;
    const linked = active === null ? { sources: [], targets: [] } : linkedOf(active);
    const around = new Set([...linked.sources, ...linked.targets]);
    // A slow drift keeps the graph alive while the pointer is on it; the page in hand holds still
    const drifting = !still() && pointer !== null && press === null;
    for (const point of points) {
      project(point, drifting && point !== active && point !== held ? now / 1000 : 0);
      point.near =
        pointer !== null && press === null && !fan
          ? Math.max(0, 1 - Math.hypot(point.sx - pointer[0], point.sy - pointer[1]) / REACH)
          : 0;
    }
    if (active !== null) active.sr *= 1.35;
    // The way from the root to the page under the pointer
    const trail = new Set<string>();
    for (let step = pointed; step !== null; step = step.up) trail.add(step.id);

    ctx.lineCap = 'round';
    ctx.strokeStyle = fills.line;
    ctx.lineWidth = options.width;
    const lighted = light !== null && light.pairs.length > 0;
    // The lines of a tree run side by side for a long way: lighter, or they close into a dark band
    const quiet = options.opacity * (layout === 'tree' ? 0.55 : 1) * (active !== null || lighted ? 0.45 : 1);
    // Around a selected page only its links are drawn
    if (!fan) {
      for (const point of points) {
        if (point.up === null) continue;
        const show = Math.min(point.alpha, point.up.alpha) * Math.min(point.fog, point.up.fog);
        if (show < 0.02) continue;
        ctx.globalAlpha = quiet * show;
        ctx.beginPath();
        branchLine(point.up, point);
        ctx.stroke();
      }
    }
    if (trail.size > 1) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = fills.mark;
      ctx.lineWidth = Math.max(2, options.width + 1);
      ctx.beginPath();
      for (const point of points) {
        if (point.up !== null && trail.has(point.id)) branchLine(point.up, point);
      }
      ctx.stroke();
    }
    if (active !== null) {
      for (const other of linked.sources) linkLine(other, active, true);
      for (const other of linked.targets) linkLine(active, other, false);
    }
    for (const [from, to] of light?.pairs ?? []) {
      const a = byId.get(from);
      const b = byId.get(to);
      if (a !== undefined && b !== undefined) linkLine(a, b, light?.inside.has(to) === true);
    }
    ctx.setLineDash([]);

    // Far dots first in 3D; otherwise the big ones first, so a small page is never under a big one
    const order = [...points].sort((a, b) => (flat ? b.r - a.r : b.sz - a.sz));
    for (const point of order) {
      if (point.alpha < 0.02) continue;
      if (point.sx < -30 || point.sx > width + 30 || point.sy < -30 || point.sy > height + 30) continue;
      const inLight = active === null || point === active || around.has(point);
      const show = point.alpha * point.fog * (inLight ? 1 : 0.4);
      ctx.globalAlpha = show;
      ctx.beginPath();
      ctx.arc(point.sx, point.sy, point.sr, 0, Math.PI * 2);
      if (!flat && !point.hollow && point.sr > 2.5) {
        const shade = ctx.createRadialGradient(
          point.sx - point.sr * 0.35,
          point.sy - point.sr * 0.4,
          point.sr * 0.1,
          point.sx,
          point.sy,
          point.sr,
        );
        shade.addColorStop(0, fills.shine);
        shade.addColorStop(0.35, point.colour);
        shade.addColorStop(1, point.colour);
        ctx.fillStyle = shade;
      } else ctx.fillStyle = point.colour;
      ctx.fill();
      if (point.hollow || point.rim !== null) {
        ctx.setLineDash(point.kind === 'unreached' ? [3, 3] : []);
        ctx.strokeStyle = point.rim ?? fills.rim;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (point.sr > 3 && flat) {
        ctx.strokeStyle = fills.ground;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // Near the pointer a dot brightens
      if (point.near > 0 && point !== active) {
        ctx.globalAlpha = show * point.near * 0.5;
        ctx.fillStyle = fills.strong;
        ctx.fill();
      }
      // A folded branch, an address the pattern matches, the page in hand and the pages it links with carry a ring
      if (point.hidden > 0) ring(point, show, fills.fold, 2, 1);
      if (matcher !== null && point.path !== '' && matcher.test(point.path)) ring(point, show, fills.mark, 2, 3);
      if (point === active) ring(point, show, fills.strong, 1.75, 3.5);
      else if (around.has(point)) ring(point, show, fills.strong, 1, 3);
    }

    ctx.font = `${String(NAME_SIZE)}px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (focused === null) drawNames(active, around, trail);
    // The pages the page in hand links with are always named; around a selected page the names stand outside the fan
    for (const point of around) {
      if (point.alpha < 0.5) continue;
      const leftward = focused !== null && point.sx < focused.sx;
      ctx.globalAlpha = point.alpha;
      words(
        point.name,
        point.sx + (leftward ? -1 : 1) * (point.sr + 6),
        point.sy,
        fills.strong,
        leftward ? 'right' : 'left',
      );
    }
    if (focused !== null) {
      const [cx, cy] = centre();
      const spots = chips.map((chip) => {
        const [x, y, , near] = flat ? [chip.world[0], chip.world[1], 0, 1] : turn(...chip.world);
        return {
          x: cx + (x * near - view.x) * view.k,
          y: cy + (y * near - view.y) * view.k,
          label: props.words.chip(chip.count),
        };
      });
      // On a narrow canvas two chips on one line would run into each other: their words give way
      const labels = fitChipLabels(spots, (text) => ctx.measureText(text).width, 6);
      for (const [at, chip] of chips.entries()) {
        const { x: sx, y: sy } = spots[at] ?? { x: 0, y: 0 };
        const label = labels[at] ?? props.words.chip(chip.count);
        const wide = ctx.measureText(label).width;
        chip.box = [sx - wide / 2 - 6, sy - 10, sx + wide / 2 + 6, sy + 10];
        ctx.globalAlpha = 1;
        words(label, sx, sy, hover?.chip === chip ? fills.strong : fills.text, 'center');
      }
      if (fanOutside > 0) {
        ctx.globalAlpha = 1;
        words(props.words.outside(fanOutside), (width - dock()) / 2, height - MAP_FOOT - 22, fills.text, 'center');
      }
    }
    if (active !== null && active.alpha > 0.5) plate(active, focused !== null);
    ctx.globalAlpha = 1;
  }

  function hit(sx: number, sy: number): Hover | null {
    let page: GraphPoint | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const point of points) {
      if (point.alpha < 0.5) continue;
      const d = Math.hypot(point.sx - sx, point.sy - sy);
      const reach = Math.max(point.sr, 5) + 4;
      // Of two dots under the pointer the nearer one in 3D
      const rank = d / reach + (flat ? 0 : point.sz / (scene * 4));
      if (d <= reach && rank < nearest) {
        nearest = rank;
        page = point;
      }
    }
    if (page !== null) return { page };
    const inBox = ({ box }: GraphChip): boolean =>
      box !== null && sx >= box[0] && sx <= box[2] && sy >= box[1] && sy <= box[3];
    const found = fan ? chips.find(inBox) : undefined;
    return found === undefined ? null : { chip: found };
  }
  const setCursor = (): void => {
    canvas.style.cursor = press?.moved === true ? 'grabbing' : hover === null ? 'default' : 'pointer';
  };

  function tick(now: number): void {
    raf = 0;
    // After a rest the clock has run on: a frame never counts for more than a thirtieth of a second
    const seconds = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    const props = read();
    // A drawer or a menu over the graph takes the pointer without the canvas hearing of it
    if (pointer !== null && press === null && props.blocked?.() === true) {
      pointer = null;
      hover = null;
    }
    let moving = false;
    if (goalView !== null) {
      const ease = Math.min(1, seconds * 9);
      view = {
        ...view,
        k: view.k + (goalView.k - view.k) * ease,
        x: view.x + (goalView.x - view.x) * ease,
        y: view.y + (goalView.y - view.y) * ease,
      };
      const near = Math.hypot(goalView.x - view.x, goalView.y - view.y) * view.k < 0.5;
      if (Math.abs(goalView.k / view.k - 1) < 0.002 && near) {
        view = { ...view, k: goalView.k, x: goalView.x, y: goalView.y };
        goalView = null;
      } else moving = true;
    }
    // A fan faces the reader, so the graph does not turn by itself behind it
    if (now < turnUntil && press === null && !fan) {
      view = { ...view, yaw: view.yaw + seconds * 0.25 };
      moving = true;
    }
    // The pages move under a still pointer too (a fan opens, a layout changes): what is pointed at follows
    if (pointer !== null && press === null) {
      hover = hit(pointer[0], pointer[1]);
      setCursor();
    }
    // Zoomed, moved or turned with a fan open: the fan keeps its place and size on the canvas
    if (fan && fanView !== viewMark()) retarget();
    if (still()) {
      for (const point of points) {
        if (point !== held) [point.x, point.y, point.z, point.vx, point.vy] = [point.tx, point.ty, point.tz, 0, 0];
        point.alpha = point.goal;
      }
    } else {
      const [x, y] = pointer === null ? [0, 0] : toWorld(pointer[0], pointer[1]);
      // The pointer stirs the overview only, and only on the flat canvas: around a selected page everything keeps its place
      const push =
        pointer !== null && press === null && !fan && flat
          ? { x, y, radius: REACH / view.k, push: NUDGE / view.k }
          : null;
      const energy = stepMotion(points, seconds, { pointer: push, held, calm: hover?.page ?? null });
      if (push === null && energy * view.k * view.k > 4) moving = true;
      const ease = Math.min(1, seconds * 8);
      for (const point of points) {
        if (Math.abs(point.tz - point.z) < 0.3) point.z = point.tz;
        else {
          point.z += (point.tz - point.z) * ease;
          moving = true;
        }
        if (Math.abs(point.goal - point.alpha) < 0.01) point.alpha = point.goal;
        else {
          point.alpha += (point.goal - point.alpha) * ease;
          moving = true;
        }
      }
    }
    draw(now);
    // The drift runs only while the pointer is on the graph, so a graph nobody looks at costs nothing
    if (moving || (pointer !== null && !still())) wake();
  }
  function wake(): void {
    if (raf === 0) raf = requestAnimationFrame(tick);
  }
  /** Where the reader looks, for the next time this picture is drawn. */
  function keep(): void {
    if (fitted) keptViews.delete(viewKey);
    else {
      keptViews.delete(viewKey);
      keptViews.set(viewKey, { ...view });
      // The oldest views are forgotten
      for (const key of [...keptViews.keys()].slice(0, -KEPT_VIEWS)) keptViews.delete(key);
    }
  }

  const zoomBy = (factor: number): void => {
    fitted = false;
    moveView({ ...view, k: clamp((goalView ?? view).k * factor, GRAPH_ZOOM.min, GRAPH_ZOOM.max) }, true);
  };
  const fit = (): void => {
    const next = homeView();
    fitted = next.fits;
    moveView(next, true);
  };

  // -----------------------------------------------------------------------------------------------
  // Pointer and keys

  const spot = (event: MouseEvent): readonly [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  function onDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const at = spot(event);
    canvas.setPointerCapture(event.pointerId);
    press = { at, view: { ...view }, target: hit(at[0], at[1]), moved: false, shift: event.shiftKey };
    goalView = null;
    turnUntil = 0;
    read().onPress?.();
  }
  function onMove(event: PointerEvent): void {
    pointer = spot(event);
    if (press === null) {
      hover = hit(pointer[0], pointer[1]);
      setCursor();
      wake();
      return;
    }
    const [dx, dy] = [pointer[0] - press.at[0], pointer[1] - press.at[1]];
    if (!press.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return;
    press.moved = true;
    const grabbed = press.target?.page ?? null;
    if (grabbed !== null && flat && !fan) {
      // The page goes with the pointer, and the pages of its branch follow part of the way
      held = grabbed;
      const [x, y] = toWorld(pointer[0], pointer[1]);
      retarget();
      [grabbed.x, grabbed.y, grabbed.vx, grabbed.vy] = [x, y, 0, 0];
      for (const other of points) {
        if (other.up !== grabbed && grabbed.up !== other) continue;
        other.tx = other.hx + (x - grabbed.hx) * FOLLOW;
        other.ty = other.hy + (y - grabbed.hy) * FOLLOW;
      }
    } else if (!flat && !press.shift) {
      view = {
        ...view,
        yaw: press.view.yaw + dx * 0.006,
        pitch: clamp(press.view.pitch + dy * 0.006, -1.45, 1.45),
      };
    } else {
      view = { ...view, x: press.view.x - dx / view.k, y: press.view.y - dy / view.k };
      fitted = false;
    }
    setCursor();
    wake();
  }
  function onUp(event: PointerEvent): void {
    if (press === null) return;
    const { target, moved } = press;
    press = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    const props = read();
    if (moved) {
      if (held !== null && props.options.fix && layout === 'diagram') {
        // The page stays where it was dropped, until the setting is turned off or the layout is worked out again
        const moves = dropped.get(placesKey) ?? new Map<string, Place3>();
        moves.set(held.id, [held.x, held.y, 0]);
        dropped.set(placesKey, moves);
        [held.hx, held.hy] = [held.x, held.y];
      }
      held = null;
      retarget();
      keep();
    } else if (target?.chip !== undefined) props.onMore(target.chip.side);
    else if (target?.page !== undefined) {
      const { page } = target;
      if (page.kind === 'page') {
        window.clearTimeout(clickTimer);
        clickTimer = window.setTimeout(() => {
          const now = read();
          now.onSelect(now.focus.selected === page.id && now.light === null ? null : page.id);
        }, CLICK_WAIT);
      }
    } else props.onSelect(null);
    const at = spot(event);
    hover = hit(at[0], at[1]);
    setCursor();
    wake();
  }
  // A gesture the browser took away is no click: the page in hand goes home
  function onCancel(): void {
    press = null;
    held = null;
    retarget();
  }
  function onLeave(): void {
    if (press !== null) return;
    pointer = null;
    hover = null;
    setCursor();
    wake();
  }
  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const [sx, sy] = spot(event);
    const [cx, cy] = centre();
    const k = clamp(view.k * Math.exp(-event.deltaY * 0.0015), GRAPH_ZOOM.min, GRAPH_ZOOM.max);
    // On the flat canvas the spot under the pointer stays under the pointer
    const slide = flat ? 1 / view.k - 1 / k : 0;
    view = { ...view, k, x: view.x + (sx - cx) * slide, y: view.y + (sy - cy) * slide };
    goalView = null;
    fitted = false;
    turnUntil = 0;
    sayZoom();
    wake();
  }
  function onDouble(event: MouseEvent): void {
    const at = spot(event);
    const target = hit(at[0], at[1])?.page;
    if (target === undefined || (tree.children.get(target.id) ?? []).length === 0 || target.id === root) return;
    window.clearTimeout(clickTimer);
    read().onFold(target.id);
  }
  function onMenu(event: MouseEvent): void {
    event.preventDefault();
    const [x, y] = spot(event);
    read().onMenu({ id: hit(x, y)?.page?.id ?? null, x, y });
  }
  /** Arrow keys, Enter, plus, minus and the menu key on the focused graph. */
  function onHostKey(event: KeyboardEvent): void {
    if (event.target !== host || event.altKey || event.ctrlKey || event.metaKey) return;
    const props = read();
    const arrow = ARROWS[event.key];
    if (arrow !== undefined) {
      event.preventDefault();
      // A section is a stop too: its menu folds it and shows its branch alone
      const shownNow = points.filter((point) => point.alpha >= 0.5 && (!fan || point.kind === 'page'));
      const at = (props.focus.selected === null ? cursor : byId.get(props.focus.selected)) ?? null;
      // The first press lands on the root, or the first page under it
      const place = (point: GraphPoint): { id: string; x: number; y: number } => ({
        id: point.id,
        x: point.sx,
        y: point.sy,
      });
      const next =
        at === null ? shownNow[0] : byId.get(nearestInDirection(place(at), shownNow.map(place), arrow) ?? '');
      if (next === undefined) return;
      if (fan) props.onSelect(next.id);
      else {
        cursor = next;
        say(next.kind === 'page' ? props.describe(next.id) : `${next.name}. ${props.words.facts(next.id)}`);
        wake();
      }
      return;
    }
    if (event.key === 'Enter' && cursor?.kind === 'page') {
      event.preventDefault();
      props.onSelect(cursor.id);
    } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      const at = cursor ?? (props.focus.selected === null ? null : (byId.get(props.focus.selected) ?? null));
      if (at === null) return;
      event.preventDefault();
      props.onMenu({ id: at.id, x: at.sx, y: at.sy });
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(KEY_ZOOM);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / KEY_ZOOM);
    }
  }

  function size(): void {
    const next = [Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), window.devicePixelRatio || 1];
    if (next[0] === width && next[1] === height && next[2] === ratio && canvas.width > 0 && sized) return;
    sized = true;
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${String(width)}px`;
    canvas.style.height = `${String(height)}px`;
    if (fitted) moveView(homeView(), false);
    // The fan of a selected page is built for the size of the canvas
    retarget();
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDouble);
  canvas.addEventListener('contextmenu', onMenu);
  host.addEventListener('keydown', onHostKey);
  // Every colour is a token read at draw time: a switch of theme repaints
  const theme = new MutationObserver(() => {
    paint();
    wake();
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  // Where the dots start: where they stood in the last picture of this crawl, so one layout flows into the next;
  // a crawl seen for the first time opens from its root
  const stood = rest.data === first.dataKey ? rest : null;
  // The keys stay on the page they stood on: a fold from its menu lays the picture out again
  cursor = byId.get(stood?.cursor ?? '') ?? null;
  const opening = stood === null && !still();
  const start = points[0];
  for (const point of points) {
    let from = stood?.at.get(point.id);
    // A page that comes into view grows out of the page it hangs under
    for (let up = point.up; from === undefined && up !== null && stood !== null; up = up.up) from = stood.at.get(up.id);
    if (from === undefined && opening && start !== undefined) from = [start.hx, start.hy, start.hz];
    [point.x, point.y, point.z] = from ?? [point.hx, point.hy, point.hz];
  }
  turnUntil = !flat && opening ? performance.now() + TURN_MS : 0;
  paint();
  const saved = keptViews.get(viewKey);
  if (saved !== undefined) {
    view = { ...saved };
    fitted = false;
  }
  size();
  // A later picture of the same crawl eases to its view from where the reader looked at the last one
  if (saved === undefined && stood !== null && stood.view !== null) {
    // In 3D the way the reader turned the graph is kept too
    view = { ...stood.view };
    moveView(homeView(), true);
  }
  const resizer = new ResizeObserver(size);
  resizer.observe(host);
  sayZoom();

  return {
    handle: {
      zoomBy,
      fit,
      frame: (ids) => {
        const lit = ids.flatMap((id) => byId.get(id) ?? []);
        if (lit.length === 0 || fan) return;
        fitted = false;
        moveView(
          frameOf(
            lit.map((point) => [point.hx, point.hy, point.hz]),
            160,
            2.5,
          ),
          true,
        );
      },
      // The whole graph on the theme's ground, drawn at up to four times the screen's pixels: sharp when zoomed into
      save: (fileName) => {
        const kept = { ratio, view, goalView };
        const whole = frameOf(points.map((point) => [point.hx, point.hy, point.hz]));
        ratio = exportRatio(width, height, ratio);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        view = { ...view, k: whole.k, x: whole.x, y: whole.y };
        goalView = null;
        solid = true;
        draw(performance.now());
        solid = false;
        savePng(canvas, fileName);
        ({ ratio, view, goalView } = kept);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        draw(performance.now());
      },
      screenOf: (id) => {
        const point = byId.get(id);
        return point === undefined || point.alpha < 0.5 ? null : [point.sx, point.sy];
      },
    },
    retarget: () => {
      const before = current.selected;
      retarget();
      // The docked panel takes the right side: a graph that is shown whole keeps to what it leaves
      if (fitted && !fan) moveView(homeView(), true);
      // A selected page with no link stays in the graph: it comes into view
      const lone = !fan && current.selected !== null ? byId.get(current.selected) : undefined;
      if (lone !== undefined && flat && current.selected !== before && read().light === null) {
        fitted = false;
        moveView({ k: Math.max(view.k, 0.8), x: lone.hx, y: lone.hy }, true);
      }
    },
    repaint: () => {
      for (const point of points) resize(point);
      paint();
      wake();
    },
    destroy: () => {
      keep();
      rest = {
        data: first.dataKey,
        at: new Map(points.map((point) => [point.id, [point.x, point.y, point.z]])),
        view: fan ? null : { ...view },
        cursor: cursor?.id ?? null,
      };
      window.clearTimeout(clickTimer);
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
      resizer.disconnect();
      theme.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDouble);
      canvas.removeEventListener('contextmenu', onMenu);
      host.removeEventListener('keydown', onHostKey);
    },
  };
}

/** Forgets the places and views kept between pictures (Reset in the settings, and tests). */
export function forgetGraphPlaces(): void {
  keptPlaces.clear();
  dropped.clear();
  keptViews.clear();
}

export function LinkGraphCanvas(props: LinkGraphCanvasProps): ReactElement {
  const { dataKey, treeKey, tree, shown, layout, linksIn, linksOut, nameOf, pathOf, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  const engine = useRef<Engine | null>(null);
  const [said, setSaid] = useState('');

  useEffect(() => {
    latest.current = props;
  });

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (factor) => engine.current?.handle.zoomBy(factor),
      fit: () => engine.current?.handle.fit(),
      frame: (ids) => engine.current?.handle.frame(ids),
      save: (fileName) => engine.current?.handle.save(fileName),
      screenOf: (id) => engine.current?.handle.screenOf(id) ?? null,
    }),
    [],
  );

  // A new picture: another tree, other nodes in view, another layout, or a setting the places depend on
  const { size, length, orient } = props.options;
  useEffect(() => {
    const canvasNode = canvas.current;
    const hostNode = host.current;
    if (canvasNode === null || hostNode === null) return undefined;
    latest.current = props;
    const made = createEngine(canvasNode, hostNode, () => latest.current, setSaid);
    engine.current = made;
    return () => {
      made?.destroy();
      engine.current = null;
    };
    // `props` is read through `latest`; only what makes a new picture restarts the engine
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey, treeKey, tree, shown, layout, linksIn, linksOut, nameOf, pathOf, size, length, orient]);

  // What changes without a new picture: the light, the selection, the room the panel takes
  const { focus, light, panelRoom, topRoom, reducedMotion, describe } = props;
  useEffect(() => {
    engine.current?.retarget();
  }, [focus, light, panelRoom, topRoom, reducedMotion]);

  // What only repaints: colours, the size of the dots, the lines, the names, the ring
  const { options, colourBy, styleOf } = props;
  useEffect(() => {
    engine.current?.repaint();
  }, [options, colourBy, styleOf]);

  // A page that is selected is said aloud; the keys say the page they stand on
  const spoken = focus.selected === null ? said : describe(focus.selected);

  return (
    <div className="absolute inset-0">
      {/* A focusable group, not an image: the keys move between pages. The sentence is its name. */}
      <div
        ref={host}
        role="group"
        // The graph takes the arrow keys, Enter, plus and minus while it has focus
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label={props.label}
        className="absolute inset-0 outline-none focus-visible:focus-ring-inset"
      >
        <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 touch-none" />
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {spoken}
      </p>
    </div>
  );
}
