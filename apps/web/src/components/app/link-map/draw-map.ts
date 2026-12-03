import { fitChipLabels } from './chip-fit';
import { bundleControls } from '@/lib/internal-links/map-bundle';
import { overlaps, type Box } from '@/lib/internal-links/map-names';
import type { ClusterGroup, ColumnChip, MotionPoint } from '@/lib/internal-links/map-cluster';
import { ribbonBend, ribbonWidth, type Ribbon } from '@/lib/internal-links/map-ribbons';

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
  /** The token and colour of the hub: the colour of the group's first page. */
  token: string;
  colour: string;
}

/** A ribbon between two groups with what the last frame worked out for the hit test. */
export interface MapRibbon extends Ribbon<MapGroup> {
  /** Start, control and end point on screen, and the width in pixels; null before the first frame. */
  geom: readonly [number, number, number, number, number, number] | null;
  width: number;
}

/** The chip under a column of a fan, with its place in the world and where it was drawn last. */
export interface MapChip extends ColumnChip {
  world: readonly [number, number];
  /** The words on the chip, from the caller (they are translated). */
  label: string;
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
  ribbon?: MapRibbon;
  chip?: MapChip;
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
  ribbons: readonly MapRibbon[];
  /** Chips under the columns of a fan. */
  chips: readonly MapChip[];
  /** The pages with the most links: they glow on a night canvas. */
  glowing: ReadonlySet<MapPoint>;
  /** The canvas is a night canvas: glow and additive blending. */
  night: boolean;
  /** The lines of the box that opens over a ribbon the pointer is on. */
  ribbonWords: (ribbon: MapRibbon) => readonly string[];
  /** Every page link is drawn at rest, faint. */
  allLinks: boolean;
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
/** In a fan no dot is wider than a row leaves room for, so the pages in a column never touch. */
const FAN_DOT_CAP = 11;
/** How far a link in hand bends, all the same way, so a fan swirls. */
const FAN_BEND = 0.1;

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
  const { width, height, view, points, lines, groups, linked, colour, night } = state;
  const seconds = state.now / 1000;
  ctx.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colour('background');
  ctx.fillRect(0, 0, width, height);

  // Dots shrink with the map, a little slower, so a small canvas does not turn the clouds into blobs
  const grow = Math.min(2.2, Math.max(0.5, view.k ** 0.75));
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
    const size = focused === null ? point.size * grow : Math.min(point.size * grow, FAN_DOT_CAP);
    point.r = size * (point === active ? 1.35 : 1);
    point.near =
      state.pointer !== null && !state.pressing
        ? Math.max(0, 1 - Math.hypot(point.sx - state.pointer[0], point.sy - state.pointer[1]) / POINTER_REACH)
        : 0;
  }

  // On a night canvas lines add their light, so where many cross the map glows
  const light = (on: boolean): void => {
    ctx.globalCompositeOperation = on && night ? 'lighter' : 'source-over';
  };
  const glow = (token: string, blur: number): void => {
    ctx.shadowColor = night ? colour(token) : 'transparent';
    ctx.shadowBlur = night ? blur : 0;
  };
  const unglow = (): void => {
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  };

  // Dashed spokes from the hub of a group to its pages: they say "belongs to", not "links to", so they are dashed
  if (state.spokes && focused === null) {
    // Plain blending, not additive: thousands of dashed lines added together cost a third of the frame rate at 3,000 pages
    ctx.lineWidth = 1;
    ctx.setLineDash([...SPOKE_DASH]);
    for (const group of groups) {
      const [gx, gy] = groupSpot(group, state);
      ctx.strokeStyle = group.colour;
      ctx.globalAlpha = active === null ? (night ? 0.2 : 0.3) : 0.08;
      ctx.beginPath();
      for (const id of group.ids) {
        const point = state.byId.get(id);
        if (point === undefined || point.alpha < 0.5) continue;
        ctx.moveTo(gx, gy);
        ctx.lineTo(point.sx, point.sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // At rest: ribbons from hub to hub, as wide as the number of links between the two groups. Page links stay out
  // of sight until the reader points at a page, selects one or turns on "All page links".
  if (focused === null && state.ribbons.length > 0) {
    light(true);
    const most = state.ribbons[0]?.n ?? 1;
    ctx.lineCap = 'round';
    ctx.strokeStyle = colour('chart-1');
    state.ribbons.forEach((ribbon, index) => {
      const a = groupSpot(ribbon.a, state);
      const b = groupSpot(ribbon.b, state);
      const c = ribbonBend(a, b, index);
      ribbon.geom = [a[0], a[1], c[0], c[1], b[0], b[1]];
      ribbon.width = ribbonWidth(ribbon.n, most);
      const hot = state.hover?.ribbon === ribbon;
      ctx.globalAlpha = hot ? 1 : active === null ? (night ? 0.5 : 0.28) : 0.08;
      ctx.lineWidth = ribbon.width + (hot ? 1.5 : 0);
      glow('chart-1', hot ? 18 : 10);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
      ctx.stroke();
    });
    unglow();
    light(false);
  }

  // Links: the quiet ones (only when asked for), then the links of the page in hand on top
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
    if (!state.allLinks || offScreen(line, width, height)) continue;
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
  light(true);
  for (const line of lit) {
    const inward = line.b === active;
    const token = inward ? 'chart-positive' : 'chart-1';
    ctx.globalAlpha = Math.min(line.a.alpha, line.b.alpha) * (night ? 0.8 : 0.95);
    ctx.strokeStyle = colour(token);
    ctx.lineWidth = inward ? 2.25 : 1.5;
    ctx.setLineDash(inward ? [...IN_DASH] : []);
    glow(token, 8);
    const dx = line.b.sx - line.a.sx;
    const dy = line.b.sy - line.a.sy;
    ctx.beginPath();
    ctx.moveTo(line.a.sx, line.a.sy);
    ctx.quadraticCurveTo(
      (line.a.sx + line.b.sx) / 2 - dy * FAN_BEND,
      (line.a.sy + line.b.sy) / 2 + dx * FAN_BEND,
      line.b.sx,
      line.b.sy,
    );
    ctx.stroke();
  }
  unglow();
  light(false);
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
    // Pages with no link are the quietest: they are there, but they are not the story
    ctx.globalAlpha = point.alpha * (inLight ? 1 : 0.4) * (point.degree === 0 && active === null ? 0.6 : 1);
    const glows = night && (state.glowing.has(point) || point === active);
    if (glows) glow(point.style.token, point === active ? 16 : 7);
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
    if (glows) unglow();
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
      // The name of the group stands above its cloud, clear of the pages; a small glowing dot marks the middle the
      // spokes start from
      const [gx, middle] = groupSpot(group, state);
      const gy = middle - group.radius * view.k - 12;
      const goal = state.hover?.group === group ? GROUP_SIZE_HOVER : GROUP_SIZE;
      group.size = state.reducedMotion ? goal : group.size + (goal - group.size) * 0.25;
      ctx.globalAlpha = pointed === null ? 1 : 0.55;
      glow(group.token, 12);
      ctx.fillStyle = group.colour;
      ctx.beginPath();
      ctx.arc(gx, middle, 3.5, 0, Math.PI * 2);
      ctx.fill();
      unglow();
      ctx.font = `${Math.round(group.size * 10) / 10}px ${state.fontFamily}`;
      const wide = ctx.measureText(group.label).width;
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
    if (focused === null) {
      // At rest a name stands on a plate of the canvas colour, so it reads over dots and lines
      ctx.save();
      ctx.globalAlpha *= 0.82;
      ctx.fillStyle = colour('background');
      ctx.beginPath();
      ctx.roundRect(point.sx + point.r + 3, point.sy - 8, wide + 6, 16, 4);
      ctx.fill();
      ctx.restore();
    }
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
  if (focused !== null) {
    ctx.font = `${NAME_SIZE}px ${state.fontFamily}`;
    // A button, not a caption: it is the only way to the pages the column does not show
    const padX = 12;
    const high = 26;
    const spots = state.chips.map((chip) => ({
      x: (chip.world[0] - view.x) * view.k + width / 2,
      y: (chip.world[1] - view.y) * view.k + height / 2,
      label: chip.label,
    }));
    // On a narrow canvas two chips on one line would run into each other: their words give way
    const labels = fitChipLabels(spots, (text) => ctx.measureText(text).width, padX);
    for (const [at, chip] of state.chips.entries()) {
      const { x: sx, y: sy } = spots[at] ?? { x: 0, y: 0 };
      ctx.globalAlpha = 1;
      const label = labels[at] ?? chip.label;
      const wide = ctx.measureText(label).width;
      chip.box = [sx - wide / 2 - padX, sy - high / 2, sx + wide / 2 + padX, sy + high / 2];
      const hot = state.hover?.chip === chip;
      ctx.fillStyle = colour(hot ? 'primary-subtle' : 'surface-elevated');
      ctx.strokeStyle = colour(hot ? 'primary' : 'border-strong');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(chip.box[0], chip.box[1], wide + 2 * padX, high, high / 2);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = colour('foreground');
      ctx.fillText(label, sx, sy + 0.5);
    }
  }
  if (active !== null && active.alpha > 0.5) {
    ctx.globalAlpha = 1;
    drawPlate(ctx, state, active, focused !== null);
  }
  const hot = state.hover?.ribbon;
  if (hot !== undefined && state.pointer !== null && focused === null) {
    // What a band stands for: the links from one group to the other, each way
    const rows = state.ribbonWords(hot);
    ctx.font = `${NAME_SIZE}px ${state.fontFamily}`;
    const wide = Math.max(...rows.map((row) => ctx.measureText(row).width)) + 20;
    const x = Math.min(state.pointer[0] + 14, width - wide - 8);
    const y = Math.min(state.pointer[1] + 14, height - 70);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colour('surface-elevated');
    ctx.strokeStyle = colour('border');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, wide, 60, 6);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    rows.forEach((row, i) => {
      ctx.fillStyle = colour(i === 0 ? 'foreground' : 'foreground-secondary');
      ctx.fillText(row, x + 10, y + 15 + i * 17);
    });
  }
  ctx.globalAlpha = 1;
}
