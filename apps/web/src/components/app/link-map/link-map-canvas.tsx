'use client';

import { useEffect, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react';

import { isDarkTheme, readColorToken } from '@/lib/design/read-tokens';

import { exportRatio, savePng } from './save-image';
import { clusterLayout, columnLayout, stepMotion, type ClusterNode, type Spot } from '@/lib/internal-links/map-cluster';
import { nearestInDirection, type Arrow, type Place } from '@/lib/internal-links/map-keys';
import { MAX_NAMES, nameBudget, overlaps, type Box } from '@/lib/internal-links/map-names';
import { nearRibbon, ribbonsOf } from '@/lib/internal-links/map-ribbons';
import type { MapFocus } from '@/lib/internal-links/map-focus';

import {
  GROUP_SIZE,
  NAME_SIZE,
  POINTER_REACH,
  drawMap,
  type DrawState,
  type MapChip,
  type MapGroup,
  type MapHover,
  type MapLine,
  type MapPoint,
  type MapRibbon,
  type MapView,
  type PointStyle,
} from './draw-map';
import { MAP_FOOT, MAP_TOP } from './map-room';

/** Zoom limits of the canvas. */
export const MAP_ZOOM = { min: 0.3, max: 8 } as const;
/** The push of the pointer, in pixels per second squared at its tip: enough to stir, too little to dodge a click. */
const NUDGE = 300;
/** How much of a dragged page's way the pages it links with follow. */
const FOLLOW = 0.45;
/** How much of a page shows while it is out of the light. */
const DIM = 0.14;
/** How far the camera may zoom when it moves in to a fan: a fan wants a view in which its pages are not specks. */
const FAN_ZOOM = { min: 0.7, max: 1.6 } as const;
/** How much a key press zooms. */
const KEY_ZOOM = 1.4;
const ARROWS: Readonly<Record<string, Arrow>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};
/** From this zoom on, pages with no link carry their name too. */
const NAME_ALL_ZOOM = 2.2;
/** Pages shown on each side of a selected page; the rest are counted in a chip and listed in the panel. */
const FAN_LIMIT = 12;
/** Pixels between two rows of the fan (the layout's rows). */
const FAN_ROW = 30;
/** Room a fan keeps on each side for the names of its pages (pixels). */
const NAME_ROOM = 235;
/** Glowing pages on a night canvas: the ones with the most links. */
const GLOWING = 60;
/** Farther than this between press and release is a drag, not a click. */
const CLICK_SLOP = 4;
const GOLDEN_ANGLE = 2.399963;

export interface MapEdgeInput {
  from: string;
  to: string;
}

export interface LinkMapCanvasHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
  /** Saves the whole map as a PNG, whatever the view is now. */
  save: (fileName: string) => void;
  /** Brings the given pages into view. */
  frame: (ids: readonly string[]) => void;
  /** Where a page is on the canvas now, in CSS pixels; null for a page that is not on the map. */
  screenOf: (id: string) => readonly [number, number] | null;
}

export interface LinkMapCanvasProps {
  nodes: readonly ClusterNode[];
  edges: readonly MapEdgeInput[];
  /** These four are read once per picture: pass stable functions, a new one is a new picture. */
  styleOf: (id: string) => PointStyle;
  clusterOf: (id: string) => { key: string; label: string };
  nameOf: (id: string) => string;
  /** What is lit and what is selected; may change without a new picture. */
  focus: MapFocus;
  /** A multiplier of the size of a dot, by page, while a highlight is on; null for every dot at its own size. */
  weights?: ReadonlyMap<string, number> | null;
  /** The pages of the path being shown, in order; one page while the second is still to be chosen. */
  route?: readonly string[] | null | undefined;
  /** Changes overlay: pages added since the last crawl, links lost since then. Empty when it is off. */
  added?: ReadonlySet<string> | undefined;
  lost?: readonly MapEdgeInput[] | undefined;
  /** Pages ringed to show they are in the first tier (the Most links in highlight). */
  rings?: ReadonlySet<string> | undefined;
  /** What is said aloud when a page is selected or the keys reach it. */
  describe: (id: string) => string;
  spokes: boolean;
  /** Every page link is drawn at rest, faint. */
  allLinks: boolean;
  /** Width of the docked panel (0 when it is closed): the map fits into the room left of it. */
  panelRoom: number;
  /** The words drawn on the canvas, translated by the caller. */
  words: {
    chip: (count: number) => string;
    ribbon: (a: string, b: string, total: number, ab: number, ba: number) => readonly string[];
  };
  /** A chip under a column was pressed: the list of that side. */
  onMore: (side: 'left' | 'right') => void;
  /** The first press on the canvas (the hint pill goes). */
  onPress?: () => void;
  reducedMotion: boolean;
  /** What the map shows, for a reader who cannot see it. */
  label: string;
  /** Grouped another way is another picture: the view is kept across pictures with the same key. */
  viewKey: string;
  /** A page was clicked (its id), or the background (null). */
  onSelect: (id: string | null) => void;
  /** True while something over the map has the keys (the page drawer, the help). */
  blocked?: () => boolean;
  ref?: Ref<LinkMapCanvasHandle>;
}

interface Press {
  at: readonly [number, number];
  world: readonly [number, number];
  view: MapView;
  target: MapHover | null;
  moved: boolean;
}

interface Engine {
  handle: LinkMapCanvasHandle;
  retarget: () => void;
  wake: () => void;
  destroy: () => void;
}

/** What survives a remount of the picture: where the reader looked. */
let kept: { key: string; view: MapView | null } = { key: '', view: null };

/**
 * Resolves a token to a colour the canvas can paint. Colours are kept until `forget` is called, which a change of
 * theme calls (C10).
 */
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

const baseSize = (degree: number): number => 2.4 + 1.1 * Math.sqrt(degree);

const clampZoom = (k: number): number => Math.min(MAP_ZOOM.max, Math.max(MAP_ZOOM.min, k));

/** The canvas engine: everything that changes per frame lives here, never in React state. */
function createEngine(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  read: () => LinkMapCanvasProps,
  announce: (words: string) => void,
): Engine | null {
  const found = canvas.getContext('2d');
  if (found === null) return null;
  // Typed on its own so the functions below, which are hoisted, need no check of their own
  const ctx: CanvasRenderingContext2D = found;
  ctx.lineJoin = 'round';
  const initial = read();
  const { colour, forget } = palette(host);
  const rootStyle = getComputedStyle(document.documentElement);
  const fontFamily = rootStyle.getPropertyValue('--font-mono-stack').trim() || 'ui-monospace, monospace';

  const clusters = new Map(initial.nodes.map((node) => [node.id, initial.clusterOf(node.id)]));
  const { homes, groups: laid } = clusterLayout(initial.nodes, (id) => clusters.get(id)?.key ?? '');
  const groups: MapGroup[] = laid.map((group) => ({
    ...group,
    label: clusters.get(group.ids[0] ?? '')?.label ?? group.key,
    size: GROUP_SIZE,
    box: null,
    token: '',
    colour: '',
  }));
  const groupByKey = new Map(groups.map((group) => [group.key, group]));
  const fresh = kept.key !== initial.viewKey;

  const points: MapPoint[] = [];
  initial.nodes.forEach((node, i) => {
    const home: Spot = homes.get(node.id) ?? [0, 0];
    const group = groupByKey.get(clusters.get(node.id)?.key ?? '');
    if (group === undefined) return;
    const degree = node.in + node.out;
    // A map seen for the first time opens from the middle of its groups
    const start: Spot = fresh && !initial.reducedMotion ? [group.x, group.y] : home;
    points.push({
      id: node.id,
      name: initial.nameOf(node.id),
      group,
      degree,
      hx: home[0],
      hy: home[1],
      x: start[0],
      y: start[1],
      vx: 0,
      vy: 0,
      tx: home[0],
      ty: home[1],
      alpha: 1,
      goal: 1,
      size: baseSize(degree),
      phase: i * GOLDEN_ANGLE,
      style: initial.styleOf(node.id),
      colour: '',
      outline: null,
      sx: 0,
      sy: 0,
      r: 0,
      near: 0,
      width: 0,
    });
  });
  const paint = (): void => {
    for (const point of points) {
      point.colour = colour(point.style.token);
      point.outline = point.style.outline === undefined ? null : colour(point.style.outline);
    }
  };
  const paintGroups = (): void => {
    for (const group of groups) {
      const first = points.find((point) => point.group === group);
      group.token = first?.style.token ?? 'chart-other';
      group.colour = colour(group.token);
    }
  };
  paint();
  paintGroups();
  const byId = new Map(points.map((point) => [point.id, point]));
  const lines: MapLine[] = [];
  const linked = new Map<MapPoint, Set<MapPoint>>(points.map((point) => [point, new Set<MapPoint>()]));
  for (const edge of initial.edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (a === undefined || b === undefined) continue;
    lines.push({ a, b });
    linked.get(a)?.add(b);
    linked.get(b)?.add(a);
  }
  const byDegree = [...points].sort((a, b) => b.degree - a.degree || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // The pages with the most links glow on the night canvas
  const glowing = new Set(byDegree.slice(0, GLOWING));
  // At rest the links between two groups are drawn as one ribbon as wide as their number says
  const ribbons: MapRibbon[] = ribbonsOf(lines.map((line) => [line.a.group, line.b.group] as const)).map((ribbon) => ({
    ...ribbon,
    geom: null,
    width: 0,
  }));

  const state: DrawState = {
    width: 1,
    height: 1,
    ratio: 1,
    view: { k: 1, x: 0, y: 0 },
    points,
    byId,
    lines,
    groups,
    ribbons,
    chips: [],
    glowing,
    night: isDarkTheme(),
    allLinks: initial.allLinks,
    ribbonWords: (ribbon) => read().words.ribbon(ribbon.a.label, ribbon.b.label, ribbon.n, ribbon.ab, ribbon.ba),
    linked,
    selected: null,
    fan: false,
    named: new Set(),
    route: null,
    added: new Set(),
    lost: [],
    rings: new Set(),
    cursor: null,
    searching: false,
    spokes: initial.spokes,
    reducedMotion: initial.reducedMotion,
    hover: null,
    pointer: null,
    pressing: false,
    held: null,
    now: 0,
    colour,
    fontFamily,
  };
  let goalView: MapView | null = null;
  let fitted = true;
  let press: Press | null = null;
  let namedFor = '';
  let room = initial.panelRoom;
  let cursor: MapPoint | null = null;
  // The cursor is the keyboard's: a mouse selection or a click on the background clears it
  let keyboard = false;
  let raf = 0;
  let last = 0;

  const toWorld = (sx: number, sy: number, view: MapView = state.view): readonly [number, number] => [
    (sx - state.width / 2) / view.k + view.x,
    (sy - state.height / 2) / view.k + view.y,
  ];
  // The camera moves in to a fan and back out: the view it had before is kept to go back to
  let wasFan = false;
  let beforeFan: { view: MapView; fitted: boolean } | null = null;
  // The pages of the path last framed: a new path, or a new start, brings the camera to it once
  let framedRoute = '';

  /** The view that shows the given spots whole, with room for names and the controls. */
  const frameOf = (spots: readonly Spot[], margin: number): MapView => {
    // Nothing to show (every group switched off in the legend): the plain view, never a view without a place
    if (spots.length === 0) return { k: 1, x: 0, y: 0 };
    const xs = spots.map((spot) => spot[0]);
    const ys = spots.map((spot) => spot[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const spanX = Math.max(1, maxX - minX + margin);
    const spanY = Math.max(1, maxY - minY + margin);
    // The panel, when it is open, takes the right side of the canvas
    const k = clampZoom(
      Math.min((state.width - room - 48) / spanX, (state.height - MAP_FOOT - MAP_TOP - 32) / spanY, 4),
    );
    // Centred in the room between the row of chips on top and the foot, where the controls and the legend stand
    return { k, x: (maxX + minX) / 2 + room / 2 / k, y: (maxY + minY) / 2 + (MAP_FOOT - MAP_TOP) / 2 / k };
  };
  // Every cloud whole, with the room its caption takes above it
  const fitView = (): MapView =>
    frameOf(
      groups.flatMap((group): Spot[] => [
        [group.x - group.radius, group.y - group.radius - 40],
        [group.x + group.radius, group.y + group.radius],
      ]),
      40,
    );

  function wake(): void {
    if (raf !== 0) return;
    raf = requestAnimationFrame(tick);
  }

  function moveView(next: MapView, animate: boolean): void {
    fitted = false;
    if (animate && !read().reducedMotion) goalView = next;
    else {
      state.view = next;
      goalView = null;
    }
    wake();
  }

  /** Where every page belongs now: at home, or around the selected page; and how much of it shows. */
  function retarget(keepNames = false): void {
    const props = read();
    const { focus } = props;
    state.reducedMotion = props.reducedMotion;
    state.spokes = props.spokes;
    state.allLinks = props.allLinks;
    const roomChanged = props.panelRoom !== room;
    room = props.panelRoom;
    state.chips = [];
    state.selected = focus.selected !== null && byId.has(focus.selected) ? focus.selected : null;
    state.searching = focus.lit !== null;
    const route = (props.route ?? []).flatMap((id) => byId.get(id) ?? []);
    state.route = route.length > 0 ? route : null;
    // One page is a path with its second page still to be chosen: nothing dims, so any page can be clicked
    const routing = route.length >= 2;
    state.added = new Set((props.added ? [...props.added] : []).flatMap((id) => byId.get(id) ?? []));
    state.rings = new Set((props.rings ? [...props.rings] : []).flatMap((id) => byId.get(id) ?? []));
    state.lost = (props.lost ?? []).flatMap((edge) => {
      const a = byId.get(edge.from);
      const b = byId.get(edge.to);
      return a === undefined || b === undefined ? [] : [{ a, b }];
    });
    for (const point of points) {
      point.size = baseSize(point.degree) * (props.weights?.get(point.id) ?? 1);
    }
    let spots: Map<string, Spot> | null = null;
    // A page with no link has no fan to open: it stays where it is and the rest of the map dims
    const wasFanBefore = wasFan;
    // Only neighbours that are on the map count: a legend switch can hide some of them
    const onMap = (ids: ReadonlySet<string>): string[] =>
      [...ids].filter((id) => byId.has(id) && id !== state.selected);
    const sources = onMap(focus.sources);
    const targets = onMap(focus.targets);
    state.fan = route.length === 0 && state.selected !== null && sources.length + targets.length > 0;
    if (state.selected !== null && keyboard) cursor = byId.get(state.selected) ?? null;
    state.cursor = state.selected === null && keyboard ? cursor : null;
    if (state.fan && state.selected !== null) {
      const home = byId.get(state.selected);
      if (!wasFan && home !== undefined) {
        beforeFan = { view: { ...state.view }, fitted };
        // The camera puts the page where the fan wants it: the middle of the room the panel leaves
        const k = Math.min(FAN_ZOOM.max, Math.max(FAN_ZOOM.min, state.view.k));
        const target: Spot = [(state.width - room) / 2, (state.height - MAP_FOOT) / 2 + 8];
        moveView(
          { k, x: home.hx - (target[0] - state.width / 2) / k, y: home.hy - (target[1] - state.height / 2) / k },
          true,
        );
      }
      // The fan is placed for the view the camera is moving to
      const view = goalView ?? state.view;
      // Built in pixels around the middle of the room the panel leaves, then moved into the map
      const middle: Spot = [(state.width - room) / 2, (state.height - MAP_FOOT) / 2 + 8];
      // A column keeps room outside it for the names, which run away from the middle
      const gap = Math.max(90, Math.min(250, (state.width - room - 2 * NAME_ROOM) / 2));
      const limit = Math.max(4, Math.min(FAN_LIMIT, Math.floor((state.height - MAP_FOOT - 110) / FAN_ROW)));
      const laid = columnLayout(state.selected, sources, targets, {
        x: middle[0],
        y: middle[1],
        gap,
        limit,
        rank: (id) => byId.get(id)?.degree ?? 0,
      });
      spots = new Map([...laid.spots].map(([id, [sx, sy]]): [string, Spot] => [id, toWorld(sx, sy, view)]));
      state.chips = laid.chips.map((chip): MapChip => ({
        ...chip,
        world: toWorld(chip.x, chip.y, view),
        label: props.words.chip(chip.count),
        box: null,
      }));
    } else if (wasFan && beforeFan !== null) {
      const back = beforeFan;
      beforeFan = null;
      if (back.fitted) {
        moveView(fitView(), true);
        fitted = true;
      } else moveView(back.view, true);
    }
    wasFan = state.fan;
    // A map nobody has moved follows the room it has: a panel opening or closing re-fits it
    if (roomChanged && fitted && !state.fan && !wasFanBefore) {
      moveView(fitView(), true);
      fitted = true;
    }
    // A path brings the camera to its pages, inside the room the panel leaves; a single page (the start, with its second
    // page still to be chosen) is shown with room around it. A route that did not change leaves the camera to the reader.
    const routeKey = route.map((point) => point.id).join('>');
    if (routeKey !== framedRoute) {
      framedRoute = routeKey;
      if (route.length > 0 && !state.fan) {
        moveView(
          frameOf(
            route.map((point): Spot => [point.hx, point.hy]),
            route.length === 1 ? 500 : 160,
          ),
          true,
        );
      }
    }
    const onRoute = new Set(route);
    for (const point of points) {
      const spot = spots?.get(point.id);
      [point.tx, point.ty] = spot ?? [point.hx, point.hy];
      if (spots !== null) point.goal = spot === undefined ? 0 : 1;
      else if (routing) point.goal = onRoute.has(point) ? 1 : DIM;
      else point.goal = focus.lit !== null && !focus.lit.has(point.id) ? DIM : 1;
    }
    if (!keepNames) namedFor = '';
  }

  /** The pages that carry their name: the ones with more links first, and none that would cover another. */
  function nameOverview(): void {
    // The key follows the view's place too: names are chosen for the pages in view, so a pan of a few dozen pixels
    // brings other pages in
    const key = `${Math.round(state.view.k * 1000)}|${Math.round((state.view.x * state.view.k) / 48)}|${Math.round((state.view.y * state.view.k) / 48)}|${state.width}|${state.searching}|${state.route?.length ?? 0}`;
    if (key === namedFor) return;
    namedFor = key;
    const named = new Set<MapPoint>();
    ctx.font = `${NAME_SIZE}px ${fontFamily}`;
    const taken: Box[] = groups.map((group) => {
      const half = (ctx.measureText(group.label).width / 2 + 24) / state.view.k;
      return [group.x - half, group.y - group.radius - 26 / state.view.k, group.x + half, group.y - group.radius];
    });
    // Only the pages in view are named, and no more than the zoom allows: this runs on every step of a zoom
    const budget = state.searching ? MAX_NAMES : nameBudget(state.view.k);
    const [west, north] = toWorld(0, 0);
    const [east, south] = toWorld(state.width, state.height);
    for (const point of byDegree) {
      if (named.size >= budget) break;
      if (point.hx < west || point.hx > east || point.hy < north || point.hy > south) continue;
      if (point.goal < 1 || !(point.degree > 0 || state.view.k >= NAME_ALL_ZOOM || state.searching)) continue;
      if (point.width === 0) point.width = ctx.measureText(point.name).width;
      const left = point.hx + (point.size + 6) / state.view.k;
      const box: Box = [
        left,
        point.hy - 7 / state.view.k,
        left + (point.width + 6) / state.view.k,
        point.hy + 7 / state.view.k,
      ];
      if (taken.some((other) => overlaps(box, other))) continue;
      taken.push(box);
      named.add(point);
    }
    state.named = named;
  }

  function tick(now: number): void {
    raf = 0;
    const props = read();
    // After a rest the clock has run on: a frame never counts for more than a thirtieth of a second
    const seconds = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
    last = now;
    // An inspector or a menu over the map takes the pointer without the canvas hearing of it
    if (state.pointer !== null && press === null && props.blocked?.() === true) {
      state.pointer = null;
      state.hover = null;
      setCursor();
    }
    const still = props.reducedMotion;
    state.reducedMotion = still;
    let moving = false;
    if (goalView !== null) {
      const ease = Math.min(1, seconds * 9);
      const view = state.view;
      state.view = {
        k: view.k + (goalView.k - view.k) * ease,
        x: view.x + (goalView.x - view.x) * ease,
        y: view.y + (goalView.y - view.y) * ease,
      };
      if (
        Math.abs(goalView.k / state.view.k - 1) < 0.002 &&
        Math.hypot(goalView.x - state.view.x, goalView.y - state.view.y) * state.view.k < 0.5
      ) {
        state.view = goalView;
        goalView = null;
      } else moving = true;
    }
    if (still) {
      for (const point of points) {
        if (point !== state.held) [point.x, point.y, point.vx, point.vy] = [point.tx, point.ty, 0, 0];
        point.alpha = point.goal;
      }
    } else {
      const spot = state.pointer === null ? null : toWorld(state.pointer[0], state.pointer[1]);
      // The pointer stirs the overview only: around a selected page everything keeps its place
      const push =
        spot !== null && press === null && !state.fan
          ? { x: spot[0], y: spot[1], radius: POINTER_REACH / state.view.k, push: NUDGE / state.view.k }
          : null;
      // The page pointed at is spared the push so it can be clicked; it still travels to where it belongs
      const energy = stepMotion(points, seconds, { pointer: push, held: state.held, calm: state.hover?.page ?? null });
      // At rest: slower than 2 pixels a second and within a third of a pixel of its place
      if (push === null && energy * state.view.k * state.view.k > 4) moving = true;
      for (const point of points) {
        if (Math.abs(point.goal - point.alpha) < 0.01) point.alpha = point.goal;
        else {
          point.alpha += (point.goal - point.alpha) * Math.min(1, seconds * 8);
          moving = true;
        }
      }
    }
    state.now = now;
    if (!state.fan) nameOverview();
    drawMap(ctx, state);
    // The drift runs only while the pointer is on the map, so a map nobody looks at costs nothing
    if (moving || (state.pointer !== null && !still)) wake();
  }

  function hit(sx: number, sy: number): MapHover | null {
    let page: MapPoint | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const point of points) {
      // Around a path the others are dim but still reachable, so another second page can be picked
      if (point.alpha < (state.route === null ? 0.5 : DIM)) continue;
      const distance = Math.hypot(point.sx - sx, point.sy - sy);
      if (distance < Math.max(point.r + 5, 11) && distance < nearest) {
        page = point;
        nearest = distance;
      }
    }
    if (page !== null) return { page };
    const inside = (box: readonly [number, number, number, number] | null): boolean =>
      box !== null && sx >= box[0] && sx <= box[2] && sy >= box[1] && sy <= box[3];
    if (state.fan) {
      const chip = state.chips.find(({ box }) => inside(box));
      return chip === undefined ? null : { chip };
    }
    const group = groups.find(({ box }) => inside(box));
    if (group !== undefined) return { group };
    if (state.selected !== null) return null;
    // A band between two groups: near enough to its curve
    const ribbon = ribbons.find(({ geom, width }) =>
      geom === null ? false : nearRibbon([sx, sy], [geom[0], geom[1]], [geom[2], geom[3]], [geom[4], geom[5]], width),
    );
    return ribbon === undefined ? null : { ribbon };
  }

  const place = (event: PointerEvent | WheelEvent): readonly [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const setCursor = (): void => {
    canvas.style.cursor =
      press?.moved === true
        ? 'grabbing'
        : state.hover?.page || state.hover?.chip
          ? 'pointer'
          : state.hover?.group
            ? 'grab'
            : 'default';
  };

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const [sx, sy] = place(event);
    if (typeof canvas.setPointerCapture === 'function') canvas.setPointerCapture(event.pointerId);
    press = { at: [sx, sy], world: toWorld(sx, sy), view: { ...state.view }, target: hit(sx, sy), moved: false };
    state.pressing = true;
    read().onPress?.();
    keyboard = false;
    cursor = null;
    state.cursor = null;
    announce('');
    // The fan was laid out for the view the camera is moving to: a press lands there, not part-way
    if (goalView !== null && state.fan) state.view = goalView;
    goalView = null;
  };

  const onMove = (event: PointerEvent): void => {
    const pointer = place(event);
    state.pointer = pointer;
    if (press === null) {
      state.hover = hit(pointer[0], pointer[1]);
      setCursor();
      wake();
      return;
    }
    if (!press.moved && Math.hypot(pointer[0] - press.at[0], pointer[1] - press.at[1]) <= CLICK_SLOP) return;
    press.moved = true;
    const [x, y] = toWorld(pointer[0], pointer[1]);
    const { target } = press;
    if (target?.page !== undefined) {
      const held = target.page;
      state.held = held;
      retarget(true);
      [held.x, held.y, held.vx, held.vy] = [x, y, 0, 0];
      for (const other of linked.get(held) ?? []) {
        other.tx += (x - held.tx) * FOLLOW;
        other.ty += (y - held.ty) * FOLLOW;
      }
    } else if (target?.group !== undefined) {
      for (const id of target.group.ids) {
        const point = byId.get(id);
        if (point === undefined) continue;
        point.tx = point.hx + x - press.world[0];
        point.ty = point.hy + y - press.world[1];
      }
    } else {
      fitted = false;
      state.view = {
        k: state.view.k,
        x: press.view.x - (pointer[0] - press.at[0]) / state.view.k,
        y: press.view.y - (pointer[1] - press.at[1]) / state.view.k,
      };
    }
    setCursor();
    wake();
  };

  const onUp = (event: PointerEvent): void => {
    if (press === null) return;
    const { target, moved } = press;
    press = null;
    state.pressing = false;
    state.held = null;
    if (typeof canvas.hasPointerCapture === 'function' && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    const props = read();
    if (moved) retarget();
    else if (target?.page !== undefined)
      props.onSelect(props.focus.selected === target.page.id ? null : target.page.id);
    else if (target?.chip !== undefined) props.onMore(target.chip.side);
    else if (target?.group !== undefined) {
      moveView(
        frameOf(
          target.group.ids.map((id): Spot => homes.get(id) ?? [0, 0]),
          120,
        ),
        true,
      );
    } else if (props.focus.selected !== null || props.blocked?.() === true) props.onSelect(null);
    const pointer = place(event);
    state.hover = hit(pointer[0], pointer[1]);
    setCursor();
    wake();
  };

  const onCancel = (event: PointerEvent): void => {
    // A press the browser takes away is a drag that ended, never a click
    if (press !== null) press.moved = true;
    onUp(event);
  };

  const onLeave = (): void => {
    if (press !== null) return;
    state.pointer = null;
    state.hover = null;
    setCursor();
    wake();
  };

  const zoomAt = (sx: number, sy: number, k: number, animate: boolean): void => {
    // A press that comes while the last ease is still running builds on where that ease is going
    const from = animate && goalView !== null ? goalView : state.view;
    const [x, y] = toWorld(sx, sy, from);
    const next = clampZoom(k);
    moveView({ k: next, x: x - (sx - state.width / 2) / next, y: y - (sy - state.height / 2) / next }, animate);
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const [sx, sy] = place(event);
    zoomAt(sx, sy, state.view.k * Math.exp(-event.deltaY * 0.0015), false);
  };
  const fit = (): void => {
    moveView(fitView(), true);
    fitted = true;
  };
  const onDouble = (event: MouseEvent): void => {
    const box = canvas.getBoundingClientRect();
    if (hit(event.clientX - box.left, event.clientY - box.top) === null) fit();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const { target } = event;
    // An open menu or dialog takes Escape before the map does
    if (target instanceof Element && target.closest('[role="menu"], [role="dialog"]') !== null) return;
    const props = read();
    if (props.blocked?.() === true) return;
    if (props.focus.selected !== null) props.onSelect(null);
  };

  const placeOf = (point: MapPoint): Place => ({ id: point.id, x: point.sx, y: point.sy });
  /** Arrow keys, Enter, plus and minus on the focused map (plan 13, P7). */
  const onHostKey = (event: KeyboardEvent): void => {
    if (event.target !== host || event.altKey || event.ctrlKey || event.metaKey) return;
    const arrow = ARROWS[event.key];
    if (arrow !== undefined) {
      event.preventDefault();
      keyboard = true;
      const props = read();
      const at = (props.focus.selected === null ? cursor : byId.get(props.focus.selected)) ?? null;
      if (at === null) {
        // The first press lands on the page with the most links, without opening anything
        cursor = byDegree.find((point) => point.alpha >= 0.5) ?? null;
        state.cursor = cursor;
        if (cursor !== null) announce(props.describe(cursor.id));
        wake();
        return;
      }
      const shown = (point: MapPoint): boolean => point.alpha >= 0.5 && point !== at;
      const near = [...(linked.get(at) ?? [])].filter(shown).map(placeOf);
      let id = nearestInDirection(placeOf(at), near, arrow);
      // With nothing selected a key may also cross to a page the current one is not linked with
      if (id === null && state.selected === null) {
        id = nearestInDirection(placeOf(at), points.filter(shown).map(placeOf), arrow);
      }
      const next = id === null ? undefined : byId.get(id);
      if (next === undefined) return;
      if (state.selected !== null) props.onSelect(next.id);
      else {
        cursor = next;
        state.cursor = next;
        announce(props.describe(next.id));
        wake();
      }
      return;
    }
    if (event.key === 'Enter') {
      const props = read();
      if (cursor !== null && props.focus.selected !== cursor.id) {
        event.preventDefault();
        keyboard = true;
        props.onSelect(cursor.id);
      }
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomAt(state.width / 2, state.height / 2, (goalView ?? state.view).k * KEY_ZOOM, true);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomAt(state.width / 2, state.height / 2, (goalView ?? state.view).k / KEY_ZOOM, true);
    }
  };
  const onBlur = (): void => {
    announce('');
    keyboard = false;
    cursor = null;
    state.cursor = null;
    wake();
  };

  const resize = (): void => {
    state.width = Math.max(1, host.clientWidth);
    state.height = Math.max(1, host.clientHeight);
    state.ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(state.width * state.ratio);
    canvas.height = Math.round(state.height * state.ratio);
    canvas.style.width = `${state.width}px`;
    canvas.style.height = `${state.height}px`;
    // A resized canvas forgets its drawing state
    ctx.lineJoin = 'round';
    if (fitted) state.view = fitView();
    namedFor = '';
    retarget();
    wake();
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDouble);
  document.addEventListener('keydown', onKey);
  host.addEventListener('keydown', onHostKey);
  host.addEventListener('blur', onBlur);
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);
  // The colours come from the tokens, so a switch of theme repaints the pages and the canvas
  const theme = new MutationObserver(() => {
    forget();
    paint();
    paintGroups();
    state.night = isDarkTheme();
    wake();
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  if (!fresh && kept.view !== null) {
    state.view = kept.view;
    fitted = false;
  }
  kept = { key: initial.viewKey, view: null };
  last = performance.now();
  resize();

  return {
    retarget: () => {
      retarget();
      wake();
    },
    wake,
    handle: {
      zoomBy: (factor) => zoomAt(state.width / 2, state.height / 2, (goalView ?? state.view).k * factor, true),
      fit,
      // Every group whole, drawn at up to four times the screen's pixels; a fan around a selected page stays as it is
      save: (fileName) => {
        const kept = { ratio: state.ratio, view: state.view, goal: goalView };
        const setSize = (): void => {
          canvas.width = Math.round(state.width * state.ratio);
          canvas.height = Math.round(state.height * state.ratio);
          // A resized canvas forgets its drawing state
          ctx.lineJoin = 'round';
        };
        state.ratio = exportRatio(state.width, state.height, state.ratio);
        setSize();
        if (!state.fan) state.view = fitView();
        goalView = null;
        namedFor = '';
        if (!state.fan) nameOverview();
        drawMap(ctx, state);
        savePng(canvas, fileName);
        state.ratio = kept.ratio;
        state.view = kept.view;
        goalView = kept.goal;
        setSize();
        namedFor = '';
        wake();
      },
      frame: (ids) => {
        // A selected page keeps its fan, which was placed for the view in force
        if (read().focus.selected !== null) return;
        // Pages of a group switched off in the legend can match the search and are not on the map
        const spots = ids.flatMap((id): Spot[] => {
          const home = homes.get(id);
          return home === undefined ? [] : [home];
        });
        if (spots.length > 0) moveView(frameOf(spots, 160), true);
      },
      screenOf: (id) => {
        const point = byId.get(id);
        return point === undefined ? null : [point.sx, point.sy];
      },
    },
    destroy: () => {
      // Mid-fan the view is the camera's move to the fan: what is kept is the view the reader had before it
      const home = wasFan && beforeFan !== null ? beforeFan : { view: state.view, fitted };
      kept = { key: initial.viewKey, view: home.fitted ? null : home.view };
      cancelAnimationFrame(raf);
      raf = 0;
      resizer.disconnect();
      theme.disconnect();
      document.removeEventListener('keydown', onKey);
      host.removeEventListener('keydown', onHostKey);
      host.removeEventListener('blur', onBlur);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDouble);
    },
  };
}

/**
 * The Link map on a canvas that moves (plan 12). A dot is a page, a line a link in the body of one page to
 * another. The canvas follows the theme and says what it shows through its label; the search box and the Pages tab
 * are the ways to a page without a pointer.
 */
export function LinkMapCanvas(props: LinkMapCanvasProps): ReactElement {
  const { nodes, edges, styleOf, clusterOf, nameOf, viewKey, ref } = props;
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
      save: (fileName) => engine.current?.handle.save(fileName),
      frame: (ids) => engine.current?.handle.frame(ids),
      screenOf: (id) => engine.current?.handle.screenOf(id) ?? null,
    }),
    [],
  );

  // A new picture: the pages, the links, how they are grouped and coloured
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
  }, [nodes, edges, styleOf, clusterOf, nameOf, viewKey]);

  // What changes without a new picture: the light, the selection, the group lines, the path, the overlay, reduced motion
  const { focus, spokes, reducedMotion, weights, route, added, lost, rings, describe, allLinks, panelRoom } = props;
  useEffect(() => {
    engine.current?.retarget();
  }, [focus, spokes, reducedMotion, weights, route, added, lost, rings, allLinks, panelRoom]);

  // A page that is selected is said aloud; the keys say the page they stand on
  const spoken = focus.selected === null ? said : describe(focus.selected);

  return (
    <div className="absolute inset-0">
      {/* A focusable group, not an image: the keys move between pages. The sentence is its name. */}
      <div
        ref={host}
        role="group"
        // The map takes the arrow keys, Enter, plus and minus while it has focus (plan 13, P7)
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
