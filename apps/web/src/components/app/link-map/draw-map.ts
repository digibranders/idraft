import { bundleControls } from '@/lib/internal-links/map-bundle';
import { overlaps, type Box } from '@/lib/internal-links/map-names';
import type { ClusterGroup, MotionPoint } from '@/lib/internal-links/map-cluster';

/**
 * One frame of the Link map, drawn onto a 2D canvas context from a state object (plan 12, C1). Pure: it reads
 * the state, writes to the context and to the screen positions of the points, and decides nothing about motion.
 * Every colour is a token read through `state.colour`, so the frame follows the theme (C10).
 */

/** A token name without dashes prefix (`chart-1`), and an optional token for an outline. */
export interface PointStyle {
  token: string;
  outline?: string;
}

export interface MapGroup extends ClusterGroup {
  label: string;
  /** The size of the caption in pixels, eased towards its goal. */
  size: number;
  /** Where the caption was drawn last, for hit tests: left, top, right, bottom. */
  box: readonly [number, number, number, number] | null;
}

export interface MapPoint extends MotionPoint {
  id: string;
  name: string;
  group: MapGroup;
  /** Links in and out among the pages on the map. */
  degree: number;
  /** Home: where the page belongs when nothing moves it. */
  hx: number;
  hy: number;
  /** How much of the page shows now and the value it moves to. */
  alpha: number;
  goal: number;
  /** Radius at 100 percent, in pixels. */
  size: number;
  phase: number;
  style: PointStyle;
  colour: string;
  outline: string | null;
  /** Screen position and radius of the last frame. */
  sx: number;
  sy: number;
  r: number;
  /** How near the pointer is, from 0 to 1. */
  near: number;
  /** Width of the name in pixels, measured once; 0 until then. */
  width: number;
}

export interface MapLine {
  a: MapPoint;
  b: MapPoint;
}

export interface MapView {
  k: number;
  x: number;
  y: number;
}

export interface MapHover {
  page?: MapPoint;
  group?: MapGroup;
}

export interface DrawState {
  /** Size of the canvas in CSS pixels and its device pixel ratio. */
  width: number;
  height: number;
  ratio: number;
  view: MapView;
  points: readonly MapPoint[];
  byId: ReadonlyMap<string, MapPoint>;
  lines: readonly MapLine[];
  groups: readonly MapGroup[];
  linked: ReadonlyMap<MapPoint, ReadonlySet<MapPoint>>;
  /** The page clicked, and whether it stands in the middle of a fan of the pages it links with. */
  selected: string | null;
  fan: boolean;
  /** The pages whose names are drawn at this zoom, chosen by the caller. */
  named: ReadonlySet<MapPoint>;
  /** The pages of the path being shown, from the first to the last; one page while the second is still to be chosen. */
  route: readonly MapPoint[] | null;
  /** Pages added since the last crawl and links lost since then, drawn while the Changes overlay is on. */
  added: ReadonlySet<MapPoint>;
  lost: readonly MapLine[];
  /** Pages of the first tier, ringed while the highlight is Most links in. */
  rings: ReadonlySet<MapPoint>;
  /** The page the keyboard stands on, when nothing else is selected. */
  cursor: MapPoint | null;
  /** Whether any search or highlight lights a part of the map. */
  searching: boolean;
  spokes: boolean;
  reducedMotion: boolean;
  hover: MapHover | null;
  pointer: readonly [number, number] | null;
  pressing: boolean;
  held: MapPoint | null;
  /** The animation clock in milliseconds. */
  now: number;
  /** A token read as a colour the canvas can paint. */
  colour: (token: string) => string;
  fontFamily: string;
}

export const NAME_SIZE = 11;
export const GROUP_SIZE = 12;
const GROUP_SIZE_HOVER = 16;
/** Pixels around the pointer in which dots brighten. */
export const POINTER_REACH = 72;
const IN_DASH: readonly number[] = [1, 5];
const LOST_DASH: readonly number[] = [4, 4];
/** Quiet links: thin, and faint enough that a crowd of them is a haze and not a band. */
const QUIET_WIDTH = 0.7;
const QUIET_ALPHA = 0.13;
const QUIET_ALPHA_ACTIVE = 0.05;
const ROUTE_WIDTH = 3;
const SPOKE_DASH: readonly number[] = [3, 4];

const groupSpot = (group: MapGroup, state: DrawState): readonly [number, number] => [
  (group.x - state.view.x) * state.view.k + state.width / 2,
  (group.y - state.view.y) * state.view.k + state.height / 2,
];

function drawText(
  ctx: CanvasRenderingContext2D,
  state: DrawState,
  words: string,
  x: number,
  y: number,
  fill: string,
  align: CanvasTextAlign = 'left',
): void {
  ctx.textAlign = align;
  ctx.lineWidth = 3;
  ctx.strokeStyle = state.colour('background');
  ctx.strokeText(words, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(words, x, y);
}

/** The name of the page in hand, on a filled plate so it reads over anything. */
function drawPlate(ctx: CanvasRenderingContext2D, state: DrawState, point: MapPoint, above: boolean): void {
  const wide = ctx.measureText(point.name).width;
  // Above the page in the middle of a fan, where no link runs; beside a page that is only pointed at
  const left = above ? point.sx - wide / 2 - 6 : point.sx + point.r + 6;
  const middle = above ? point.sy - point.r - 16 : point.sy;
  ctx.fillStyle = state.colour('primary');
  ctx.beginPath();
  ctx.roundRect(left, middle - 9, wide + 12, 18, 3);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = state.colour('primary-foreground');
  ctx.fillText(point.name, left + 6, middle);
}

/** A line is skipped when both of its ends are off the same side of the canvas. */
function offScreen(line: MapLine, width: number, height: number): boolean {
  const { a, b } = line;
  return (
    (a.sx < 0 && b.sx < 0) ||
    (a.sx > width && b.sx > width) ||
    (a.sy < 0 && b.sy < 0) ||
    (a.sy > height && b.sy > height)
  );
}

const strokeLines = (ctx: CanvasRenderingContext2D, lines: readonly MapLine[]): void => {
  ctx.beginPath();
  for (const { a, b } of lines) {
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
  }
  ctx.stroke();
};

/**
 * Quiet links in one path. A link between two groups is a curve drawn out towards the facing edges of the two
 * clouds, so the links of one pair of groups run together as a fan; a link inside a group stays straight.
 */
function strokeQuiet(ctx: CanvasRenderingContext2D, lines: readonly MapLine[], state: DrawState): void {
  ctx.beginPath();
  for (const { a, b } of lines) {
    ctx.moveTo(a.sx, a.sy);
    // Straight when the pages are not standing at their clouds: in a fan, or while a page or a cloud is dragged
    if (a.group === b.group || state.fan || a.tx !== a.hx || a.ty !== a.hy || b.tx !== b.hx || b.ty !== b.hy) {
      ctx.lineTo(b.sx, b.sy);
      continue;
    }
    const [ax, ay] = groupSpot(a.group, state);
    const [bx, by] = groupSpot(b.group, state);
    const [c1, c2] = bundleControls(
      [a.sx, a.sy],
      [b.sx, b.sy],
      { x: ax, y: ay, radius: a.group.radius * state.view.k },
      { x: bx, y: by, radius: b.group.radius * state.view.k },
    );
    ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], b.sx, b.sy);
  }
  ctx.stroke();
}

/** Draws one frame. The screen positions of the points are updated as a side effect (hit tests read them). */
export function drawMap(ctx: CanvasRenderingContext2D, state: DrawState): void {
  const { width, height, view, points, lines, groups, linked, colour } = state;
  const seconds = state.now / 1000;
  ctx.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colour('background');
  ctx.fillRect(0, 0, width, height);

  const grow = Math.min(2.2, Math.max(0.8, view.k ** 0.4));
  const focused = state.fan && state.selected !== null ? (state.byId.get(state.selected) ?? null) : null;
  const pointed = focused === null ? (state.hover?.page ?? state.cursor) : null;
  // A selected page without a fan keeps its plate while nothing else is pointed at
  const kept = state.selected === null ? null : (state.byId.get(state.selected) ?? null);
  const active = focused ?? pointed ?? kept;
  const around = active === null ? null : (linked.get(active) ?? null);

  for (const point of points) {
    // A slow drift keeps the map alive; the page in hand holds still
    const drift = state.reducedMotion || point === state.held || point === active ? 0 : 1.3;
    point.sx = (point.x - view.x) * view.k + width / 2 + Math.sin(seconds * 0.6 + point.phase) * drift;
    point.sy = (point.y - view.y) * view.k + height / 2 + Math.cos(seconds * 0.5 + point.phase * 1.7) * drift;
    point.r = point.size * grow * (point === active ? 1.35 : 1);
    point.near =
      state.pointer !== null && !state.pressing
        ? Math.max(0, 1 - Math.hypot(point.sx - state.pointer[0], point.sy - state.pointer[1]) / POINTER_REACH)
        : 0;
  }

  if (state.spokes && focused === null) {
    ctx.strokeStyle = colour('foreground-tertiary');
    ctx.lineWidth = 1;
    ctx.setLineDash([...SPOKE_DASH]);
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (const point of points) {
      if (point.alpha < 0.5) continue;
      const [gx, gy] = groupSpot(point.group, state);
      ctx.moveTo(gx, gy);
      ctx.lineTo(point.sx, point.sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Links: the quiet ones first, one path per opacity, then the links of the page in hand on top
  const lit: MapLine[] = [];
  const quiet = new Map<number, MapLine[]>();
  const base = active === null ? QUIET_ALPHA : QUIET_ALPHA_ACTIVE;
  for (const line of lines) {
    const alpha = Math.min(line.a.alpha, line.b.alpha);
    if (alpha < 0.02) continue;
    if (active !== null && (line.a === active || line.b === active)) {
      lit.push(line);
      continue;
    }
    if (offScreen(line, width, height)) continue;
    const step = Math.round(alpha * 50);
    const bucket = quiet.get(step);
    if (bucket === undefined) quiet.set(step, [line]);
    else bucket.push(line);
  }
  ctx.lineWidth = QUIET_WIDTH;
  ctx.strokeStyle = colour('chart-1');
  for (const [step, bucket] of quiet) {
    ctx.globalAlpha = (step / 50) * base;
    strokeQuiet(ctx, bucket, state);
  }
  if (state.lost.length > 0) {
    // Links the last crawl had and this one lost: faint, dashed, drawn unlike a link
    ctx.strokeStyle = colour('chart-negative');
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([...LOST_DASH]);
    strokeLines(
      ctx,
      state.lost.filter((line) => line.a.alpha > 0.5 && line.b.alpha > 0.5),
    );
    ctx.setLineDash([]);
  }
  ctx.lineCap = 'round';
  for (const line of lit) {
    const inward = line.b === active;
    ctx.globalAlpha = Math.min(line.a.alpha, line.b.alpha) * 0.95;
    ctx.strokeStyle = colour(inward ? 'chart-positive' : 'chart-1');
    ctx.lineWidth = inward ? 2.25 : 1.5;
    ctx.setLineDash(inward ? [...IN_DASH] : []);
    strokeLines(ctx, [line]);
  }
  ctx.setLineDash([]);
  if (state.route !== null && state.route.length > 1) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour('primary');
    ctx.lineWidth = ROUTE_WIDTH;
    ctx.beginPath();
    state.route.forEach((point, i) => {
      if (i === 0) ctx.moveTo(point.sx, point.sy);
      else ctx.lineTo(point.sx, point.sy);
    });
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  const onRoute = new Set(state.route ?? []);
  for (const point of points) {
    if (point.alpha < 0.02) continue;
    const inLight = active === null || point === active || (around?.has(point) ?? false);
    ctx.globalAlpha = point.alpha * (inLight ? 1 : 0.4);
    ctx.beginPath();
    ctx.arc(point.sx, point.sy, point.r, 0, Math.PI * 2);
    if (point.degree === 0) {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = point.outline ?? point.colour;
      ctx.stroke();
    } else {
      ctx.fillStyle = point.colour;
      ctx.fill();
      if (point.outline !== null) {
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
    if (state.added.has(point) || (state.rings.has(point) && point.alpha >= 0.5) || onRoute.has(point)) {
      ctx.globalAlpha = point.alpha;
      ctx.lineWidth = state.added.has(point) ? 2 : 1;
      ctx.strokeStyle = colour(
        onRoute.has(point) ? 'primary' : state.added.has(point) ? 'chart-positive' : 'foreground-tertiary',
      );
      ctx.beginPath();
      ctx.arc(point.sx, point.sy, point.r + (state.added.has(point) ? 4.5 : 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (active !== null && (point === active || (around?.has(point) ?? false))) {
      ctx.globalAlpha = point.alpha;
      ctx.lineWidth = point === active ? 1.75 : 1;
      ctx.strokeStyle = colour('foreground');
      ctx.beginPath();
      ctx.arc(point.sx, point.sy, point.r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.textBaseline = 'middle';
  if (focused === null) {
    for (const group of groups) {
      // The name stands over the cloud like a caption, clear of its dots
      const [gx, middle] = groupSpot(group, state);
      const gy = middle - group.radius * view.k - 13;
      const goal = state.hover?.group === group ? GROUP_SIZE_HOVER : GROUP_SIZE;
      group.size = state.reducedMotion ? goal : group.size + (goal - group.size) * 0.25;
      ctx.font = `${Math.round(group.size * 10) / 10}px ${state.fontFamily}`;
      const wide = ctx.measureText(group.label).width;
      ctx.globalAlpha = pointed === null ? 1 : 0.55;
      drawText(ctx, state, group.label, gx - wide / 2, gy, colour('foreground'));
      ctx.font = `${NAME_SIZE - 1}px ${state.fontFamily}`;
      drawText(ctx, state, String(group.ids.length), gx + wide / 2 + 5, gy - 5, colour('foreground-tertiary'));
      group.box = [gx - wide / 2 - 8, gy - 12, gx + wide / 2 + 28, gy + 12];
    }
  }
  ctx.font = `${NAME_SIZE}px ${state.fontFamily}`;
  const written: Box[] = [];
  for (const point of points) {
    if (point.alpha < 0.5 || point === active) continue;
    const neighbour = (around?.has(point) ?? false) || onRoute.has(point);
    if (!(neighbour || (focused === null && state.named.has(point)))) continue;
    // Around a selected page the names stand outside the fan: left of the pages on the left
    const leftward = focused !== null && point.sx < focused.sx;
    const x = point.sx + (leftward ? -1 : 1) * (point.r + 6);
    const wide = ctx.measureText(point.name).width;
    const box: Box = leftward ? [x - wide, point.sy - 7, x, point.sy + 7] : [x, point.sy - 7, x + wide, point.sy + 7];
    // A name never covers another: the one met first keeps its place
    if (written.some((other) => overlaps(box, other))) continue;
    written.push(box);
    ctx.globalAlpha = point.alpha * (neighbour ? 1 : pointed === null ? 0.85 : 0.3);
    drawText(
      ctx,
      state,
      point.name,
      x,
      point.sy,
      colour(neighbour || state.searching ? 'foreground' : 'foreground-secondary'),
      leftward ? 'right' : 'left',
    );
  }
  if (active !== null && active.alpha > 0.5) {
    ctx.globalAlpha = 1;
    drawPlate(ctx, state, active, focused !== null);
  }
  ctx.globalAlpha = 1;
}
