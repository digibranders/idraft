/* global document, window, getComputedStyle, ResizeObserver, MutationObserver, requestAnimationFrame, cancelAnimationFrame, performance */
/**
 * Internal links, Link map, graph style: the whole crawl as a tree, drawn six ways on one canvas.
 *
 * Two trees (il-graph-layout.js):
 * - By crawl path: the home page in the middle, every page under the page that first led the crawl to it. The
 *   lines are that one shortest way, not every link, which is what keeps a whole site readable.
 * - By address: the addresses part by part, so pages of one section (and usually one template) stand together.
 *
 * Three layouts of either tree: a diagram, the same in three dimensions, and a tree graph in rows and columns.
 *
 * It behaves as the Hubs style does (il-map-trial.js), with the same motion (il-map-trial-layout.js):
 * - Pages have a home and spring back to it. Dragging a page pulls its branch along. Near the pointer the dots
 *   brighten and give way a little.
 * - Pointing at a page lights its editorial links (in: green and dotted, out: blue and solid), names the pages it
 *   links with, and marks its way back to the home page.
 * - A click puts the page in the middle with the pages that link to it on the left and the pages it links to on
 *   the right; every other page leaves. A click on the background or Escape brings the graph back.
 * - Scroll zooms, a drag on the background moves the graph (in 3D it turns it). Reduced motion places everything at
 *   once.
 *
 * The colours are the product's own: a page has the colour of its tier (or section), as everywhere on the Link
 * map; an address that cannot be indexed is red. A right-click offers the branch alone, folding, and the links of
 * a whole branch.
 *
 * The canvas has no keyboard way in: All pages, under Pages, lists the same addresses with the same facts.
 */
import { checkRow, copyText, icon, selectField } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { fitChipLabels } from './il-chip-fit.js';
import { exportRatio, savePng } from './il-save-image.js';
import { palette } from './il-map-trial.js';
import { columnLayout, stepMotion } from './il-map-trial-layout.js';
import { FOLDER, UNREACHED, crawlTree, createSim, sectionTree, seed, settle, tidyTree, visible } from './il-graph-layout.js';

const ZOOM = { min: 0.08, max: 8 };
// Width of the list of a selected page, docked on the right by il-map.js: the graph is centred in what it leaves
const DOCK = 320;
// Room the bar on top and the foot of the canvas take
const TOP = 56;
const FOOT = 52;
const DIM = 0.14;
const IN_DASH = [1, 5];
const NAME_SIZE = 11;
// Tree graph: pixels between two levels and between two rows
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
// How far a zoom spreads a fan out, or packs it in, from the way it opened
const FAN_SCALE = { min: 0.7, max: 2.5 };
const NAME_ROOM = 235;
// A graph in 3D opened for the first time turns slowly for this long, so its depth shows
const TURN_MS = 3200;
const SIZES = [['depth', 'Clicks from home'], ['in', 'Links in'], ['out', 'Links out']];
const SIZE_WORD = { depth: 'clicks from home', in: 'links in', out: 'links out' };
const COLOURS = [['tier', 'Tier'], ['section', 'Section'], ['depth', 'Clicks from home'], ['status', 'Status code']];
const NAMES = [['auto', 'The main ones'], ['all', 'All'], ['none', 'On hover only']];
const ORIENTS = [['lr', 'Left to right'], ['tb', 'Top to bottom'], ['rl', 'Right to left'], ['bt', 'Bottom to top']];
const STATUS_LEGEND = [['chart-positive', 'Indexable'], ['warning-solid', 'Not indexable'], ['chart-3', 'Redirect'], ['negative-solid', 'Error']];
const ITEM = 'flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left type-body text-foreground whitespace-nowrap hover:bg-surface-hover focus-visible:focus-ring';
const FLOAT = 'rounded-md border border-border bg-surface-elevated shadow-popover';

const DEFAULTS = { size: 'depth', level: 0, dot: 1, length: 1, opacity: 0.7, width: 1, names: 'auto', fix: false, match: '', orient: 'lr' };
// What survives a redraw of the page: the reader's choices, the branch in view, and where every dot came to rest
// The toolbar of the map sets `view` and `format` here, then redraws the map
export const graphOptions = { view: 'section', format: 'force', colour: 'tier', ...DEFAULTS };
const opts = graphOptions;
const nav = { stack: [null], at: 0 };
// Folded branches, per tree; the tree graph has its own, because it starts with its big branches folded
const folded = new Map();
// A tree graph gives every page a row, so a page with more pages under it than this starts folded there:
// the first screen shows the root and the names of its first level, not a wedge of lines
const TREE_FOLD = 12;
// The homes a layout worked out, the pages the reader dropped somewhere else, and where the reader looked
const keptPlaces = new Map();
const dropped = new Map();
const keptViews = new Map();
// Where the dots stood when the page was last redrawn: the same picture comes back without opening again
let rest = { key: '', at: new Map() };
let overlay = null;
let openBox = '';
let lastData = '';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const count = (number) => number.toLocaleString('en-US');
const addresses = (number) => `${count(number)} ${number === 1 ? 'address' : 'addresses'}`;
const isOk = (page) => page.status === 200 && page.indexable && !page.redirect;

function statusText(page) {
  if (page.redirect || (page.status >= 300 && page.status < 400)) return `Redirect (${page.status})`;
  if (page.status >= 400) return `Error ${page.status}`;
  if (!page.indexable) return page.reason === 'canonical' ? 'Not indexable: its canonical is another page' : 'Not indexable';
  return 'Indexable';
}

function statusToken(page) {
  if (page.redirect || (page.status >= 300 && page.status < 400)) return 'chart-3';
  if (page.status >= 400) return 'negative-solid';
  return page.indexable ? 'chart-positive' : 'warning-solid';
}

/**
 * @param {{
 *   stage: HTMLElement, host: HTMLElement, dataKey: string,
 *   pages: Array<{id: string, path: string, title: string, status: number, indexable: boolean, redirect?: string, reason?: string}>,
 *   links: Array<{from: string, to: string, placement: string, rel?: string}>, home: string, hostName: string,
 *   groups: Array<{label: string, token: string, outline?: string}>, groupOf: (id: string) => { token: string, outline?: string } | null,
 *   groupBy: string, setGroupBy: (key: string) => void, nameOf: (page: object) => string,
 *   focus: () => { selected: string | null, lit: Set<string> | null, searching?: boolean }, select: (id: string | null) => void,
 *   canSelect: (id: string) => boolean, controlClass: string, reducedMotion: () => boolean, blocked: () => boolean,
 *   escapeRest: () => void, panelOpen: () => boolean, more: (side: 'left' | 'right') => void,
 *   details: (id: string) => void, journey: (id: string) => void,
 * }} deps
 * @returns {{ changed: () => void, frameLit: () => void, destroy: () => void }}
 */
export function mountGraph({ stage, host, dataKey, pages, links, home, hostName, groups, groupOf, groupBy, setGroupBy, nameOf, focus, select, canSelect, controlClass, reducedMotion, blocked, escapeRest, panelOpen, more, details, journey }) {
  if (opts.colour === 'tier' || opts.colour === 'section') opts.colour = groupBy;
  // Another crawl has other pages: the branch in view and the folds of the last one mean nothing here
  if (dataKey !== lastData) {
    lastData = dataKey;
    nav.stack = [null];
    nav.at = 0;
    folded.clear();
    overlay = null;
  }
  // The canvas follows the theme of the page, always
  const night = () => document.documentElement.classList.contains('dark');
  const colour = palette(stage);
  const font = getComputedStyle(stage).fontFamily;
  const canvas = el('canvas', 'absolute inset-0');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.touchAction = 'none';
  host.append(canvas);
  const ctx = canvas.getContext('2d');

  const pageById = new Map(pages.map((page) => [page.id, page]));
  // Editorial links, one per pair of pages: what pointing at a page lights and what a selected page fans out
  const linksIn = new Map(pages.map((page) => [page.id, new Set()]));
  const linksOut = new Map(pages.map((page) => [page.id, new Set()]));
  links.forEach((link) => {
    if (link.placement !== 'content' || link.from === link.to || !linksIn.has(link.to) || !linksOut.has(link.from)) return;
    linksIn.get(link.to).add(link.from);
    linksOut.get(link.from).add(link.to);
  });
  const trees = { crawl: crawlTree({ pages, links, home }), section: sectionTree({ pages, home }) };
  const lost = (id) => trees.crawl.parent.get(id) === UNREACHED;
  const folds = () => {
    const name = opts.format === 'tree' ? `${opts.view}|tree` : opts.view;
    if (!folded.has(name)) {
      const big = opts.format === 'tree' ? [...trees[opts.view].children].filter(([id, kids]) => id !== home && kids.length > TREE_FOLD).map(([id]) => id) : [];
      folded.set(name, new Set(big));
    }
    return folded.get(name);
  };

  let width = 1;
  let height = 1;
  let ratio = 1;
  let tree = trees.crawl;
  let shown = null;
  let points = [];
  let byId = new Map();
  let view = { k: 1, x: 0, y: 0, yaw: 0.5, pitch: -0.35 };
  let goalView = null;
  let fitted = true;
  let turnUntil = 0;
  let scene = 1;
  let mid = [0, 0, 0];
  let current = focus();
  // True while a selected page stands in the middle with its links fanned out around it
  let fan = false;
  let light = { pairs: [], inside: new Set(), lit: null };
  let chips = [];
  let fanView = '';
  let fanOutside = 0;
  // The zoom a fan opened at, and the page it opened for: zooming then spreads it out or packs it in from there
  let fanBase = 1;
  let fanFor = '';
  let pointer = null;
  let hover = null;
  let press = null;
  let held = null;
  let raf = 0;
  let last = 0;
  let solid = false;
  let clickTimer = 0;
  let matcher = null;
  let fills = {};

  const flat = () => opts.format !== '3d';
  const rootNow = () => {
    const root = nav.stack[nav.at];
    return root && tree.parent.has(root) ? root : null;
  };
  const key = () => `${dataKey}|${opts.view}|${opts.format}|${rootNow() ?? ''}`;
  const dock = () => (panelOpen() ? DOCK : 0);
  const centre = () => [(width - dock()) / 2, (height + TOP - FOOT) / 2];
  const viewMark = () => `${view.k}|${view.x}|${view.y}|${view.yaw}|${view.pitch}|${width}|${height}`;

  // -----------------------------------------------------------------------------------------------
  // What is drawn

  function metaOf(id) {
    if (id === UNREACHED) return { kind: 'lost', name: 'Not reached from the home page', path: '' };
    if (id.startsWith(FOLDER)) {
      const path = trees.section.folders.get(id);
      return { kind: 'folder', name: `/${path.split('/').pop()}`, path };
    }
    const page = pageById.get(id);
    return { kind: 'page', page, name: id === home ? hostName : nameOf(page), path: page.path };
  }

  /** What the plate of a page says under its name. */
  function factsOf(point) {
    const { meta, id } = point;
    if (meta.kind === 'folder') return `A section, not a page, ${addresses(tree.children.get(id).length)} under it`;
    if (meta.kind === 'lost') return `${addresses(tree.children.get(id).length)} no followed link leads to`;
    const steps = trees.crawl.depth.get(id);
    const reach = id === home ? 'The home page' : lost(id) ? 'Not reached from the home page' : `${steps} ${steps === 1 ? 'click' : 'clicks'} from home`;
    return `${reach}, ${statusText(meta.page).toLowerCase()}, ${count(linksIn.get(id).size)} in and ${count(linksOut.get(id).size)} out`;
  }

  function radiusOf(point) {
    let base = 3;
    if (opts.size === 'depth') base = [11, 7.5, 5.2, 4.2, 3.6][point.rel] ?? 3.2;
    else if (point.meta.kind === 'page') base = Math.min(20, 3 + 1.5 * Math.sqrt((opts.size === 'in' ? linksIn : linksOut).get(point.id).size));
    return base * opts.dot;
  }

  /** The colours of the theme in force, and from them the colour of every dot. */
  function paint() {
    colour.forget();
    const rgb = (name) => colour(name).match(/\d+/g).map(Number);
    const mix = (a, b, t) => `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * t)).join(', ')})`;
    const ground = rgb('surface-subtle');
    const brand = rgb('chart-1');
    fills = {
      ground: colour('surface-subtle'), surface: colour('surface'), line: colour('foreground-tertiary'), text: colour('foreground-secondary'), strong: colour('foreground'),
      rim: colour('border-strong'), fold: colour('warning-solid'), mark: colour('primary'), onMark: colour('primary-foreground'), in: colour('chart-positive'), out: colour('chart-1'),
      faint: colour('chart-bar-neutral'), bad: colour('negative-solid'), shine: mix(rgb('surface'), rgb('foreground'), night() ? 0.9 : 0),
    };
    const deepest = Math.max(1, ...points.map((point) => point.rel));
    points.forEach((point) => {
      const { meta } = point;
      point.hollow = meta.kind !== 'page';
      point.rim = null;
      if (point.hollow) point.colour = fills.surface;
      else if (opts.colour === 'status') point.colour = colour(statusToken(meta.page));
      // An address that cannot be indexed is red whatever the colours stand for, so a section with a problem shows
      else if (!isOk(meta.page)) point.colour = fills.bad;
      // The brand colour, strong near home and paler with every click
      else if (opts.colour === 'depth') point.colour = mix(brand, ground, 0.7 * (point.rel / deepest));
      else {
        const group = groupOf(point.id);
        point.colour = group ? colour(group.token) : fills.faint;
        point.rim = group?.outline ? colour(group.outline) : null;
      }
    });
  }

  /** A point of the 3D graph as the reader's eye has it: turned, and how much nearer or further it looks. */
  function turn(x, y, z) {
    const [px, py, pz] = [x - mid[0], y - mid[1], z - mid[2]];
    const x1 = px * Math.cos(view.yaw) + pz * Math.sin(view.yaw);
    const z1 = -px * Math.sin(view.yaw) + pz * Math.cos(view.yaw);
    const y2 = py * Math.cos(view.pitch) - z1 * Math.sin(view.pitch);
    const z2 = py * Math.sin(view.pitch) + z1 * Math.cos(view.pitch);
    const camera = scene * 2.4;
    return [x1, y2, z2, camera / Math.max(camera * 0.2, camera + z2)];
  }

  /** The place in the graph that shows at a spot of the canvas: on the flat canvas, or on the plane facing the reader. */
  function toWorld(sx, sy) {
    const [cx, cy] = centre();
    const x1 = (sx - cx) / view.k + view.x;
    const y2 = (sy - cy) / view.k + view.y;
    if (flat()) return [x1, y2, 0];
    const py = y2 * Math.cos(view.pitch);
    const z1 = -y2 * Math.sin(view.pitch);
    return [x1 * Math.cos(view.yaw) - z1 * Math.sin(view.yaw) + mid[0], py + mid[1], x1 * Math.sin(view.yaw) + z1 * Math.cos(view.yaw) + mid[2]];
  }

  function project(point, drift) {
    const [cx, cy] = centre();
    const grow = view.k < 1 ? view.k ** 0.55 : view.k ** 0.75;
    let near = 1;
    let [x, y] = [point.x, point.y];
    point.sz = 0;
    point.fog = 1;
    if (!flat()) {
      [x, y, point.sz, near] = turn(point.x, point.y, point.z);
      // Far dots fade into the canvas, which is what gives the picture its depth
      point.fog = 1 - 0.6 * clamp((point.sz + scene) / (2 * scene), 0, 1);
    }
    // The view is centred on the picture as the eye has it, so what a fit frames is what is drawn
    point.sx = cx + (x * near - view.x) * view.k + Math.sin(drift * 0.6 + point.phase) * (drift ? 1.3 : 0);
    point.sy = cy + (y * near - view.y) * view.k + Math.cos(drift * 0.5 + point.phase * 1.7) * (drift ? 1.3 : 0);
    // Around a selected page no dot is wider than a row leaves room for
    point.sr = Math.max(1.4, fan ? Math.min(point.r * grow * near, 11) : point.r * grow * near);
  }

  /** The view that shows the given places whole, or for a tall tree its root at reading size. */
  function frameOf(places, { margin = 0, most = 2 } = {}) {
    const seen = flat() ? places : places.map((at) => {
      const [x, y, , near] = turn(at[0], at[1], at[2]);
      return [x * near, y * near];
    });
    if (seen.length === 0) return { k: 1, x: 0, y: 0 };
    const xs = seen.map((at) => at[0]);
    const ys = seen.map((at) => at[1]);
    const room = [Math.max(80, width - dock() - 72), Math.max(80, height - TOP - FOOT - 40)];
    const span = [Math.max(1, Math.max(...xs) - Math.min(...xs) + margin), Math.max(1, Math.max(...ys) - Math.min(...ys) + margin)];
    const tall = opts.format === 'tree' ? 260 : 0;
    return { k: clamp(Math.min((room[0] - tall) / span[0], room[1] / span[1]), ZOOM.min, most), x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
  }
  function homeView() {
    const whole = frameOf(points.map((point) => [point.hx, point.hy, point.hz]));
    if (opts.format !== 'tree' || whole.k >= 0.55 || points.length === 0) return { ...whole, fits: true };
    // A tree too tall to read whole opens on its root, at full size, with its first branches in view
    const first = points[0];
    const room = [Math.max(80, width - dock() - 72), Math.max(80, height - TOP - FOOT - 40)];
    const upright = opts.orient === 'tb' || opts.orient === 'bt';
    const sign = opts.orient === 'rl' || opts.orient === 'bt' ? -1 : 1;
    return upright ? { k: 1, x: first.hx, y: first.hy + sign * (room[1] / 2 - 40), fits: false } : { k: 1, x: first.hx + sign * (room[0] / 2 - 150), y: first.hy, fits: false };
  }
  function moveView(next, animate) {
    const goal = { ...view, k: next.k, x: next.x, y: next.y };
    if (animate && !reducedMotion()) goalView = goal;
    else {
      view = goal;
      goalView = null;
    }
    wake();
  }

  function rebuild(fresh) {
    const before = new Map(points.map((point) => [point.id, point]));
    const sameMount = points.length > 0;
    tree = trees[opts.view];
    const root = rootNow();
    hover = null;
    held = null;
    // A branch shown alone is open while it is alone; its fold is kept for the whole site
    shown = visible(tree, { root, collapsed: new Set([...folds()].filter((id) => id !== root)), level: opts.level || Infinity });
    const base = tree.depth.get(shown.roots[0]);
    points = shown.ids.map((id, i) => ({ id, meta: metaOf(id), rel: tree.depth.get(id) - (root ? base : 0), kids: shown.kids.get(id).length, hidden: shown.hidden.get(id) ?? 0, up: null, hx: 0, hy: 0, hz: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, tx: 0, ty: 0, tz: 0, alpha: 1, goal: 1, r: 3, phase: i * 2.399963, sx: 0, sy: 0, sr: 0, sz: 0, fog: 1, near: 0, colour: '', rim: null, hollow: false, textWidth: 0 }));
    byId = new Map(points.map((point) => [point.id, point]));
    points.forEach((point) => {
      point.up = byId.get(tree.parent.get(point.id)) ?? null;
      point.r = radiusOf(point);
    });
    paint();

    // Homes: the rows of the tree graph, or where the springs of the diagram come to rest (worked out at once)
    if (opts.format === 'tree') {
      const { spots } = tidyTree(shown);
      const upright = opts.orient === 'tb' || opts.orient === 'bt';
      const sign = opts.orient === 'rl' || opts.orient === 'bt' ? -1 : 1;
      points.forEach((point) => {
        const [level, row] = spots.get(point.id);
        [point.hx, point.hy] = upright ? [row * ROW, level * LEVEL * 0.8 * sign] : [level * LEVEL * sign, row * ROW];
      });
    } else {
      if (fresh) {
        keptPlaces.delete(key());
        dropped.delete(key());
      }
      let places = keptPlaces.get(key());
      if (!places || !shown.ids.every((id) => places.has(id))) {
        const dims = flat() ? 2 : 3;
        const sim = settle(createSim(shown, seed(shown, { dims, length: opts.length }), { dims, length: opts.length, radius: (id) => byId.get(id).r }));
        places = new Map(sim.nodes.map((node) => [node.id, [node.x, node.y, node.z]]));
        keptPlaces.set(key(), places);
      }
      points.forEach((point) => {
        [point.hx, point.hy, point.hz] = dropped.get(key())?.get(point.id) ?? places.get(point.id);
      });
    }
    const middle = (axis) => (flat() || points.length === 0 ? 0 : (Math.max(...points.map((point) => point[axis])) + Math.min(...points.map((point) => point[axis]))) / 2);
    // In 3D the graph turns about its own middle
    mid = [middle('hx'), middle('hy'), middle('hz')];
    scene = Math.max(120, ...points.map((point) => Math.hypot(point.hx - mid[0], point.hy - mid[1], point.hz - mid[2])));

    // Where the dots start: where they stood, so one layout flows into the next; a picture seen for the first time
    // opens from its root
    const stood = sameMount ? null : rest.key === key() ? rest.at : null;
    const opening = !sameMount && !stood && !reducedMotion();
    points.forEach((point) => {
      const was = before.get(point.id);
      const from = was ? [was.x, was.y, was.z] : stood?.get(point.id) ?? null;
      const start = from ?? (opening || sameMount ? (() => {
        // A page that comes into view grows out of the page it hangs under
        let up = point.up;
        while (up && !before.has(up.id) && sameMount) up = up.up;
        const origin = sameMount && up ? before.get(up.id) : null;
        return origin ? [origin.x, origin.y, origin.z] : [points[0].hx, points[0].hy, points[0].hz];
      })() : [point.hx, point.hy, point.hz]);
      [point.x, point.y, point.z] = start;
    });
    turnUntil = !flat() && opening ? performance.now() + TURN_MS : 0;

    const saved = fresh ? null : keptViews.get(key());
    goalView = null;
    if (saved) {
      view = { ...saved };
      fitted = false;
    } else {
      const next = homeView();
      fitted = next.fits;
      moveView(next, sameMount);
    }
    retarget();
    fillBox();
    sync();
    wake();
  }

  /** The pages a right-click chose to light: the links of one page or of a whole branch, among the pages in view. */
  function lights() {
    if (!overlay || !byId.has(overlay.id)) return { pairs: [], inside: new Set(), lit: current.lit };
    const inside = new Set([overlay.id]);
    if (overlay.branch) {
      const walk = (id) => tree.children.get(id).forEach((child) => {
        inside.add(child);
        walk(child);
      });
      walk(overlay.id);
    }
    const pairs = [];
    inside.forEach((id) => {
      // Only what is in view: a count of links the picture does not draw would not be believed
      if (!pageById.has(id) || !byId.has(id)) return;
      (overlay.dir === 'in' ? linksIn : linksOut).get(id).forEach((other) => {
        if (!inside.has(other) && byId.has(other)) pairs.push(overlay.dir === 'in' ? [other, id] : [id, other]);
      });
    });
    return { pairs, inside, lit: new Set([...inside, ...pairs.flat()]) };
  }

  /** The pages in view that link to a page and that it links to. */
  function linkedOf(point) {
    const pick = (ids) => (ids ? [...ids].map((id) => byId.get(id)).filter(Boolean) : []);
    return { sources: pick(linksIn.get(point.id)), targets: pick(linksOut.get(point.id)) };
  }

  /** Where every page belongs now: at home, or around the selected page; and how much of it shows. */
  function retarget() {
    current = focus();
    const selected = !overlay && current.selected ? (byId.get(current.selected) ?? null) : null;
    const { sources, targets } = selected ? linkedOf(selected) : { sources: [], targets: [] };
    // A page with no link has no fan to open: it stays where it is and the rest of the graph dims
    const hadFan = fan;
    fan = Boolean(selected) && sources.length + targets.length > 0;
    // The fan is laid out for the view as it is now; the frame loop lays it out again when the view changes
    fanView = viewMark();
    // Pages it links with that a fold or a branch shown alone keeps out of view: said, not silently dropped
    fanOutside = fan ? new Set([...linksIn.get(selected.id), ...linksOut.get(selected.id)]).size - new Set([...sources, ...targets]).size : 0;
    chips = [];
    let spots = null;
    if (fan) {
      // Built in pixels around the middle of the room the docked list leaves, then moved into the graph
      const middle = [(width - DOCK) / 2, (height + TOP - FOOT) / 2];
      // A zoom spreads the rows out and packs them in, from the zoom the fan opened at; a fan opened for another page starts afresh
      if (!hadFan || fanFor !== selected.id) {
        fanBase = view.k;
        fanFor = selected.id;
      }
      // ...never so far that the fewest rows a column keeps, and the chip under it, no longer fit above the foot
      const tall = height - TOP - FOOT;
      const biggest = Math.max(FAN_SCALE.min, Math.min(FAN_SCALE.max, (tall - 60) / (FAN_ROW * 4)));
      const scale = clamp(view.k / fanBase, FAN_SCALE.min, biggest);
      const gap = Math.max(90, Math.min(250, (width - DOCK - 2 * NAME_ROOM) / 2));
      const limit = Math.max(4, Math.min(FAN_LIMIT, Math.floor((tall - 60) / (FAN_ROW * scale))));
      const rank = (id) => linksIn.get(id).size + linksOut.get(id).size;
      const laid = columnLayout(selected.id, sources.map((point) => point.id), targets.map((point) => point.id), { x: middle[0], y: middle[1], gap, limit, rank, scale });
      spots = new Map([...laid.spots].map(([id, [sx, sy]]) => [id, toWorld(sx, sy)]));
      chips = laid.chips.map((chip) => ({ ...chip, world: toWorld(chip.x, chip.y), box: null }));
    }
    light = fan ? { pairs: [], inside: new Set(), lit: null } : lights();
    points.forEach((point) => {
      const spot = spots?.get(point.id);
      [point.tx, point.ty, point.tz] = spot ?? [point.hx, point.hy, point.hz];
      if (spots) point.goal = spot ? 1 : 0;
      else point.goal = light.lit && !light.lit.has(point.id) ? DIM : 1;
    });
  }

  // -----------------------------------------------------------------------------------------------
  // Drawing

  function branchLine(a, b) {
    if (opts.format !== 'tree') {
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      return;
    }
    const upright = opts.orient === 'tb' || opts.orient === 'bt';
    const middle = upright ? (a.sy + b.sy) / 2 : (a.sx + b.sx) / 2;
    ctx.moveTo(a.sx, a.sy);
    if (upright) ctx.bezierCurveTo(a.sx, middle, b.sx, middle, b.sx, b.sy);
    else ctx.bezierCurveTo(middle, a.sy, middle, b.sy, b.sx, b.sy);
  }

  /** A link between two pages: green and dotted into the page in hand, blue and solid out of it, with a slight bow. */
  function linkLine(a, b, inward) {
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

  function words(text, x, y, fill, align) {
    ctx.textAlign = align;
    ctx.lineWidth = 3;
    ctx.strokeStyle = fills.ground;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  /** The names at rest: the pages that matter most first, and none that would cover another. */
  function drawNames(active, around, trail) {
    const forced = new Set(trail);
    if (light.lit && light.lit.size <= 40) light.lit.forEach((id) => forced.add(id));
    const order = [...points].filter((point) => point !== active && !around.has(point) && (point.alpha > 0.5 || forced.has(point.id))).sort((a, b) => Number(forced.has(b.id)) - Number(forced.has(a.id)) || b.r - a.r || b.kids - a.kids || a.id.localeCompare(b.id));
    let budget = Infinity;
    if (opts.names === 'none') budget = 0;
    else if (opts.names === 'auto' && opts.format !== 'tree') budget = Math.round(16 * Math.max(1, view.k) ** 1.6);
    const upright = opts.format === 'tree' && (opts.orient === 'tb' || opts.orient === 'bt');
    const boxes = [];
    order.forEach((point) => {
      const must = forced.has(point.id);
      if (!must && budget <= 0) return;
      if (point.sx < -200 || point.sx > width + 200 || point.sy < -40 || point.sy > height + 40) return;
      // In 3D the dots are the picture: only a page with a branch of its own is named, the rest on hover
      if (!must && !flat() && opts.names === 'auto' && point.kids < 5) return;
      const text = point.hidden > 0 ? `${point.meta.name} (+${point.hidden})` : point.meta.name;
      if (!point.textWidth) point.textWidth = ctx.measureText(text).width;
      const gap = point.sr + 5;
      // In a tree a page with pages under it carries its name before the dot, a leaf after it
      const before = opts.format === 'tree' && point.kids > 0 ? opts.orient === 'lr' || opts.orient === 'tb' : opts.orient === 'rl' || opts.orient === 'bt';
      const side = opts.format === 'tree' && before ? -1 : 1;
      const box = upright
        ? [point.sx - 7, side < 0 ? point.sy - gap - point.textWidth : point.sy + gap, point.sx + 7, side < 0 ? point.sy - gap : point.sy + gap + point.textWidth]
        : [side < 0 ? point.sx - gap - point.textWidth : point.sx + gap, point.sy - 7, side < 0 ? point.sx - gap : point.sx + gap + point.textWidth, point.sy + 7];
      if (opts.names !== 'all' && boxes.some((other) => box[0] < other[2] + 4 && box[2] > other[0] - 4 && box[1] < other[3] && box[3] > other[1])) return;
      boxes.push(box);
      if (!must) budget -= 1;
      ctx.save();
      ctx.translate(point.sx, point.sy);
      if (upright) ctx.rotate(Math.PI / 2);
      // While a page is pointed at, the names of the pages it does not link with step back
      ctx.globalAlpha = (must ? 1 : Math.min(1, point.alpha) * point.fog) * (active ? 0.3 : 1);
      words(text, side * gap, 0, must ? fills.strong : fills.text, side < 0 ? 'right' : 'left');
      ctx.restore();
    });
  }

  /** The name of the page in hand and what it is, on a filled plate so it reads over anything. */
  function plate(point, above) {
    const facts = factsOf(point);
    ctx.font = `600 ${NAME_SIZE}px ${font}`;
    const wideName = ctx.measureText(point.meta.name).width;
    ctx.font = `${NAME_SIZE - 1}px ${font}`;
    const wide = Math.max(wideName, ctx.measureText(facts).width) + 14;
    // Above the page in the middle of a fan, where no link runs; beside a page that is only pointed at
    const left = clamp(above ? point.sx - wide / 2 : point.sx + point.sr + 8, 8, Math.max(8, width - dock() - wide - 8));
    const top = clamp(above ? point.sy - point.sr - 46 : point.sy - 18, TOP, height - FOOT - 40);
    ctx.globalAlpha = 1;
    ctx.fillStyle = fills.mark;
    ctx.beginPath();
    ctx.roundRect(left, top, wide, 36, 4);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = fills.onMark;
    ctx.fillText(facts, left + 7, top + 25);
    ctx.font = `600 ${NAME_SIZE}px ${font}`;
    ctx.fillText(point.meta.name, left + 7, top + 11);
    ctx.font = `${NAME_SIZE}px ${font}`;
  }

  function draw(now) {
    const still = reducedMotion();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    if (solid) {
      ctx.fillStyle = fills.ground;
      ctx.fillRect(0, 0, width, height);
    }
    const focused = fan ? byId.get(current.selected) : null;
    const pointed = !focused && hover?.page ? hover.page : null;
    // A selected page without a fan keeps its plate while nothing else is pointed at
    const active = focused ?? pointed ?? (current.selected && !overlay ? (byId.get(current.selected) ?? null) : null);
    const linked = active ? linkedOf(active) : { sources: [], targets: [] };
    const around = new Set([...linked.sources, ...linked.targets]);
    // A slow drift keeps the graph alive while the pointer is on it; the page in hand holds still
    const drifting = !still && pointer && !press;
    points.forEach((point) => {
      project(point, drifting && point !== active && point !== held ? now / 1000 : 0);
      point.near = pointer && !press && !fan ? Math.max(0, 1 - Math.hypot(point.sx - pointer[0], point.sy - pointer[1]) / REACH) : 0;
    });
    if (active) active.sr *= 1.35;
    // The way from home to the page under the pointer
    const trail = new Set();
    for (let step = pointed; step; step = step.up) trail.add(step.id);

    ctx.lineCap = 'round';
    ctx.strokeStyle = fills.line;
    ctx.lineWidth = opts.width;
    // The lines of a tree graph run side by side for a long way: lighter, or they close into a black band
    const quiet = opts.opacity * (opts.format === 'tree' ? 0.55 : 1) * (active || light.pairs.length > 0 ? 0.45 : 1);
    points.forEach((point) => {
      if (!point.up) return;
      const show = Math.min(point.alpha, point.up.alpha) * Math.min(point.fog, point.up.fog);
      // Around a selected page only its links are drawn
      if (show < 0.02 || fan) return;
      ctx.globalAlpha = quiet * show;
      ctx.beginPath();
      branchLine(point.up, point);
      ctx.stroke();
    });
    if (trail.size > 1) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = fills.mark;
      ctx.lineWidth = Math.max(2, opts.width + 1);
      ctx.beginPath();
      points.forEach((point) => {
        if (point.up && trail.has(point.id)) branchLine(point.up, point);
      });
      ctx.stroke();
    }
    if (active) {
      linked.sources.forEach((other) => linkLine(other, active, true));
      linked.targets.forEach((other) => linkLine(active, other, false));
    }
    light.pairs.forEach(([from, to]) => {
      const a = byId.get(from);
      const b = byId.get(to);
      if (a && b) linkLine(a, b, light.inside.has(to));
    });
    ctx.setLineDash([]);

    // Far dots first in 3D; otherwise the big ones first, so a small page is never under a big one
    const order = [...points].sort((a, b) => (flat() ? b.r - a.r : b.sz - a.sz));
    order.forEach((point) => {
      if (point.alpha < 0.02 || point.sx < -30 || point.sx > width + 30 || point.sy < -30 || point.sy > height + 30) return;
      const inLight = !active || point === active || around.has(point);
      const show = point.alpha * point.fog * (inLight ? 1 : 0.4);
      ctx.globalAlpha = show;
      ctx.beginPath();
      ctx.arc(point.sx, point.sy, point.sr, 0, Math.PI * 2);
      if (!flat() && !point.hollow && point.sr > 2.5) {
        const shade = ctx.createRadialGradient(point.sx - point.sr * 0.35, point.sy - point.sr * 0.4, point.sr * 0.1, point.sx, point.sy, point.sr);
        shade.addColorStop(0, fills.shine);
        shade.addColorStop(0.35, point.colour);
        shade.addColorStop(1, point.colour);
        ctx.fillStyle = shade;
      } else ctx.fillStyle = point.colour;
      ctx.fill();
      if (point.hollow || point.rim) {
        ctx.setLineDash(point.meta.kind === 'lost' ? [3, 3] : []);
        ctx.strokeStyle = point.rim ?? fills.rim;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (point.sr > 3 && flat()) {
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
      const ring = (tone, widthOf, gap) => {
        ctx.globalAlpha = Math.max(show, 0.6);
        ctx.strokeStyle = tone;
        ctx.lineWidth = widthOf;
        ctx.beginPath();
        ctx.arc(point.sx, point.sy, point.sr + gap, 0, Math.PI * 2);
        ctx.stroke();
      };
      // A folded branch, an address the pattern matches, the page in hand and the pages it links with carry a ring
      if (point.hidden > 0) ring(fills.fold, 2, 1);
      if (matcher && point.meta.path && matcher.test(point.meta.path)) ring(fills.mark, 2, 3);
      if (point === active) ring(fills.strong, 1.75, 3.5);
      else if (around.has(point)) ring(fills.strong, 1, 3);
    });

    ctx.font = `${NAME_SIZE}px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (!focused) drawNames(active, around, trail);
    // The pages the page in hand links with are always named; around a selected page the names stand outside the fan
    around.forEach((point) => {
      if (point.alpha < 0.5) return;
      const leftward = focused && point.sx < focused.sx;
      ctx.globalAlpha = point.alpha;
      words(point.meta.name, point.sx + (leftward ? -1 : 1) * (point.sr + 6), point.sy, fills.strong, leftward ? 'right' : 'left');
    });
    if (focused) {
      const [cx, cy] = centre();
      const spots = chips.map((chip) => {
        const [x, y, , near] = flat() ? [...chip.world, 1] : turn(...chip.world);
        return { x: cx + (x * near - view.x) * view.k, y: cy + (y * near - view.y) * view.k, label: `+${chip.count} less linked: open the list` };
      });
      // On a narrow canvas two chips on one line would run into each other: their words give way
      const labels = fitChipLabels(spots, (text) => ctx.measureText(text).width, 6);
      chips.forEach((chip, at) => {
        const { x: sx, y: sy } = spots[at];
        const label = labels[at];
        const wide = ctx.measureText(label).width;
        chip.box = [sx - wide / 2 - 6, sy - 10, sx + wide / 2 + 6, sy + 10];
        ctx.globalAlpha = 1;
        words(label, sx, sy, hover?.chip === chip ? fills.strong : fills.text, 'center');
      });
      if (fanOutside > 0) {
        ctx.globalAlpha = 1;
        words(`${count(fanOutside)} more linked ${fanOutside === 1 ? 'page is' : 'pages are'} folded or outside this branch`, (width - DOCK) / 2, height - FOOT - 22, fills.text, 'center');
      }
    }
    if (active && active.alpha > 0.5) plate(active, Boolean(focused));
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    raf = 0;
    // After a rest the clock has run on: a frame never counts for more than a thirtieth of a second
    const seconds = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    // An inspector or a menu over the graph takes the pointer without the canvas hearing of it
    if (pointer && !press && blocked()) {
      pointer = null;
      hover = null;
    }
    const still = reducedMotion();
    let moving = false;
    if (goalView) {
      const ease = Math.min(1, seconds * 9);
      view = { ...view, k: view.k + (goalView.k - view.k) * ease, x: view.x + (goalView.x - view.x) * ease, y: view.y + (goalView.y - view.y) * ease };
      if (Math.abs(goalView.k / view.k - 1) < 0.002 && Math.hypot(goalView.x - view.x, goalView.y - view.y) * view.k < 0.5) {
        view = { ...view, k: goalView.k, x: goalView.x, y: goalView.y };
        goalView = null;
        sync();
      } else moving = true;
    }
    // A fan faces the reader, so the graph does not turn by itself behind it
    if (now < turnUntil && !press && !fan) {
      view.yaw += seconds * 0.25;
      moving = true;
    }
    // The pages move under a still pointer too (a fan opens, a layout changes): what is pointed at follows
    if (pointer && !press) {
      hover = menu.classList.contains('hidden') ? hit(pointer[0], pointer[1]) : null;
      setCursor();
    }
    // Zoomed, moved or turned with a fan open: the fan keeps its place and size on the canvas
    if (fan && fanView !== viewMark()) retarget();
    if (still) {
      points.forEach((point) => {
        if (point !== held) [point.x, point.y, point.z, point.vx, point.vy] = [point.tx, point.ty, point.tz, 0, 0];
        point.alpha = point.goal;
      });
    } else {
      const [x, y] = pointer ? toWorld(pointer[0], pointer[1]) : [0, 0];
      // The pointer stirs the overview only, and only on the flat canvas: around a selected page everything keeps its place
      const push = pointer && !press && !fan && flat() ? { x, y, radius: REACH / view.k, push: NUDGE / view.k } : null;
      const energy = stepMotion(points, seconds, { pointer: push, held, calm: hover?.page ?? null });
      if (!push && energy * view.k * view.k > 4) moving = true;
      points.forEach((point) => {
        if (Math.abs(point.tz - point.z) < 0.3) point.z = point.tz;
        else {
          point.z += (point.tz - point.z) * Math.min(1, seconds * 8);
          moving = true;
        }
        if (Math.abs(point.goal - point.alpha) < 0.01) point.alpha = point.goal;
        else {
          point.alpha += (point.goal - point.alpha) * Math.min(1, seconds * 8);
          moving = true;
        }
      });
    }
    draw(now);
    // The drift runs only while the pointer is on the graph, so a graph nobody looks at costs nothing
    if (moving || (pointer && !still)) wake();
  }
  function wake() {
    if (!raf) raf = requestAnimationFrame(tick);
  }
  /** Where the reader looks, for the next time this picture is drawn. */
  function keep() {
    if (!fitted) keptViews.set(key(), { k: view.k, x: view.x, y: view.y, yaw: view.yaw, pitch: view.pitch });
    else keptViews.delete(key());
  }

  // -----------------------------------------------------------------------------------------------
  // The bar, the foot and the boxes that stand on the canvas

  const control = (name, label, run) => {
    const button = el('button', controlClass);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.dataset.tip = label;
    button.append(icon(name, 'size-icon-sm'));
    button.addEventListener('click', run);
    return button;
  };
  const apply = (change, fresh = false) => {
    keep();
    change();
    overlay = null;
    rebuild(fresh);
  };
  const go = (step) => apply(() => {
    nav.at = clamp(nav.at + step, 0, nav.stack.length - 1);
  });
  const goTo = (id) => apply(() => {
    nav.stack.splice(nav.at + 1, Infinity, id);
    nav.at = nav.stack.length - 1;
  });
  const letGo = () => {
    overlay = null;
    retarget();
    sync();
    wake();
  };

  // Wraps onto a second row where the room is short, rather than squeezing a control until its words break
  const bar = el('div', 'absolute left-3 top-3 flex flex-wrap items-center gap-2');
  const back = control('chevron-left', 'Back', () => go(-1));
  const forward = control('chevron-right', 'Forward', () => go(1));
  const steps = el('div', `flex items-center gap-0.5 p-0.5 ${FLOAT}`);
  steps.append(back, forward);
  // The branch in view, written as its address: the whole site, or the page a right-click put in the middle
  const address = el('div', `flex h-control-sm min-w-0 flex-1 items-center gap-1.5 px-2 type-meta text-foreground-secondary ${FLOAT}`);
  // Room for a few words: under it the bar wraps instead
  address.style.minWidth = '8rem';
  const addressText = el('span', 'min-w-0 flex-1 truncate');
  const whole = control('x', 'Show the whole site', () => goTo(null));
  address.append(icon('globe', 'size-icon-sm shrink-0 text-foreground-tertiary'), addressText, whole);
  // Filled when it opens and when the picture is rebuilt, never while the reader has a hand on a control in it
  function fillBox() {
    if (openBox === 'settings') fillSettings();
    else if (openBox === 'key') fillKey();
  }
  const toggleBox = (name) => () => {
    openBox = openBox === name ? '' : name;
    fillBox();
    sync();
  };
  const keyButton = control('circle-help', 'Reading the graph', toggleBox('key'));
  bar.append(steps, address);

  const box = el('div', `absolute top-14 z-10 hidden max-h-[calc(100%-4.25rem)] w-80 max-w-[calc(100%-1.5rem)] flex-col gap-1 overflow-auto p-3 ${FLOAT}`);
  box.setAttribute('role', 'region');

  function row(label, node) {
    const line = el('label', 'flex items-center justify-between gap-3 type-meta text-foreground-secondary');
    line.append(el('span', 'shrink-0', label), node);
    return line;
  }
  function slider(label, name, low, high, step, text, fresh) {
    const input = el('input', 'h-7 w-28 accent-primary');
    input.type = 'range';
    [input.min, input.max, input.step, input.value] = [low, high, step, opts[name]];
    const value = el('span', 'num w-9 text-right text-foreground', text(opts[name]));
    const wrap = el('span', 'flex items-center gap-2');
    wrap.append(input, value);
    input.addEventListener('input', () => {
      opts[name] = Number(input.value);
      value.textContent = text(opts[name]);
      if (fresh) return;
      points.forEach((point) => {
        point.r = radiusOf(point);
      });
      wake();
    });
    // A new link length is a new diagram: it is worked out again when the handle is let go
    if (fresh) input.addEventListener('change', () => apply(() => {}, true));
    return row(label, wrap);
  }
  function fillSettings() {
    const deepest = Math.max(1, ...tree.depth.values());
    const head = el('div', 'flex items-center justify-between');
    const reset = el('button', 'type-meta text-primary-text hover:underline focus-visible:focus-ring', 'Reset');
    reset.type = 'button';
    reset.addEventListener('click', () => apply(() => {
      Object.assign(opts, DEFAULTS);
      folded.clear();
      dropped.clear();
    }, true));
    head.append(el('p', 'type-body-strong text-foreground', 'Settings'), reset);
    const pick = (list, name, label, after) => selectField(list, opts[name], (value) => {
      opts[name] = value;
      after(value);
    }, label, 'w-44');
    const levels = el('input', 'h-7 w-28 accent-primary');
    levels.type = 'range';
    [levels.min, levels.max, levels.step, levels.value] = [1, deepest, 1, opts.level || deepest];
    const levelText = el('span', 'num w-9 text-right text-foreground', opts.level ? String(opts.level) : 'All');
    levels.addEventListener('input', () => {
      levelText.textContent = Number(levels.value) >= deepest ? 'All' : levels.value;
    });
    levels.addEventListener('change', () => apply(() => {
      opts.level = Number(levels.value) >= deepest ? 0 : Number(levels.value);
    }, true));
    const levelWrap = el('span', 'flex items-center gap-2');
    levelWrap.append(levels, levelText);
    const match = el('input', 'h-control-sm w-full rounded-md border border-border bg-surface px-2 type-body text-foreground aria-invalid:border-negative-border');
    match.type = 'text';
    match.placeholder = '/blog/|\\?page=';
    match.value = opts.match;
    match.setAttribute('aria-label', 'Ring the addresses that match a pattern');
    match.addEventListener('input', () => {
      opts.match = match.value;
      match.setAttribute('aria-invalid', String(!readMatch()));
      wake();
    });
    const matchLine = el('div', 'flex flex-col gap-1 type-meta text-foreground-secondary');
    matchLine.append(el('span', '', 'Ring the addresses that match (a pattern)'), match);
    const percent = (value) => `${Math.round(value * 100)}%`;
    box.replaceChildren(
      head,
      row('Colour by', pick(COLOURS, 'colour', 'Colour pages by', (value) => {
        // Tiers and sections are the groups of the whole Link map: the page redraws with them
        if ((value === 'tier' || value === 'section') && value !== groupBy) setGroupBy(value);
        else {
          paint();
          sync();
          wake();
        }
      })),
      row('Size by', pick(SIZES, 'size', 'Size pages by', () => apply(() => {}, true))),
      row('Names', pick(NAMES, 'names', 'Names shown', wake)),
      row('Levels shown', levelWrap),
      slider('Page size', 'dot', 0.5, 2.5, 0.1, percent, false),
      ...(opts.format === 'tree' ? [row('Direction', pick(ORIENTS, 'orient', 'Direction of the tree', () => apply(() => {}, true)))] : [slider('Link length', 'length', 0.5, 3, 0.1, percent, true)]),
      slider('Link opacity', 'opacity', 0.1, 1, 0.05, percent, false),
      slider('Link width', 'width', 0.5, 4, 0.25, (value) => String(value), false),
      ...(opts.format === 'force' ? [checkRow('Keep a page where I drop it', opts.fix, (on) => {
        opts.fix = on;
        // Off again: every page goes back to the place the layout gave it
        if (!on) apply(() => dropped.delete(key()));
      })] : []),
      matchLine,
    );
  }
  function fillKey() {
    const list = el('dl', 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 type-meta');
    [
      ['Dot', 'An address the crawl found, in the colour of its tier. Red cannot be indexed: a redirect, an error, or a page whose canonical is another page.'],
      ['By crawl path', 'A page hangs under the page that first led the crawl to it, on the shortest way from the home page. Menu and footer links count here.'],
      ['By address', 'A page hangs under the part of the address before it. A hollow dot is a section that is no page itself.'],
      ['Point at a page', 'Lights its editorial links (in: green and dotted, out: blue and solid), names the pages it links with and marks its way back to the home page.'],
      ['Click', 'Puts the page in the middle, the pages that link to it on the left and the pages it links to on the right. A click on the background or Escape brings the graph back.'],
      ['Right-click', 'Shows one branch alone, folds it, or shows the links of the whole branch.'],
      ['Double-click', 'Folds or unfolds the pages under a page. A folded page has an amber ring.'],
      ['Scroll and drag', opts.format === '3d' ? 'Scroll zooms, a drag turns the graph, a drag with Shift moves it.' : 'Scroll zooms, a drag on the background moves the graph, a drag on a dot pulls its branch along.'],
    ].forEach(([term, text]) => list.append(el('dt', 'whitespace-nowrap text-foreground', term), el('dd', 'text-foreground-secondary', text)));
    box.replaceChildren(el('p', 'type-body-strong text-foreground', 'Reading the graph'), list);
  }

  // The chip of the overlay a right-click chose: what is lit, and the way back
  const chip = el('div', `absolute left-1/2 top-14 hidden h-control-sm -translate-x-1/2 items-center gap-1.5 pl-2.5 pr-0.5 type-meta text-foreground ${FLOAT}`);
  const chipText = el('span', 'max-w-96 truncate');
  chip.append(chipText, control('x', 'Show every page again', letGo));

  // One bar at the foot, as a status bar: the zoom, what the colours stand for, and how much is in view
  const foot = el('div', `absolute inset-x-3 bottom-3 flex items-center gap-3 p-0.5 pr-3 ${FLOAT}`);
  const zoom = el('div', 'flex shrink-0 items-center gap-0.5');
  const percentButton = el('button', 'inline-flex h-control-sm w-12 items-center justify-center rounded-md border border-transparent px-0 type-body-strong num text-foreground-secondary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  percentButton.type = 'button';
  percentButton.setAttribute('aria-label', 'Fit everything');
  percentButton.dataset.tip = 'Fit everything';
  const zoomBy = (factor) => {
    fitted = false;
    moveView({ ...view, k: clamp((goalView ?? view).k * factor, ZOOM.min, ZOOM.max) }, true);
  };
  const fit = () => {
    const next = homeView();
    fitted = next.fits;
    moveView(next, true);
  };
  percentButton.addEventListener('click', fit);
  zoom.append(control('zoom-out', 'Zoom out', () => zoomBy(1 / 1.4)), percentButton, control('zoom-in', 'Zoom in', () => zoomBy(1.4)), control('maximize-2', 'Fit everything', fit), el('span', 'mx-0.5 h-4 w-px bg-border'), control('download', 'Save as an image', saveImage), keyButton);
  const legend = el('ul', 'flex h-7 min-w-0 flex-1 flex-wrap gap-x-3 overflow-hidden type-meta text-foreground-secondary');
  legend.setAttribute('aria-label', 'Legend');
  const status = el('p', 'shrink-0 type-meta text-foreground-secondary');
  status.setAttribute('role', 'status');
  // The strip folds away to a single button, to give the map its whole height
  let footOpen = true;
  const fold = control('chevron-down', 'Hide the zoom, legend and count', () => {
    footOpen = !footOpen;
    fold.replaceChildren(icon(footOpen ? 'chevron-down' : 'chevron-up', 'size-icon-sm'));
    fold.setAttribute('aria-label', footOpen ? 'Hide the zoom, legend and count' : 'Show the zoom, legend and count');
    fold.dataset.tip = fold.getAttribute('aria-label');
    fold.setAttribute('aria-expanded', String(footOpen));
    for (const part of [zoom, legend, status]) part.style.display = footOpen ? '' : 'none';
    foot.classList.toggle('pr-3', footOpen);
    sync();
  });
  fold.setAttribute('aria-expanded', 'true');
  foot.append(fold, zoom, legend, status);

  const menu = el('div', `absolute z-30 hidden min-w-52 flex-col p-1 ${FLOAT}`);
  menu.setAttribute('role', 'menu');
  stage.append(bar, box, chip, foot, menu);

  function swatch(fill, rim, dashed) {
    const dot = el('span', `size-2.5 shrink-0 rounded-full border ${dashed ? 'border-dashed' : ''}`);
    dot.style.background = fill;
    dot.style.borderColor = rim ?? fill;
    return dot;
  }
  function fillLegend() {
    const item = (text, ...marks) => {
      const node = el('li', 'flex h-7 items-center gap-1.5 whitespace-nowrap');
      const dots = el('span', 'flex items-center gap-0.5');
      dots.append(...marks);
      node.append(dots, text);
      return node;
    };
    const fade = (name, share) => `color-mix(in oklab, var(--${name}) ${share}%, var(--surface-subtle))`;
    const items = [];
    if (opts.colour === 'depth') items.push(item('Paler: more clicks from home', swatch('var(--chart-1)'), swatch(fade('chart-1', 65)), swatch(fade('chart-1', 30))));
    else if (opts.colour === 'status') {
      STATUS_LEGEND.filter(([token]) => points.some((point) => point.meta.kind === 'page' && statusToken(point.meta.page) === token)).forEach(([token, text]) => items.push(item(text, swatch(`var(--${token})`))));
    } else groups.forEach((group) => items.push(item(group.label, swatch(`var(--${group.token})`, `var(--${group.outline ?? group.token})`))));
    if (opts.colour !== 'status' && points.some((point) => point.meta.kind === 'page' && !isOk(point.meta.page))) items.push(item('Cannot be indexed', swatch('var(--negative-solid)')));
    if (points.some((point) => point.meta.kind === 'folder')) items.push(item('Section, not a page', swatch('var(--surface)', 'var(--border-strong)')));
    if (byId.has(UNREACHED)) items.push(item('Not reached from home', swatch('var(--surface)', 'var(--border-strong)', true)));
    if (points.some((point) => point.hidden > 0)) items.push(item('Folded', swatch('transparent', 'var(--warning-solid)')));
    legend.replaceChildren(...items);
  }

  /** The bar, the foot and the boxes follow the state: called after every change that is not a mere repaint. */
  function sync() {
    const root = rootNow();
    bar.style.right = `${dock() + 12}px`;
    box.style.right = `${dock() + 12}px`;
    // A folded strip is only its button, so it keeps to the left
    foot.style.right = footOpen ? `${dock() + 12}px` : 'auto';
    back.disabled = nav.at === 0;
    forward.disabled = nav.at >= nav.stack.length - 1;
    whole.style.display = root ? '' : 'none';
    const rootMeta = root ? metaOf(root) : null;
    addressText.replaceChildren(hostName, ...(rootMeta?.path && rootMeta.path !== '/' ? [el('span', 'type-body-strong text-foreground', rootMeta.path)] : rootMeta?.kind === 'lost' ? [el('span', 'text-foreground', `, ${rootMeta.name.toLowerCase()}`)] : []));
    address.title = root ? 'One branch is shown. The cross brings the whole site back.' : 'The whole site is shown. Right-click a page to see its branch alone.';
    // As in the app, the way back and the address of the branch stand on the canvas only while a branch is shown
    const branched = nav.stack.length > 1;
    bar.style.display = branched ? '' : 'none';
    box.style.top = branched ? '' : '0.75rem';
    keyButton.setAttribute('aria-pressed', String(openBox === 'key'));
    box.classList.toggle('hidden', !openBox);
    box.classList.toggle('flex', Boolean(openBox));
    box.setAttribute('aria-label', openBox === 'key' ? 'Reading the graph' : 'Settings');
    const lit = overlay && byId.has(overlay.id);
    chip.classList.toggle('hidden', !lit);
    chip.classList.toggle('flex', Boolean(lit));
    if (lit) {
      const others = new Set(light.pairs.map(([from, to]) => (overlay.dir === 'in' ? from : to)));
      const where = overlay.branch ? `the branch of ${metaOf(overlay.id).path || metaOf(overlay.id).name}` : metaOf(overlay.id).path;
      chipText.textContent = `${overlay.dir === 'in' ? 'Links into' : 'Links out of'} ${where}: ${count(others.size)} ${others.size === 1 ? 'page' : 'pages'}`;
    }
    percentButton.textContent = `${Math.round((goalView ?? view).k * 100)}%`;
    // Short, so the key beside it keeps its room; what the size stands for is in the tooltip
    status.textContent = `${count(points.filter((point) => point.meta.kind === 'page').length)} of ${count(pages.length)} pages`;
    status.title = `Addresses in view. Sized by ${SIZE_WORD[opts.size]}.`;
    fillLegend();
  }

  function readMatch() {
    matcher = null;
    if (!opts.match.trim()) return true;
    try {
      matcher = new RegExp(opts.match, 'i');
      return true;
    } catch {
      return false;
    }
  }

  // The whole graph on the theme's ground, at up to four times the screen's pixels
  function saveImage() {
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
    savePng(canvas, `link-map-${opts.view}-${opts.format}.png`);
    ({ ratio, view, goalView } = kept);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    draw(performance.now());
  }

  // -----------------------------------------------------------------------------------------------
  // Pointer

  const spot = (event) => {
    const frameBox = canvas.getBoundingClientRect();
    return [event.clientX - frameBox.left, event.clientY - frameBox.top];
  };
  function hit(sx, sy) {
    let page = null;
    let nearest = Infinity;
    points.forEach((point) => {
      if (point.alpha < 0.5) return;
      const d = Math.hypot(point.sx - sx, point.sy - sy);
      const reach = Math.max(point.sr, 5) + 4;
      // Of two dots under the pointer the nearer one in 3D
      const rank = d / reach + (flat() ? 0 : point.sz / (scene * 4));
      if (d <= reach && rank < nearest) {
        nearest = rank;
        page = point;
      }
    });
    if (page) return { page };
    const found = fan ? chips.find(({ box: at }) => at && sx >= at[0] && sx <= at[2] && sy >= at[1] && sy <= at[3]) : null;
    return found ? { chip: found } : null;
  }
  const setCursor = () => {
    canvas.style.cursor = press?.moved ? 'grabbing' : hover ? 'pointer' : 'default';
  };
  function closeMenu() {
    menu.classList.add('hidden');
    menu.classList.remove('flex');
  }
  function openMenu(point, sx, sy) {
    const items = [];
    const add = (label, run) => items.push([label, run]);
    const lightUp = (dir, branch) => () => {
      overlay = { id: point.id, dir, branch };
      if (current.selected) select(null);
      else letGoTo();
    };
    if (point) {
      const { id, meta } = point;
      const under = tree.children.get(id).length;
      if (under > 0 && id !== rootNow()) add('Show this branch alone', () => goTo(id));
      if (under > 0) add(folds().has(id) ? 'Unfold this branch' : 'Fold this branch', () => toggleFold(id));
      if (meta.kind === 'page') {
        items.push(null);
        add('Show links in', lightUp('in', false));
        add('Show links out', lightUp('out', false));
      }
      if (under > 0) {
        if (meta.kind !== 'page') items.push(null);
        add('Show links into this branch', lightUp('in', true));
        add('Show links out of this branch', lightUp('out', true));
      }
      if (meta.kind === 'page') {
        items.push(null);
        if (canSelect(id)) {
          add('Page details', () => details(id));
          add('Open in Journey', () => journey(id));
        }
        add('Copy the address', () => copyText(`https://${hostName}${meta.path}`, 'Address copied'));
      }
    } else {
      add('Fit everything', fit);
      if (rootNow()) add('Show the whole site', () => goTo(null));
      if (folds().size > 0) add('Unfold everything', () => apply(() => folds().clear(), true));
      if (overlay) add('Show every page again', letGo);
    }
    menu.replaceChildren(...items.map((entry) => {
      if (!entry) return el('span', 'my-1 h-px bg-border-subtle');
      const button = el('button', ITEM, entry[0]);
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.addEventListener('click', () => {
        closeMenu();
        entry[1]();
      });
      return button;
    }));
    menu.classList.remove('hidden');
    menu.classList.add('flex');
    menu.style.left = `${clamp(sx, 8, width - menu.offsetWidth - 8)}px`;
    menu.style.top = `${clamp(sy, 8, height - menu.offsetHeight - 8)}px`;
    menu.querySelector('button')?.focus();
    hover = null;
    wake();
  }
  // An overlay was just set: the pages take their light
  function letGoTo() {
    retarget();
    sync();
    wake();
  }
  function toggleFold(id) {
    apply(() => {
      if (folds().has(id)) folds().delete(id);
      else folds().add(id);
    }, true);
  }

  function onDown(event) {
    closeMenu();
    if (event.button !== 0) return;
    const at = spot(event);
    canvas.setPointerCapture(event.pointerId);
    press = { at, view: { ...view }, target: hit(at[0], at[1]), moved: false, shift: event.shiftKey };
    goalView = null;
    turnUntil = 0;
  }
  function onMove(event) {
    pointer = spot(event);
    if (!press) {
      hover = menu.classList.contains('hidden') ? hit(pointer[0], pointer[1]) : null;
      setCursor();
      wake();
      return;
    }
    const [dx, dy] = [pointer[0] - press.at[0], pointer[1] - press.at[1]];
    if (!press.moved && Math.hypot(dx, dy) <= 4) return;
    press.moved = true;
    // The pages may have been rebuilt while the button was down: the page in hand is looked up again
    const grabbed = press.target?.page ? byId.get(press.target.page.id) : null;
    if (grabbed && flat() && !fan) {
      // The page goes with the pointer, and the pages of its branch follow part of the way
      held = grabbed;
      const [x, y] = toWorld(pointer[0], pointer[1]);
      retarget();
      [held.x, held.y, held.vx, held.vy] = [x, y, 0, 0];
      points.forEach((other) => {
        if (other.up !== held && held.up !== other) return;
        other.tx = other.hx + (x - held.hx) * FOLLOW;
        other.ty = other.hy + (y - held.hy) * FOLLOW;
      });
    } else if (!flat() && !press.shift) {
      view.yaw = press.view.yaw + dx * 0.006;
      view.pitch = clamp(press.view.pitch + dy * 0.006, -1.45, 1.45);
    } else {
      view.x = press.view.x - dx / view.k;
      view.y = press.view.y - dy / view.k;
      fitted = false;
    }
    setCursor();
    wake();
  }
  function onUp(event) {
    if (!press) return;
    const { target, moved } = press;
    press = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (moved) {
      if (held && opts.fix && opts.format === 'force') {
        // The page stays where it was dropped, until the setting is turned off or the layout is worked out again
        if (!dropped.has(key())) dropped.set(key(), new Map());
        dropped.get(key()).set(held.id, [held.x, held.y, 0]);
        [held.hx, held.hy] = [held.x, held.y];
      }
      held = null;
      retarget();
      keep();
    } else if (target?.chip) more(target.chip.side);
    else if (target?.page) {
      const { page } = target;
      if (page.meta.kind === 'page' && canSelect(page.id)) {
        // A double-click folds a branch: the click waits to see whether a second one follows
        window.clearTimeout(clickTimer);
        clickTimer = window.setTimeout(() => {
          overlay = null;
          select(current.selected === page.id ? null : page.id);
        }, 230);
      }
    } else if (overlay) letGo();
    else if (current.selected) select(null);
    hover = hit(...spot(event));
    setCursor();
    wake();
  }
  // A gesture the browser took away is no click: the page in hand goes home
  function onCancel() {
    press = null;
    held = null;
    retarget();
    wake();
  }
  function onLeave() {
    if (press) return;
    pointer = null;
    hover = null;
    setCursor();
    wake();
  }
  function onWheel(event) {
    event.preventDefault();
    closeMenu();
    const [sx, sy] = spot(event);
    const [cx, cy] = centre();
    const k = clamp(view.k * Math.exp(-event.deltaY * 0.0015), ZOOM.min, ZOOM.max);
    if (flat()) {
      // The spot under the pointer stays under the pointer
      view.x += (sx - cx) * (1 / view.k - 1 / k);
      view.y += (sy - cy) * (1 / view.k - 1 / k);
    }
    view.k = k;
    goalView = null;
    fitted = false;
    turnUntil = 0;
    percentButton.textContent = `${Math.round(view.k * 100)}%`;
    wake();
  }
  function onDouble(event) {
    const target = hit(...spot(event))?.page;
    if (!target || tree.children.get(target.id).length === 0 || target.id === rootNow()) return;
    window.clearTimeout(clickTimer);
    toggleFold(target.id);
  }
  function onMenu(event) {
    event.preventDefault();
    const [sx, sy] = spot(event);
    openMenu(hit(sx, sy)?.page ?? null, sx, sy);
  }
  function onKey(event) {
    if (event.key !== 'Escape' || blocked()) return;
    // Escape in a field (the search box, a filter of the docked lists) belongs to that field
    if (event.target instanceof window.HTMLElement && event.target.matches('input, textarea, select') && !box.contains(event.target)) return;
    if (!menu.classList.contains('hidden')) closeMenu();
    else if (openBox) {
      openBox = '';
      sync();
    } else if (overlay) letGo();
    else if (current.selected) select(null);
    else if (rootNow()) goTo(null);
    else escapeRest();
  }
  const onOutside = (event) => {
    if (!menu.contains(event.target)) closeMenu();
  };

  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (points.length === 0) return;
    if (fitted) moveView(homeView(), false);
    // The fan of a selected page is built for the size of the canvas
    retarget();
    wake();
  }

  /** Brings a page the reader chose elsewhere into the picture: out of a folded branch or a branch shown alone. */
  function reveal(id) {
    if (!tree.parent.has(id) || byId.has(id)) return;
    for (let up = tree.parent.get(id); up; up = tree.parent.get(up)) folds().delete(up);
    opts.level = 0;
    if (rootNow()) {
      nav.stack.splice(nav.at + 1, Infinity, null);
      nav.at = nav.stack.length - 1;
    }
    rebuild(false);
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDouble);
  canvas.addEventListener('contextmenu', onMenu);
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onOutside, true);
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);
  // Every colour is a token read at draw time: a switch of theme repaints
  const theme = new MutationObserver(() => {
    paint();
    wake();
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  readMatch();
  resize();
  rebuild(false);

  return {
    /** The search, the highlight or the selection changed. */
    changed: () => {
      const before = current.selected;
      const selected = focus().selected;
      if (selected && selected !== before) {
        overlay = null;
        reveal(selected);
      }
      retarget();
      // The docked list takes the right side: a graph that is shown whole keeps to what it leaves
      if (fitted && !fan) moveView(homeView(), true);
      // A selected page with no link stays in the graph: it comes into view
      const lone = !fan && current.selected ? byId.get(current.selected) : null;
      if (lone && flat() && current.selected !== before) {
        fitted = false;
        moveView({ k: Math.max(view.k, 0.8), x: lone.hx, y: lone.hy }, true);
      }
      sync();
      wake();
    },
    /** Opens or closes the settings of the graph: the map's toolbar has the button. */
    toggleSettings: toggleBox('settings'),
    /** Frames the pages the search lit. */
    frameLit: () => {
      const lit = points.filter((point) => current.lit?.has(point.id));
      if (lit.length === 0 || fan) return;
      fitted = false;
      moveView(frameOf(lit.map((point) => [point.hx, point.hy, point.hz]), { margin: 160, most: 2.5 }), true);
      sync();
    },
    destroy: () => {
      keep();
      rest = { key: key(), at: new Map(points.map((point) => [point.id, [point.x, point.y, point.z]])) };
      window.clearTimeout(clickTimer);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      resizer.disconnect();
      theme.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside, true);
      [canvas, bar, box, chip, foot, menu].forEach((node) => node.remove());
      stage.classList.remove('dark');
    },
  };
}
