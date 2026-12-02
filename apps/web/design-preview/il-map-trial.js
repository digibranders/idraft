/* global document, window, getComputedStyle, ResizeObserver, MutationObserver, requestAnimationFrame, cancelAnimationFrame, performance */
/**
 * Internal links, Link map trial: the pages and links of the Link map on a canvas that moves. A trial of a
 * new style, beside the current map (il-map.js picks one of the two).
 *
 * What it shows:
 * - A dot is a page. Pages stand in the cloud of their group (tier or section), the page with the most links in
 *   the middle. A hollow dot is a page with no link in or out.
 * - A line is always a link in the body of one page to another. Groups are told by place and colour, and by
 *   dashed spokes only when the reader turns them on: those are drawn unlike a link on purpose.
 *
 * How it behaves:
 * - Pages have a home and spring back to it. Dragging a page pulls the pages it links with along; dragging a
 *   group's name moves the group. Near the pointer the dots brighten and give way a little.
 * - Pointing at a page lights its links (in: green and dotted, out: blue and solid) and names its neighbours.
 * - A click puts the page in the middle with the pages that link to it on the left and the pages it links to on
 *   the right; every other page leaves. A click on the background or Escape brings the map back.
 * - Scroll zooms, a drag on the background moves the map. Reduced motion places everything at once.
 *
 * The canvas follows the theme: every colour is a token read at draw time, and a switch of theme repaints it.
 * Places and motion: il-map-trial-layout.js.
 */
import { fitChipLabels } from './il-chip-fit.js';
import { exportRatio, savePng } from './il-save-image.js';
import { icon } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { clusterLayout, columnLayout, stepMotion } from './il-map-trial-layout.js';

const ZOOM = { min: 0.3, max: 8 };
// Pixels around the pointer in which dots brighten and give way
const REACH = 72;
// The push of the pointer, in pixels per second squared at its tip: enough to stir, too little to dodge a click
const NUDGE = 300;
// How much of a dragged page's way the pages it links with follow
const FOLLOW = 0.45;
const DIM = 0.14;
const IN_DASH = [1, 5];
const SPOKE_DASH = [3, 4];
const NAME_SIZE = 11;
const GROUP_SIZE = 12;
const GROUP_SIZE_HOVER = 16;
// From this zoom on, pages with no link carry their name too
const NAME_ALL_ZOOM = 2.2;
// Width of the panel that docks on the right when a page is selected: the fan is centred in what it leaves
const PANEL = 320;
// Pages shown on each side of a selected page; the rest are counted in a chip and listed in the panel
const FAN_LIMIT = 12;
// Pixels between two rows of the fan (the same as the layout's rows)
const FAN_ROW = 30;
// Room a fan keeps on each side for the names of its pages (pixels)
const NAME_ROOM = 235;
// Names at rest, at the fitted view; the number grows as the reader zooms in
const NAME_BUDGET = 10;
// Height of the legend and the controls that stand on the foot of the canvas: the map keeps clear of it
const FOOT = 52;
// Height of the row of problem chips on top of the canvas
const TOP = 44;

// What survives a redraw of the page: where the reader looked, and whether every page link is drawn at rest
let kept = { key: '', view: null };
let allLinks = false;
// The first-use hint is shown once while the tab is open
let hintSeen = false;

/**
 * Resolves a token to a colour the canvas can paint, as the element `scope` sees it. Colours are kept until
 * `forget` is called, which a change of theme calls.
 */
export function palette(scope) {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const colour = (name) => {
    if (cache.has(name)) return cache.get(name);
    const value = getComputedStyle(scope).getPropertyValue(`--${name}`).trim();
    if (!value) throw new Error(`Unknown token --${name}`);
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = value;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
    const resolved = `rgb(${r}, ${g}, ${b})`;
    cache.set(name, resolved);
    return resolved;
  };
  colour.forget = () => cache.clear();
  return colour;
}

/**
 * @param {{
 *   stage: HTMLElement, host: HTMLElement, viewKey: string,
 *   nodes: Array<{id: string, in: number, out: number}>, edges: Array<{from: string, to: string}>,
 *   styleOf: (id: string) => { token: string, outline?: string },
 *   clusterOf: (id: string) => { key: string, label: string },
 *   nameOf: (id: string) => string,
 *   focus: () => { selected: string | null, sources?: Set<string>, targets?: Set<string>, lit: Set<string> | null },
 *   select: (id: string | null) => void,
 *   legend: HTMLElement, insights: HTMLElement, lensOn: () => boolean,
 *   spokes: boolean, keepSpokes: (on: boolean) => void, controlClass: string, reducedMotion: () => boolean,
 *   blocked: () => boolean, escapeRest: () => void, more: (side: 'left' | 'right') => void, panelOpen: () => boolean,
 * }} deps
 * @returns {{ changed: () => void, frameLit: () => void, destroy: () => void }}
 */
export function mountTrial({ stage, host, viewKey, nodes, edges, styleOf, clusterOf, nameOf, focus, select, legend, insights, lensOn, spokes: spokesAtStart, keepSpokes, controlClass, reducedMotion, blocked, escapeRest, more, panelOpen }) {
  let spokes = spokesAtStart;
  // The canvas follows the theme of the page, never one of its own
  const colour = palette(stage);
  const mono = getComputedStyle(stage).getPropertyValue('--font-mono-stack').trim() || 'ui-monospace, monospace';
  const canvas = el('canvas', 'absolute inset-0');
  canvas.setAttribute('aria-hidden', 'true');
  // The canvas takes a drag itself; without this a touch would scroll the page instead of moving the map
  canvas.style.touchAction = 'none';
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  ctx.lineJoin = 'round';

  const clusters = new Map(nodes.map((node) => [node.id, clusterOf(node.id)]));
  const { homes, groups } = clusterLayout(nodes, (id) => clusters.get(id).key);
  const groupByKey = new Map(groups.map((group) => [group.key, group]));
  groups.forEach((group) => {
    group.label = clusters.get(group.ids[0]).label;
    group.size = GROUP_SIZE;
    group.box = null;
  });
  const fresh = kept.key !== viewKey;
  const points = nodes.map((node, i) => {
    const [hx, hy] = homes.get(node.id);
    const group = groupByKey.get(clusters.get(node.id).key);
    const style = styleOf(node.id);
    const degree = node.in + node.out;
    // A map seen for the first time opens from the middle of its groups
    const start = fresh && !reducedMotion() ? [group.x, group.y] : [hx, hy];
    return { id: node.id, name: nameOf(node.id), group, degree, hx, hy, x: start[0], y: start[1], vx: 0, vy: 0, tx: hx, ty: hy, alpha: 1, goal: 1, size: 2.4 + 1.1 * Math.sqrt(degree), phase: i * 2.399963, style, colour: '', outline: null, sx: 0, sy: 0, r: 0, near: 0, width: 0 };
  });
  /** The colours of the pages, read from the tokens of the theme in force. */
  const paint = () => {
    points.forEach((point) => {
      point.colour = colour(point.style.token);
      point.outline = point.style.outline ? colour(point.style.outline) : null;
    });
  };
  const paintGroups = () => {
    groups.forEach((group) => {
      const first = points.find((point) => point.group === group);
      group.token = first.style.token;
      group.colour = colour(first.style.token);
    });
  };
  paint();
  paintGroups();
  const byId = new Map(points.map((point) => [point.id, point]));
  const lines = edges.map((edge) => ({ a: byId.get(edge.from), b: byId.get(edge.to) }));
  const linked = new Map(points.map((point) => [point, new Set()]));
  lines.forEach(({ a, b }) => {
    linked.get(a).add(b);
    linked.get(b).add(a);
  });
  const byDegree = [...points].sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));
  // The pages with the most links glow on the night canvas
  const glowing = new Set(byDegree.slice(0, 60));
  // At rest the links between two groups are drawn as one ribbon as wide as their number says, not one by one
  const ribbonCounts = new Map();
  lines.forEach(({ a, b }) => {
    if (a.group === b.group) return;
    const first = a.group.key < b.group.key;
    const key = first ? `${a.group.key}\u0000${b.group.key}` : `${b.group.key}\u0000${a.group.key}`;
    let found = ribbonCounts.get(key);
    if (!found) {
      found = { a: first ? a.group : b.group, b: first ? b.group : a.group, n: 0, ab: 0, ba: 0, geom: null, width: 0 };
      ribbonCounts.set(key, found);
    }
    found.n += 1;
    if (a.group === found.a) found.ab += 1;
    else found.ba += 1;
  });
  const ribbons = [...ribbonCounts.values()].sort((m, n) => n.n - m.n);
  const ribbonMax = Math.max(1, ...ribbons.map((ribbon) => ribbon.n));
  // Under the foot of a column: how many more pages the panel lists
  let chips = [];
  let baseK = 1;

  let width = 1;
  let height = 1;
  let ratio = 1;
  let view = { k: 1, x: 0, y: 0 };
  let goalView = null;
  let fitted = true;
  let current = focus();
  // True while a selected page stands in the middle with its links fanned out around it
  let fan = false;
  let pointer = null;
  let hover = null;
  let press = null;
  let held = null;
  let named = new Set();
  let namedFor = '';
  let raf = 0;
  let last = 0;

  const toWorld = (sx, sy) => [(sx - width / 2) / view.k + view.x, (sy - height / 2) / view.k + view.y];
  const clampZoom = (k) => Math.min(ZOOM.max, Math.max(ZOOM.min, k));

  /** The view that shows the given spots whole, with room for names and the controls. */
  function frameOf(spots, margin) {
    // Nothing to show (every group switched off in the legend): the plain view, never a view without a place
    if (spots.length === 0) return { k: 1, x: 0, y: 0 };
    const xs = spots.map((spot) => spot[0]);
    const ys = spots.map((spot) => spot[1]);
    const span = { x: Math.max(1, Math.max(...xs) - Math.min(...xs) + margin), y: Math.max(1, Math.max(...ys) - Math.min(...ys) + margin) };
    // The panel, when it is open, takes the right side of the canvas
    const room = panelOpen() ? PANEL : 0;
    const k = clampZoom(Math.min((width - room - 48) / span.x, (height - FOOT - TOP - 32) / span.y, 4));
    // Centred in the room between the row of chips on top and the foot, where the controls and the legend stand
    return { k, x: (Math.max(...xs) + Math.min(...xs)) / 2 + room / 2 / k, y: (Math.max(...ys) + Math.min(...ys)) / 2 + (FOOT - TOP) / 2 / k };
  }
  // Every cloud whole, with the room its caption takes above it
  const fitView = () => frameOf(groups.flatMap((group) => [[group.x - group.radius, group.y - group.radius - 40], [group.x + group.radius, group.y + group.radius]]), 40);
  /** How far the reader is zoomed in from the view that shows everything. */
  const zoomed = () => view.k / baseK;

  function moveView(next, animate) {
    fitted = false;
    if (animate && !reducedMotion()) goalView = next;
    else {
      view = next;
      goalView = null;
    }
    wake();
  }

  /** Where every page belongs now: at home, or around the selected page; and how much of it shows. */
  function retarget() {
    current = focus();
    let spots = null;
    // A page with no link has no fan to open: it stays where it is and the rest of the map dims
    fan = Boolean(current.selected && byId.has(current.selected) && current.sources.size + current.targets.size > 0);
    chips = [];
    if (fan) {
      // Built in pixels around the middle of the room the panel leaves, then moved into the map
      const middle = [(width - PANEL) / 2, (height - FOOT) / 2 + 8];
      // A column keeps room outside it for the names, which run away from the middle
      const gap = Math.max(90, Math.min(250, (width - PANEL - 2 * NAME_ROOM) / 2));
      const limit = Math.max(4, Math.min(FAN_LIMIT, Math.floor((height - FOOT - 110) / FAN_ROW)));
      const laid = columnLayout(current.selected, current.sources, current.targets, { x: middle[0], y: middle[1], gap, limit, rank: (id) => byId.get(id)?.degree ?? 0 });
      spots = new Map([...laid.spots].map(([id, [sx, sy]]) => [id, toWorld(sx, sy)]));
      chips = laid.chips.map((chip) => ({ ...chip, world: toWorld(chip.x, chip.y) }));
    }
    points.forEach((point) => {
      const spot = spots?.get(point.id);
      [point.tx, point.ty] = spot ?? [point.hx, point.hy];
      if (spots) point.goal = spot ? 1 : 0;
      else point.goal = current.lit && !current.lit.has(point.id) ? DIM : 1;
    });
    namedFor = '';
  }

  /** The pages that carry their name: the ones with more links first, and none that would cover another. */
  function nameOverview() {
    const key = `${view.k.toFixed(3)}|${width}`;
    if (key === namedFor) return;
    namedFor = key;
    named = new Set();
    ctx.font = `${NAME_SIZE}px ${mono}`;
    const taken = groups.map((group) => {
      const half = (ctx.measureText(group.label).width / 2 + 24) / view.k;
      return [group.x - half, group.y - group.radius - 26 / view.k, group.x + half, group.y - group.radius];
    });
    // The pages that matter most carry a name at rest; zooming in pays for more, a search or a highlight for all it lights
    const budget = current.lit ? 300 : Math.min(300, Math.round(NAME_BUDGET * zoomed() ** 1.6));
    byDegree.forEach((point) => {
      if (named.size >= budget) return;
      if (point.goal < 1 || !(point.degree > 0 || zoomed() >= NAME_ALL_ZOOM || current.lit)) return;
      if (!point.width) point.width = ctx.measureText(point.name).width;
      const left = point.hx + (point.size + 6) / view.k;
      const box = [left, point.hy - 7 / view.k, left + (point.width + 6) / view.k, point.hy + 7 / view.k];
      if (taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) return;
      taken.push(box);
      named.add(point);
    });
  }

  function text(words, x, y, fill, align = 'left') {
    ctx.textAlign = align;
    ctx.lineWidth = 3;
    ctx.strokeStyle = colour('background');
    ctx.strokeText(words, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(words, x, y);
  }

  /** The name of the page in hand, on a filled plate so it reads over anything. */
  function plate(point, above) {
    const wide = ctx.measureText(point.name).width;
    // Above the page in the middle of a fan, where no link runs; beside a page that is only pointed at
    const left = above ? point.sx - wide / 2 - 6 : point.sx + point.r + 6;
    const middle = above ? point.sy - point.r - 16 : point.sy;
    ctx.fillStyle = colour('primary');
    ctx.beginPath();
    ctx.roundRect(left, middle - 9, wide + 12, 18, 3);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = colour('primary-foreground');
    ctx.fillText(point.name, left + 6, middle);
  }

  function draw(now) {
    const still = reducedMotion();
    const seconds = now / 1000;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colour('background');
    ctx.fillRect(0, 0, width, height);
    // Dots shrink with the map, a little slower, so a small canvas does not turn the clouds into blobs
    const grow = Math.min(2.2, Math.max(0.5, view.k ** 0.75));
    const focused = fan ? byId.get(current.selected) : null;
    const pointed = !focused && hover?.page ? hover.page : null;
    // A selected page without a fan keeps its plate while nothing else is pointed at
    const active = focused ?? pointed ?? (current.selected ? (byId.get(current.selected) ?? null) : null);
    const around = active ? linked.get(active) : null;
    points.forEach((point) => {
      // A slow drift keeps the map alive; the page in hand holds still
      const drift = still || point === held || point === active ? 0 : 1.3;
      point.sx = (point.x - view.x) * view.k + width / 2 + Math.sin(seconds * 0.6 + point.phase) * drift;
      point.sy = (point.y - view.y) * view.k + height / 2 + Math.cos(seconds * 0.5 + point.phase * 1.7) * drift;
      // In a fan no dot is wider than a row leaves room for, so the pages in a column never touch
      point.r = (focused ? Math.min(point.size * grow, 11) : point.size * grow) * (point === active ? 1.35 : 1);
      point.near = pointer && !press ? Math.max(0, 1 - Math.hypot(point.sx - pointer[0], point.sy - pointer[1]) / REACH) : 0;
    });
    const spot = (group) => [(group.x - view.x) * view.k + width / 2, (group.y - view.y) * view.k + height / 2];

    const night = stage.classList.contains('dark') || document.documentElement.classList.contains('dark');
    // On a night canvas lines add their light, so where many cross the map glows
    const light = (on) => {
      ctx.globalCompositeOperation = on && night ? 'lighter' : 'source-over';
    };
    const glow = (token, blur) => {
      ctx.shadowColor = night ? colour(token) : 'transparent';
      ctx.shadowBlur = night ? blur : 0;
    };
    const unglow = () => {
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
    };

    // Dashed spokes from the hub of a group to its pages: they say "belongs to", not "links to", so they are dashed
    if (spokes && !focused) {
      light(true);
      ctx.lineWidth = 1;
      ctx.setLineDash(SPOKE_DASH);
      groups.forEach((group) => {
        const [gx, gy] = spot(group);
        ctx.strokeStyle = group.colour;
        ctx.globalAlpha = active ? 0.08 : night ? 0.2 : 0.3;
        ctx.beginPath();
        group.ids.forEach((id) => {
          const point = byId.get(id);
          if (point.alpha < 0.5) return;
          ctx.moveTo(gx, gy);
          ctx.lineTo(point.sx, point.sy);
        });
        ctx.stroke();
      });
      ctx.setLineDash([]);
      light(false);
    }

    // At rest: ribbons from hub to hub, as wide as the number of links between the two groups. Page links stay out
    // of sight until the reader points at a page, selects one or turns on "All page links".
    if (!focused) {
      light(true);
      ribbons.forEach((ribbon, index) => {
        const [ax, ay] = spot(ribbon.a);
        const [bx, by] = spot(ribbon.b);
        const length = Math.hypot(bx - ax, by - ay) || 1;
        const bend = length * 0.08 * (index % 2 === 0 ? 1 : -1);
        const cx = (ax + bx) / 2 - ((by - ay) / length) * bend;
        const cy = (ay + by) / 2 + ((bx - ax) / length) * bend;
        ribbon.geom = [ax, ay, cx, cy, bx, by];
        ribbon.width = 1.5 + 5 * Math.sqrt(ribbon.n / ribbonMax);
        const hot = hover?.ribbon === ribbon;
        ctx.globalAlpha = hot ? 1 : active ? 0.08 : night ? 0.5 : 0.28;
        ctx.strokeStyle = colour('chart-1');
        ctx.lineCap = 'round';
        ctx.lineWidth = ribbon.width + (hot ? 1.5 : 0);
        glow('chart-1', hot ? 18 : 10);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(cx, cy, bx, by);
        ctx.stroke();
      });
      unglow();
      light(false);
    }
    const lit = [];
    ctx.lineWidth = 1;
    ctx.strokeStyle = colour('chart-1');
    lines.forEach((line) => {
      const alpha = Math.min(line.a.alpha, line.b.alpha);
      if (alpha < 0.02) return;
      if (active && (line.a === active || line.b === active)) {
        lit.push(line);
        return;
      }
      if (!allLinks) return;
      ctx.globalAlpha = alpha * (active ? 0.05 : 0.1);
      ctx.beginPath();
      ctx.moveTo(line.a.sx, line.a.sy);
      ctx.lineTo(line.b.sx, line.b.sy);
      ctx.stroke();
    });
    ctx.lineCap = 'round';
    light(true);
    // A link bends a little, all the same way, so the fan swirls
    const curveOf = (line) => {
      const dx = line.b.sx - line.a.sx;
      const dy = line.b.sy - line.a.sy;
      const bend = 0.1;
      return [(line.a.sx + line.b.sx) / 2 - dy * bend, (line.a.sy + line.b.sy) / 2 + dx * bend];
    };
    lit.forEach((line) => {
      const inward = line.b === active;
      const token = inward ? 'chart-positive' : 'chart-1';
      ctx.globalAlpha = Math.min(line.a.alpha, line.b.alpha) * (night ? 0.8 : 0.95);
      ctx.strokeStyle = colour(token);
      ctx.lineWidth = inward ? 2.25 : 1.5;
      ctx.setLineDash(inward ? IN_DASH : []);
      glow(token, 8);
      const [cx, cy] = curveOf(line);
      ctx.beginPath();
      ctx.moveTo(line.a.sx, line.a.sy);
      ctx.quadraticCurveTo(cx, cy, line.b.sx, line.b.sy);
      ctx.stroke();
    });
    unglow();
    light(false);
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';

    points.forEach((point) => {
      if (point.alpha < 0.02) return;
      const inLight = !active || point === active || around.has(point);
      // Pages with no link are the quietest: they are there, but they are not the story
      ctx.globalAlpha = point.alpha * (inLight ? 1 : 0.4) * (point.degree === 0 && !active ? 0.6 : 1);
      if (night && (glowing.has(point) || point === active)) glow(point.style.token, point === active ? 16 : 7);
      ctx.beginPath();
      ctx.arc(point.sx, point.sy, point.r, 0, Math.PI * 2);
      if (point.degree === 0) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = point.outline ?? point.colour;
        ctx.stroke();
      } else {
        ctx.fillStyle = point.colour;
        ctx.fill();
        if (point.outline) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = point.outline;
          ctx.stroke();
        }
      }
      if (point.near > 0 && point !== active) {
        ctx.globalAlpha = point.alpha * point.near * 0.6;
        ctx.fillStyle = colour('foreground');
        ctx.fill();
      }
      if (point === active || (active && around.has(point))) {
        ctx.globalAlpha = point.alpha;
        ctx.lineWidth = point === active ? 1.75 : 1;
        ctx.strokeStyle = colour('foreground');
        ctx.beginPath();
        ctx.arc(point.sx, point.sy, point.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      unglow();
    });

    ctx.textBaseline = 'middle';
    if (!focused) {
      nameOverview();
      groups.forEach((group) => {
        // The name of the group stands above its cloud, clear of the pages; a small glowing dot marks the middle the
        // spokes start from
        const [gx, middle] = spot(group);
        const gy = middle - group.radius * view.k - 12;
        const hot = hover?.group === group;
        group.size = still ? GROUP_SIZE : group.size + ((hot ? GROUP_SIZE_HOVER : GROUP_SIZE) - group.size) * 0.25;
        ctx.globalAlpha = pointed ? 0.55 : 1;
        glow(group.token, 12);
        ctx.fillStyle = group.colour;
        ctx.beginPath();
        ctx.arc(gx, middle, 3.5, 0, Math.PI * 2);
        ctx.fill();
        unglow();
        ctx.font = `${group.size.toFixed(1)}px ${mono}`;
        const wide = ctx.measureText(group.label).width;
        text(group.label, gx - wide / 2, gy, colour('foreground'));
        ctx.font = `${NAME_SIZE - 1}px ${mono}`;
        text(String(group.ids.length), gx + wide / 2 + 5, gy - 5, colour('foreground-tertiary'));
        group.box = [gx - wide / 2 - 8, gy - 12, gx + wide / 2 + 28, gy + 12];
      });
    }
    ctx.font = `${NAME_SIZE}px ${mono}`;
    points.forEach((point) => {
      if (point.alpha < 0.5 || point === active) return;
      const neighbour = active && around.has(point);
      if (!(neighbour || (!focused && named.has(point)))) return;
      // Around a selected page the names stand outside the fan: left of the pages on the left
      const leftward = focused && point.sx < focused.sx;
      ctx.globalAlpha = point.alpha * (neighbour ? 1 : pointed ? 0.3 : 0.85);
      if (!focused) {
        // At rest a name stands on a plate of the canvas colour, so it reads over dots and lines
        const wide = ctx.measureText(point.name).width;
        const left = point.sx + point.r + 3;
        ctx.save();
        ctx.globalAlpha *= 0.82;
        ctx.fillStyle = colour('background');
        ctx.beginPath();
        ctx.roundRect(left, point.sy - 8, wide + 6, 16, 4);
        ctx.fill();
        ctx.restore();
      }
      text(point.name, point.sx + (leftward ? -1 : 1) * (point.r + 6), point.sy, colour(neighbour || current.lit ? 'foreground' : 'foreground-secondary'), leftward ? 'right' : 'left');
    });
    if (focused) {
      ctx.font = `${NAME_SIZE}px ${mono}`;
      const spots = chips.map((chip) => ({
        x: (chip.world[0] - view.x) * view.k + width / 2,
        y: (chip.world[1] - view.y) * view.k + height / 2,
        label: `+${chip.count} less linked: open the list`,
      }));
      // On a narrow canvas two chips on one line would run into each other: their words give way
      const labels = fitChipLabels(spots, (words) => ctx.measureText(words).width, 6);
      chips.forEach((chip, at) => {
        const { x: sx, y: sy } = spots[at];
        ctx.globalAlpha = 1;
        const label = labels[at];
        const wide = ctx.measureText(label).width;
        chip.box = [sx - wide / 2 - 6, sy - 10, sx + wide / 2 + 6, sy + 10];
        text(label, sx, sy, colour(hover?.chip === chip ? 'foreground' : 'foreground-secondary'), 'center');
        if (hover?.chip === chip) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = colour('foreground-secondary');
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx - wide / 2, sy + 8);
          ctx.lineTo(sx + wide / 2, sy + 8);
          ctx.stroke();
        }
      });
    }
    if (active && active.alpha > 0.5) {
      ctx.globalAlpha = 1;
      plate(active, Boolean(focused));
    }
    if (hover?.ribbon && pointer && !focused) {
      // What a band stands for: the links from one group to the other, each way
      const { a, b, ab, ba, n } = hover.ribbon;
      const lines = [`${a.label} and ${b.label}: ${n} links`, `${a.label} to ${b.label}: ${ab}`, `${b.label} to ${a.label}: ${ba}`];
      ctx.font = `${NAME_SIZE}px ${mono}`;
      const wide = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 20;
      const x = Math.min(pointer[0] + 14, width - wide - 8);
      const y = Math.min(pointer[1] + 14, height - 70);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colour('surface-elevated');
      ctx.strokeStyle = colour('border');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, wide, 60, 6);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'left';
      lines.forEach((line, i) => {
        ctx.fillStyle = colour(i === 0 ? 'foreground' : 'foreground-secondary');
        ctx.fillText(line, x + 10, y + 15 + i * 17);
      });
    }
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    raf = 0;
    // After a rest the clock has run on: a frame never counts for more than a thirtieth of a second
    const seconds = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    // An inspector or a menu over the map takes the pointer without the canvas hearing of it
    if (pointer && !press && blocked()) {
      pointer = null;
      hover = null;
    }
    const still = reducedMotion();
    let moving = false;
    if (goalView) {
      const ease = Math.min(1, seconds * 9);
      view = { k: view.k + (goalView.k - view.k) * ease, x: view.x + (goalView.x - view.x) * ease, y: view.y + (goalView.y - view.y) * ease };
      if (Math.abs(goalView.k / view.k - 1) < 0.002 && Math.hypot(goalView.x - view.x, goalView.y - view.y) * view.k < 0.5) {
        view = goalView;
        goalView = null;
      } else moving = true;
    }
    if (still) {
      points.forEach((point) => {
        if (point !== held) [point.x, point.y, point.vx, point.vy] = [point.tx, point.ty, 0, 0];
        point.alpha = point.goal;
      });
    } else {
      const [x, y] = pointer ? toWorld(pointer[0], pointer[1]) : [0, 0];
      // The pointer stirs the overview only: around a selected page everything keeps its place
      const push = pointer && !press && !fan ? { x, y, radius: REACH / view.k, push: NUDGE / view.k } : null;
      // The page pointed at is spared the push so it can be clicked; it still travels to where it belongs
      const energy = stepMotion(points, seconds, { pointer: push, held, calm: hover?.page ?? null });
      // At rest: slower than 2 pixels a second and within a third of a pixel of its place
      if (!push && energy * view.k * view.k > 4) moving = true;
      points.forEach((point) => {
        if (Math.abs(point.goal - point.alpha) < 0.01) point.alpha = point.goal;
        else {
          point.alpha += (point.goal - point.alpha) * Math.min(1, seconds * 8);
          moving = true;
        }
      });
    }
    draw(now);
    // The drift runs only while the pointer is on the map, so a map nobody looks at costs nothing
    if (moving || (pointer && !still)) wake();
  }

  function wake() {
    if (raf) return;
    raf = requestAnimationFrame(tick);
  }

  function hit(sx, sy) {
    let page = null;
    let nearest = Infinity;
    points.forEach((point) => {
      if (point.alpha < 0.5) return;
      const distance = Math.hypot(point.sx - sx, point.sy - sy);
      if (distance < Math.max(point.r + 5, 11) && distance < nearest) {
        page = point;
        nearest = distance;
      }
    });
    if (page) return { page };
    if (fan) {
      const chip = chips.find(({ box }) => box && sx >= box[0] && sx <= box[2] && sy >= box[1] && sy <= box[3]);
      return chip ? { chip } : null;
    }
    const group = groups.find(({ box }) => box && sx >= box[0] && sx <= box[2] && sy >= box[1] && sy <= box[3]);
    if (group) return { group };
    if (current.selected) return null;
    // A band between two groups: near enough to its curve
    const ribbon = ribbons.find((candidate) => {
      if (!candidate.geom) return false;
      const [ax, ay, cx, cy, bx, by] = candidate.geom;
      for (let step = 0; step <= 24; step += 1) {
        const along = step / 24;
        const rest = 1 - along;
        const px = rest * rest * ax + 2 * rest * along * cx + along * along * bx;
        const py = rest * rest * ay + 2 * rest * along * cy + along * along * by;
        if (Math.hypot(px - sx, py - sy) <= Math.max(7, candidate.width / 2 + 4)) return true;
      }
      return false;
    });
    return ribbon ? { ribbon } : null;
  }

  const place = (event) => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const setCursor = () => {
    canvas.style.cursor = press?.moved ? 'grabbing' : hover?.page || hover?.chip ? 'pointer' : hover?.group ? 'grab' : 'default';
  };

  function onDown(event) {
    if (event.button !== 0) return;
    hint?.remove();
    const [sx, sy] = place(event);
    canvas.setPointerCapture(event.pointerId);
    press = { at: [sx, sy], world: toWorld(sx, sy), view: { ...view }, target: hit(sx, sy), moved: false };
    goalView = null;
  }

  function onMove(event) {
    pointer = place(event);
    if (!press) {
      hover = hit(pointer[0], pointer[1]);
      setCursor();
      wake();
      return;
    }
    if (!press.moved && Math.hypot(pointer[0] - press.at[0], pointer[1] - press.at[1]) <= 4) return;
    press.moved = true;
    const [x, y] = toWorld(pointer[0], pointer[1]);
    if (press.target?.page) {
      held = press.target.page;
      retarget();
      [held.x, held.y, held.vx, held.vy] = [x, y, 0, 0];
      linked.get(held).forEach((other) => {
        other.tx += (x - held.tx) * FOLLOW;
        other.ty += (y - held.ty) * FOLLOW;
      });
    } else if (press.target?.group) {
      press.target.group.ids.forEach((id) => {
        const point = byId.get(id);
        point.tx = point.hx + x - press.world[0];
        point.ty = point.hy + y - press.world[1];
      });
    } else {
      fitted = false;
      view = { k: view.k, x: press.view.x - (pointer[0] - press.at[0]) / view.k, y: press.view.y - (pointer[1] - press.at[1]) / view.k };
    }
    setCursor();
    wake();
  }

  function onUp(event) {
    if (!press) return;
    const { target, moved } = press;
    press = null;
    held = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (moved) retarget();
    else if (target?.page) select(current.selected === target.page.id ? null : target.page.id);
    else if (target?.chip) more(target.chip.side);
    else if (target?.group) moveView(frameOf(target.group.ids.map((id) => homes.get(id)), 120), true);
    else if (current.selected) select(null);
    hover = hit(...place(event));
    setCursor();
    wake();
  }

  function onLeave() {
    if (press) return;
    pointer = null;
    hover = null;
    setCursor();
    wake();
  }

  function zoomAt(sx, sy, k, animate) {
    const [x, y] = toWorld(sx, sy);
    const next = clampZoom(k);
    moveView({ k: next, x: x - (sx - width / 2) / next, y: y - (sy - height / 2) / next }, animate);
  }
  function onWheel(event) {
    event.preventDefault();
    const [sx, sy] = place(event);
    zoomAt(sx, sy, view.k * Math.exp(-event.deltaY * 0.0015), false);
  }
  function fit() {
    moveView(fitView(), true);
    fitted = true;
  }

  function onKey(event) {
    if (event.key !== 'Escape' || blocked()) return;
    if (current.selected) select(null);
    else escapeRest();
  }

  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    // A resized canvas forgets its drawing state
    ctx.lineJoin = 'round';
    baseK = fitView().k;
    if (fitted) view = fitView();
    retarget();
    wake();
  }

  const button = (name, label, run) => {
    const node = el('button', controlClass);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.dataset.tip = label;
    node.append(icon(name, 'size-icon-sm'));
    node.addEventListener('click', run);
    return node;
  };
  // Dashed lines from the middle of a group to its pages. They are not links, so they are off until asked for
  const spokesButton = button('network', 'Group lines', () => {
    spokes = !spokes;
    keepSpokes(spokes);
    spokesButton.setAttribute('aria-pressed', String(spokes));
    wake();
  });
  spokesButton.setAttribute('aria-pressed', String(spokes));
  // Every page link, faint, for the reader who wants the whole web. Off at rest: it is the haze that hides the map
  const allButton = button('waypoints', 'All page links', () => {
    allLinks = !allLinks;
    allButton.setAttribute('aria-pressed', String(allLinks));
    wake();
  });
  allButton.setAttribute('aria-pressed', String(allLinks));
  // Every group whole, drawn at up to four times the screen's pixels; a fan around a selected page stays as it is
  const saveButton = button('download', 'Save as an image', () => {
    const kept = { ratio, view, goal: goalView };
    const setSize = () => {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      // A resized canvas forgets its drawing state
      ctx.lineJoin = 'round';
    };
    ratio = exportRatio(width, height, ratio);
    setSize();
    if (!fan) view = fitView();
    goalView = null;
    namedFor = '';
    if (!fan) nameOverview();
    draw(performance.now());
    savePng(canvas, 'link-map-hubs.png');
    ratio = kept.ratio;
    view = kept.view;
    goalView = kept.goal;
    setSize();
    namedFor = '';
    wake();
  });
  // The key: what every mark on the map means
  const helpBox = el('div', 'absolute bottom-16 left-3 z-10 hidden max-h-[calc(100%-4.5rem)] w-[26rem] max-w-[calc(100%-1.5rem)] flex-col gap-2 overflow-auto rounded-lg border border-border bg-surface-elevated p-3 shadow-popover');
  helpBox.setAttribute('role', 'region');
  helpBox.setAttribute('aria-label', 'Reading the map');
  const key = el('dl', 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 type-meta');
  [
    ['Cluster', 'A tier (or a folder). Click its name to zoom in. The most linked pages are on the inner ring.'],
    ['Dot', 'A page. Bigger: more links in and out. Hollow: no link in or out.'],
    ['Dashed line', 'Belongs to the cluster. It is not a link.'],
    ['Glowing band', 'Links between two clusters. Point at one for the count each way.'],
    ['Number chips', 'Pages with a problem. Click one to light and list them.'],
    ['Click a page', 'Links in on the left, links out on the right, full lists in the panel.'],
    ['Search', 'Type part of an address, or paste a full URL, and press Enter.'],
    ['Move', 'Drag the background. Scroll to zoom. Drag a page to move it.'],
  ].forEach(([term, text]) => key.append(el('dt', 'text-foreground whitespace-nowrap', term), el('dd', 'text-foreground-secondary', text)));
  helpBox.append(el('p', 'type-body-strong text-foreground', 'Reading the map'), key);
  const helpButton = button('circle-help', 'Reading the map', () => {
    const open = helpBox.classList.contains('hidden');
    helpBox.classList.toggle('hidden', !open);
    helpBox.classList.toggle('flex', open);
    helpButton.setAttribute('aria-pressed', String(open));
    helpButton.setAttribute('aria-expanded', String(open));
  });
  helpButton.setAttribute('aria-pressed', 'false');
  helpButton.setAttribute('aria-expanded', 'false');
  const controls = el('div', 'flex items-center gap-0.5 rounded-md border border-border bg-surface-elevated p-0.5 shadow-popover');
  controls.append(
    button('zoom-out', 'Zoom out', () => zoomAt(width / 2, height / 2, view.k / 1.4, true)),
    button('zoom-in', 'Zoom in', () => zoomAt(width / 2, height / 2, view.k * 1.4, true)),
    button('scan', 'Fit everything', fit),
    el('span', 'mx-0.5 h-4 w-px bg-border'),
    spokesButton,
    allButton,
    saveButton,
    helpButton,
  );
  // The legend and the count stand on the foot of the canvas, so the map has the whole height of the panel
  // One row on the foot of the canvas: the controls, then the legend (what the colours mean and a switch for each)
  const marks = el('div', 'flex flex-wrap items-center gap-1.5');
  marks.append(legend);
  const foot = el('div', 'absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2');
  foot.append(controls, marks);
  stage.append(foot, helpBox);
  // The problems, on top of the map: counts that are also switches
  const top = el('div', 'absolute left-3 top-3 z-[5] flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2');
  top.append(insights);
  stage.append(top);
  // The problems stand aside while a page is in focus; a lit problem keeps them, they are its switch
  const syncProblems = () => top.classList.toggle('hidden', Boolean(current.selected) && !lensOn());
  syncProblems();
  // Said once: what to do first
  let hint = null;
  if (!hintSeen) {
    hintSeen = true;
    hint = el('div', 'pointer-events-none absolute left-1/2 top-14 z-[5] -translate-x-1/2 rounded-full border border-border bg-surface-elevated px-3 py-1.5 type-meta text-foreground-secondary shadow-popover');
    hint.textContent = 'Click a page for its links, or a number above to find a problem. Paste a URL in the search box to go to a page.';
    hint.setAttribute('role', 'note');
    stage.append(hint);
    window.setTimeout(() => hint?.remove(), 12000);
  }
  /** The legend and the controls stand left of the panel while it is open, never under it. */
  function keepFootClear() {
    const open = panelOpen();
    foot.style.maxWidth = open ? `calc(100% - ${PANEL}px - 1.5rem)` : '';
    top.style.maxWidth = open ? `calc(100% - ${PANEL}px - 1.5rem)` : '';
    // Around a selected page the panel names the tier of every page, so the chips give way to the map
    marks.style.display = open ? 'none' : '';
  }
  keepFootClear();

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  // A press the browser takes away is a drag that ended, never a click
  canvas.addEventListener('pointercancel', (event) => {
    if (press) press.moved = true;
    onUp(event);
  });
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', (event) => {
    if (!hit(...place(event))) fit();
  });
  document.addEventListener('keydown', onKey);
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);
  // The colours come from the tokens, so a switch of theme repaints the pages and the canvas
  const theme = new MutationObserver(() => {
    colour.forget();
    paint();
    paintGroups();
    wake();
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  if (!fresh && kept.view) {
    view = kept.view;
    fitted = false;
  }
  kept = { key: viewKey, view: null };
  last = performance.now();
  resize();

  return {
    /** After the search, the highlight or the selection changed. */
    changed: () => {
      keepFootClear();
      // A map nobody has moved follows the room it has: a panel opening or closing re-fits it
      if (fitted) {
        moveView(fitView(), true);
        fitted = true;
      }
      retarget();
      syncProblems();
      wake();
    },
    /** Brings the lit pages into view. */
    frameLit: () => {
      if (current.selected || !current.lit) return;
      // Pages of a group switched off in the legend can match the search and are not on the map
      const spots = [...current.lit].filter((id) => byId.has(id)).map((id) => homes.get(id));
      if (spots.length > 0) moveView(frameOf(spots, 160), true);
    },
    destroy: () => {
      kept = { key: viewKey, view: fitted ? null : view };
      cancelAnimationFrame(raf);
      resizer.disconnect();
      theme.disconnect();
      stage.classList.remove('dark');
      document.removeEventListener('keydown', onKey);
      foot.remove();
      helpBox.remove();
      top.remove();
      hint?.remove();
      canvas.remove();
    },
  };
}
