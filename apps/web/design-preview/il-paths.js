/* global window, document, navigator, setTimeout, clearTimeout, requestAnimationFrame, getComputedStyle, Path2D */
/**
 * Internal links, Link map, Click paths style: a ladder of clicks. The first row is the home page. Each row below
 * holds the pages the chosen page of the row above links to, and the last row holds the choices after the path. The
 * chosen path is in colour and the lines run from each chosen page to the pages it links to.
 *
 * - A page clicked here extends the path it was clicked on: the rows under it are cleared and its own links show.
 * - A page chosen in the search box or in a list of the panel gets the fewest clicks that lead to it from the home page.
 * - A page with no links out says so, and a page no chain of links reaches leaves the ladder at the home page.
 * - The ladder is a canvas: pan, zoom, a minimap, rows down or across, cards that can be moved, a trail of the pages
 *   clicked, arrow keys along the ladder and a path that can be copied. The same canvas is in the app
 *   (features/internal-links/map/click-paths-stage.tsx, lib/internal-links/path-layout.ts).
 * - Escape lets the selected page go. The panel of the selected page is the map's own.
 *
 * The same model is in the app: lib/internal-links/click-paths.ts.
 */
import { el } from './prompts-parts.js';
import { icon } from './perf-ui.js';
import { closeInspector } from './il-drawer.js';
import { exportRatio, savePng } from './il-save-image.js';
import { MAX_K, MIN_K, createMinimap, createViewport } from './il-canvas.js';

/** The most pages a row shows: more would not fit one line, and the panel lists the rest. */
export const ROW_MAX = 18;

/** The pages each page links to: `{ out: Map(id -> Set(id)) }` from a list of `{ from, to }`. */
export function linkIndex(ids, edges) {
  const out = new Map(ids.map((id) => [id, new Set()]));
  edges.forEach((edge) => {
    if (edge.from !== edge.to && out.has(edge.from) && out.has(edge.to)) out.get(edge.from).add(edge.to);
  });
  return out;
}

/** The fewest clicks from `from` to `to`, both included, or null when the links never lead there. */
export function shortestChain(out, from, to) {
  if (from === to) return [from];
  const before = new Map();
  const queue = [from];
  for (let at = 0; at < queue.length; at += 1) {
    const page = queue[at];
    for (const next of out.get(page) ?? []) {
      if (next === from || before.has(next)) continue;
      before.set(next, page);
      if (next === to) {
        const chain = [to];
        for (let back = before.get(to); back !== undefined; back = before.get(back)) chain.unshift(back);
        return chain;
      }
      queue.push(next);
    }
  }
  return null;
}

/** True while every page of the chain is linked from the page before it. */
export function validChain(out, chain) {
  return chain.length > 0 && chain.every((id, at) => at === 0 || (out.get(chain[at - 1])?.has(id) ?? false));
}

/** The rows of a chain: `{ step, ids, picked, more }`, the choices after the last page included. */
export function pathRows({ out, chain, weight }) {
  if (chain.length === 0) return [];
  const rows = [{ step: 0, ids: [chain[0]], picked: chain[0], more: 0 }];
  for (let step = 1; step <= chain.length; step += 1) {
    const parent = chain[step - 1];
    const picked = chain[step] ?? null;
    const behind = new Set(chain.slice(0, step));
    const options = [...(out.get(parent) ?? [])]
      .filter((id) => !behind.has(id) || id === picked)
      .sort((a, b) => weight(b) - weight(a) || String(a).localeCompare(String(b)));
    const kept = options.slice(0, ROW_MAX);
    if (picked !== null && !kept.includes(picked)) kept[ROW_MAX - 1] = picked;
    rows.push({ step, ids: kept, picked, more: options.length - kept.length });
  }
  return rows;
}

const SVG = 'http://www.w3.org/2000/svg';
const NODE_W = 176;
const NODE_H = 52;
const GAP_IN_ROW = 16;
const GAP_BETWEEN_ROWS = 96;
const LABEL_ROOM = 96;
const DRAG_START = 4;
const MORE = '+more';
const CONTROL = 'flex size-7 items-center justify-center rounded-sm text-foreground-secondary hover:bg-surface-hover disabled:text-foreground-disabled disabled:hover:bg-transparent';
const KEY = (step, id) => `${step}:${id}`;

/** Where every page of the ladder stands (world pixels), by `KEY`; mirrors lib/internal-links/path-layout.ts. */
export function layoutPaths(rows, direction) {
  const boxes = new Map();
  const labels = [];
  const widest = Math.max(1, ...rows.map((row) => row.ids.length + (row.more > 0 ? 1 : 0)));
  const along = direction === 'down' ? NODE_W + GAP_IN_ROW : NODE_H + GAP_IN_ROW;
  const across = direction === 'down' ? NODE_H + GAP_BETWEEN_ROWS : NODE_W + GAP_BETWEEN_ROWS;
  const half = (widest * along - GAP_IN_ROW) / 2;
  rows.forEach((row) => {
    const slots = row.more > 0 ? [...row.ids, MORE] : row.ids;
    const start = -((slots.length * along - GAP_IN_ROW) / 2);
    slots.forEach((id, at) => {
      const spot = start + at * along;
      const l = direction === 'down' ? spot : row.step * across;
      const t = direction === 'down' ? row.step * across : spot;
      boxes.set(KEY(row.step, id), { l, t, r: l + NODE_W, b: t + NODE_H });
    });
    labels.push(direction === 'down' ? { step: row.step, l: -half - LABEL_ROOM, t: row.step * across + 16 } : { step: row.step, l: row.step * across, t: -half - 36 });
  });
  const edges = [];
  rows.forEach((row, at) => {
    const below = rows[at + 1];
    if (!below || row.picked === null) return;
    below.ids.forEach((id) => edges.push({ key: `${KEY(row.step, row.picked)}>${id}`, from: KEY(row.step, row.picked), to: KEY(below.step, id), chosen: id === below.picked }));
  });
  return { boxes, labels, edges };
}

const unionOf = (boxes) => boxes.reduce((all, box) => ({ l: Math.min(all.l, box.l), t: Math.min(all.t, box.t), r: Math.max(all.r, box.r), b: Math.max(all.b, box.b) }));

const HELP = [
  ['Pan', 'Drag the empty canvas, scroll, or use the arrow keys when the canvas has focus.'],
  ['Zoom', 'Ctrl or Cmd with the wheel, a pinch, or the plus and minus keys.'],
  ['Move', 'Drag a page to put it where you want it. Reset puts every page back.'],
  ['Click', 'Click a page to extend the path. Click a name in the trail to go back to it.'],
  ['Keys', 'On a page, the arrow keys move along its row and one click on or back.'],
  ['Fit', 'Press 0 or Home on the canvas to fit everything.'],
];

/**
 * Mounts the canvas in `host` (an empty, positioned box). `selected()` is the page selected now; `select(id)` tells
 * the map a page was chosen here. Returns `{ changed, destroy }`: `changed` after the selection moved from outside.
 */
export function mountPaths({ host, ids, edges, home, selected, select, labelOf, pathOf, weight, swatchOf, groups, swatchOfGroup, panelOpen, blocked, focusRing }) {
  const out = linkIndex(ids, edges);
  const infoOf = new Map(ids.map((id) => [id, 0]));
  edges.forEach((edge) => infoOf.set(edge.from, (infoOf.get(edge.from) ?? 0) + 1));
  let clicked = [];
  let landed = false;
  let direction = 'down';
  let moved = new Map();
  let rows = [];
  let layout = layoutPaths([], 'down');
  let chain = [home];
  let followed = null;
  let lit = null;
  let minimapOn = true;
  let ready = false;
  let copiedTimer = 0;
  const places = new Map();

  const root = el('div', 'absolute inset-0 flex flex-col overflow-hidden');
  const room = el('div', 'relative min-h-0 flex-1');
  const surface = el('div', `absolute inset-0 touch-none select-none overflow-hidden bg-surface-subtle outline-none ${focusRing}`);
  surface.tabIndex = 0;
  surface.setAttribute('role', 'group');
  surface.setAttribute('aria-label', 'Click paths canvas');
  surface.style.backgroundImage = 'radial-gradient(circle, color-mix(in srgb, var(--color-border-strong) 35%, transparent) 1px, transparent 1.2px)';
  const world = el('div', 'absolute left-0 top-0 origin-top-left');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'pointer-events-none absolute left-0 top-0 size-px overflow-visible');
  const cardsBox = el('div');
  world.append(svg, cardsBox);
  surface.append(world);

  const boxOf = (key) => {
    const box = layout.boxes.get(key);
    const by = moved.get(key);
    return box && by ? { l: box.l + by.dx, t: box.t + by.dy, r: box.r + by.dx, b: box.b + by.dy } : box;
  };
  const allBoxes = () => [...layout.boxes.keys()].map((key) => ({ ...boxOf(key), focus: key === KEY(chain.length - 1, chain[chain.length - 1]) }));
  const contentBox = () => unionOf([...allBoxes(), ...layout.labels.map((label) => ({ l: label.l, t: label.t, r: label.l + 80, b: label.t + 20 }))]);

  let minimap = null;
  const viewport = createViewport({
    host: surface,
    content: world,
    canPan: (event) => event.button === 0 && !event.shiftKey && !event.target.closest('button'),
    // A click of the empty canvas closes the drawer of a page
    onBackgroundClick: closeInspector,
    onView: () => {
      minimap?.update();
      if (ready) syncControls();
    },
  });
  minimap = createMinimap(viewport);
  room.append(surface, minimap.root);

  // ---- Overlays: the trail, then the controls and help, then the legend
  const trail = el('nav', 'absolute inset-x-3 top-3 flex flex-col items-start gap-1.5');
  trail.setAttribute('aria-label', 'The pages clicked, from the home page');
  const controls = el('div', 'absolute bottom-3 left-3 flex items-center gap-0.5 rounded-md border border-border bg-surface-elevated p-0.5 shadow-popover');
  controls.setAttribute('role', 'toolbar');
  controls.setAttribute('aria-label', 'Canvas view');
  const control = (name, label, run) => {
    const button = el('button', `${CONTROL} ${focusRing}`);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.dataset.tip = label;
    button.append(icon(name, 'size-icon-sm'));
    button.addEventListener('click', run);
    return button;
  };
  const relabel = (button, name, label) => {
    button.setAttribute('aria-label', label);
    button.dataset.tip = label;
    button.replaceChildren(icon(name, 'size-icon-sm'));
  };
  const zoomBy = (factor) => {
    const { w, h } = viewport.size();
    viewport.animate(viewport.viewAt(w / 2, h / 2, viewport.v.k * factor), 160);
  };
  const fit = () => viewport.animate(viewport.fitTarget(contentBox()), 240);
  const centreOnChosen = () => {
    const box = boxOf(KEY(chain.length - 1, chain[chain.length - 1]));
    if (box) viewport.animate(viewport.centreTarget((box.l + box.r) / 2, (box.t + box.b) / 2), 240);
  };
  const zoomOut = control('zoom-out', 'Zoom out', () => zoomBy(0.8));
  const zoomIn = control('zoom-in', 'Zoom in', () => zoomBy(1.25));
  const percent = el('button', `h-7 w-12 rounded-sm type-meta num text-foreground-secondary hover:bg-surface-hover ${focusRing}`);
  percent.type = 'button';
  percent.setAttribute('aria-label', 'Zoom to 100%');
  percent.dataset.tip = 'Zoom to 100%';
  percent.addEventListener('click', () => {
    const { w, h } = viewport.size();
    viewport.animate(viewport.viewAt(w / 2, h / 2, 1), 160);
  });
  const directionButton = control('columns-3', 'Lay the rows out across', () => {
    direction = direction === 'down' ? 'across' : 'down';
    moved = new Map();
    relabel(directionButton, direction === 'down' ? 'columns-3' : 'list', direction === 'down' ? 'Lay the rows out across' : 'Lay the rows out downwards');
    draw();
  });
  const resetButton = control('undo-2', 'Reset card positions', () => {
    moved = new Map();
    draw();
  });
  const copyButton = control('copy', 'Copy the path', () => {
    navigator.clipboard?.writeText(chain.map((id) => pathOf(id)).join(' > ')).then(() => {
      relabel(copyButton, 'check', 'Path copied');
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => relabel(copyButton, 'copy', 'Copy the path'), 1600);
    });
  });
  // The whole ladder as one picture, cards where they stand now, on the ground of the page's theme, at up to four times
  const saveButton = control('download', 'Save as an image', () => {
    const style = getComputedStyle(document.documentElement);
    const read = (name) => style.getPropertyValue(`--${name}`).trim();
    const family = getComputedStyle(document.body).fontFamily;
    const cards = rows.flatMap((row) => row.ids.map((id) => ({ row, id, key: KEY(row.step, id), box: boxOf(KEY(row.step, id)) })));
    const mores = rows.filter((row) => row.more > 0).map((row) => ({ row, box: boxOf(KEY(row.step, MORE)) }));
    const labels = layout.labels.map((label) => ({ l: label.l, t: label.t, r: label.l + 80, b: label.t + 20 }));
    const bounds = unionOf([...cards.map((card) => card.box), ...mores.map((more) => more.box), ...labels]);
    const margin = 48;
    const left = bounds.l - margin;
    const top = bounds.t - margin;
    const width = bounds.r - bounds.l + 2 * margin;
    const height = bounds.b - bounds.t + 2 * margin;
    const scale = exportRatio(width, height, 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = read('surface-subtle');
    ctx.fillRect(0, 0, width, height);
    ctx.translate(-left, -top);
    const down = direction === 'down';
    ctx.lineCap = 'round';
    layout.edges.forEach((edge) => {
      const from = boxOf(edge.from);
      const to = boxOf(edge.to);
      if (!from || !to) return;
      ctx.strokeStyle = edge.chosen ? read('info-text') : read('border-strong');
      ctx.fillStyle = ctx.strokeStyle;
      ctx.globalAlpha = edge.chosen ? 1 : 0.7;
      ctx.lineWidth = edge.chosen ? 2.25 : 1.25;
      ctx.stroke(new Path2D(curve(from, to)));
      const tip = down ? { x: (to.l + to.r) / 2, y: to.t } : { x: to.l, y: (to.t + to.b) / 2 };
      ctx.save();
      ctx.translate(tip.x, tip.y);
      ctx.rotate(down ? Math.PI / 2 : 0);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-8, -4);
      ctx.lineTo(-8, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'middle';
    const fitText = (text, room) => {
      if (ctx.measureText(text).width <= room) return text;
      let end = text.length;
      while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > room) end -= 1;
      return `${text.slice(0, end)}…`;
    };
    const rounded = (box) => {
      ctx.beginPath();
      ctx.roundRect(box.l, box.t, NODE_W, NODE_H, 6);
    };
    layout.labels.forEach((label) => {
      ctx.font = `500 12px ${family}`;
      ctx.fillStyle = read('foreground-secondary');
      ctx.textAlign = down ? 'right' : 'left';
      ctx.fillText(label.step === 0 ? 'Start' : `Click ${label.step}`, down ? label.l + 80 : label.l, label.t + 8);
    });
    cards.forEach(({ row, id, key, box }) => {
      const picked = id === row.picked;
      rounded(box);
      ctx.fillStyle = read(picked ? 'info-subtle' : 'surface');
      ctx.fill();
      ctx.strokeStyle = read(picked ? 'info-border' : 'border');
      ctx.lineWidth = 1;
      ctx.stroke();
      const mid = box.t + NODE_H / 2;
      ctx.beginPath();
      ctx.arc(box.l + 17, mid, 5, 0, Math.PI * 2);
      ctx.fillStyle = getComputedStyle(places.get(key).firstElementChild).backgroundColor;
      ctx.fill();
      ctx.strokeStyle = read('border-strong');
      ctx.stroke();
      const count = String(weight(id));
      ctx.textAlign = 'right';
      ctx.font = `500 12px ${family}`;
      ctx.fillStyle = read('foreground-secondary');
      ctx.fillText(count, box.l + NODE_W - 12, mid);
      const room = NODE_W - 30 - 12 - ctx.measureText(count).width - 8;
      ctx.textAlign = 'left';
      ctx.fillStyle = read(picked ? 'info-text' : 'foreground');
      ctx.fillText(fitText(labelOf(id), room), box.l + 30, mid - 8);
      ctx.font = `400 11px ${family}`;
      ctx.fillStyle = read('foreground-secondary');
      ctx.fillText(fitText(pathOf(id), room), box.l + 30, mid + 9);
    });
    mores.forEach(({ row, box }) => {
      rounded(box);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = read('border');
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.font = `500 12px ${family}`;
      ctx.fillStyle = read('foreground-secondary');
      ctx.fillText(`+${row.more} more`, box.l + NODE_W / 2, box.t + NODE_H / 2);
    });
    savePng(canvas, 'link-map-click-paths.png');
  });
  const mapButton = control('square-dashed', 'Hide the minimap', () => {
    minimapOn = !minimapOn;
    minimap.root.style.display = minimapOn ? '' : 'none';
    mapButton.setAttribute('aria-pressed', String(minimapOn));
    relabel(mapButton, 'square-dashed', minimapOn ? 'Hide the minimap' : 'Show the minimap');
    mapButton.classList.toggle('bg-primary-subtle', minimapOn);
  });
  mapButton.setAttribute('aria-pressed', 'true');
  mapButton.classList.add('bg-primary-subtle');
  const help = el('div', 'absolute bottom-14 left-3 hidden w-[28rem] max-w-full rounded-lg border border-border bg-surface-elevated p-3 shadow-popover');
  help.setAttribute('role', 'region');
  help.setAttribute('aria-label', 'Controls');
  const helpList = el('ul', 'flex flex-col gap-1 type-meta text-foreground-secondary');
  HELP.forEach(([, text]) => helpList.append(el('li', '', text)));
  help.append(el('p', 'mb-2 type-body-strong text-foreground', 'Controls'), helpList);
  const helpButton = control('circle-help', 'Legend and controls', () => {
    const open = help.classList.toggle('hidden') === false;
    helpButton.setAttribute('aria-expanded', String(open));
  });
  helpButton.setAttribute('aria-expanded', 'false');
  controls.append(zoomOut, percent, zoomIn, el('span', 'mx-0.5 h-4 w-px bg-border'), control('scan', 'Fit everything', fit), control('crosshair', 'Centre on the chosen page', centreOnChosen), directionButton, resetButton, copyButton, saveButton, mapButton, helpButton);
  function syncControls() {
    percent.textContent = `${Math.round(viewport.v.k * 100)}%`;
    zoomOut.disabled = viewport.v.k <= MIN_K + 0.001;
    zoomIn.disabled = viewport.v.k >= MAX_K - 0.001;
    resetButton.disabled = moved.size === 0;
  }
  room.append(trail, controls, help);
  ready = true;

  const legend = el('ul', 'flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle px-4 py-2');
  legend.setAttribute('aria-label', 'What the colours stand for');
  groups.forEach((group) => {
    const item = el('li', 'flex items-center gap-1.5 type-meta text-foreground-secondary');
    item.append(swatchOfGroup(group), el('span', '', group.label));
    legend.append(item);
  });
  root.append(room, legend);
  host.append(root);

  const route = () => {
    const now = selected();
    if (!now || now === home) return { chain: [home], unreachable: false };
    // What was clicked here lasts until the page selected becomes another one
    if (clicked.length > 0 && clicked[clicked.length - 1] !== now && landed) {
      clicked = [];
      landed = false;
    }
    if (clicked.length > 0 && clicked[clicked.length - 1] === now) landed = true;
    if (clicked[clicked.length - 1] === now && clicked[0] === home && validChain(out, clicked)) return { chain: [...clicked], unreachable: false };
    const found = shortestChain(out, home, now);
    return { chain: found ?? [home], unreachable: found === null };
  };

  const click = (step, id) => {
    landed = false;
    clicked = [...chain.slice(0, step), id];
    select(id);
  };

  // ---- Edges: a curve from the edge of a card to the edge of the next, with an arrowhead
  const curve = (from, to) => {
    const down = direction === 'down';
    const a = down ? { x: (from.l + from.r) / 2, y: from.b } : { x: from.r, y: (from.t + from.b) / 2 };
    const b = down ? { x: (to.l + to.r) / 2, y: to.t } : { x: to.l, y: (to.t + to.b) / 2 };
    const mid = down ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
    return down ? `M${a.x},${a.y} C${a.x},${mid} ${b.x},${mid} ${b.x},${b.y}` : `M${a.x},${a.y} C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`;
  };
  const neighbours = (key) => {
    const keys = new Set([key]);
    const lines = new Set();
    layout.edges.forEach((edge) => {
      if (edge.from !== key && edge.to !== key) return;
      lines.add(edge.key);
      keys.add(edge.from);
      keys.add(edge.to);
    });
    return { keys, lines };
  };
  const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function paintEdges() {
    svg.replaceChildren();
    const defs = document.createElementNS(SVG, 'defs');
    [['on', 'fill-info-text'], ['off', 'fill-foreground-tertiary']].forEach(([name, tone]) => {
      const marker = document.createElementNS(SVG, 'marker');
      marker.setAttribute('id', `paths-arrow-${name}`);
      marker.setAttribute('markerWidth', '9');
      marker.setAttribute('markerHeight', '9');
      marker.setAttribute('refX', '8');
      marker.setAttribute('refY', '4.5');
      marker.setAttribute('orient', 'auto');
      const tip = document.createElementNS(SVG, 'path');
      tip.setAttribute('d', 'M0,0.5 L8,4.5 L0,8.5 z');
      tip.setAttribute('class', tone);
      marker.append(tip);
      defs.append(marker);
    });
    svg.append(defs);
    const near = lit ? neighbours(lit) : null;
    layout.edges.forEach((edge) => {
      const from = boxOf(edge.from);
      const to = boxOf(edge.to);
      if (!from || !to) return;
      const strong = edge.chosen || (near?.lines.has(edge.key) ?? false);
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', curve(from, to));
      path.setAttribute('fill', 'none');
      path.setAttribute('marker-end', `url(#paths-arrow-${edge.chosen ? 'on' : 'off'})`);
      path.setAttribute('class', edge.chosen ? 'stroke-info-text' : strong ? 'stroke-foreground-secondary' : 'stroke-border-strong');
      path.setAttribute('stroke-width', edge.chosen ? '2.25' : strong ? '1.75' : '1.25');
      path.setAttribute('stroke-opacity', near && !near.lines.has(edge.key) ? '0.2' : edge.chosen ? '1' : '0.7');
      if (edge.chosen && !calm) {
        path.setAttribute('stroke-dasharray', '7 5');
        const flow = document.createElementNS(SVG, 'animate');
        flow.setAttribute('attributeName', 'stroke-dashoffset');
        flow.setAttribute('from', '12');
        flow.setAttribute('to', '0');
        flow.setAttribute('dur', '0.9s');
        flow.setAttribute('repeatCount', 'indefinite');
        path.append(flow);
      }
      svg.append(path);
    });
  }
  function paintLit() {
    const near = lit ? neighbours(lit) : null;
    places.forEach((button, key) => button.classList.toggle('opacity-40', Boolean(near) && !near.keys.has(key)));
    paintEdges();
  }
  const setLit = (key) => {
    if (lit === key) return;
    lit = key;
    paintLit();
  };

  // ---- Keys along the ladder: along a row, and one click on or back
  const walk = (event, step, id) => {
    const down = direction === 'down';
    const [alongBack, alongOn] = down ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const [onBack, onOn] = down ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const row = rows[step];
    const at = row.ids.indexOf(id);
    let target;
    if (event.key === alongBack) target = row.ids[at - 1] === undefined ? undefined : KEY(step, row.ids[at - 1]);
    else if (event.key === alongOn) target = row.ids[at + 1] === undefined ? undefined : KEY(step, row.ids[at + 1]);
    else if (event.key === onBack) {
      const before = rows[step - 1];
      target = before && before.picked !== null ? KEY(before.step, before.picked) : undefined;
    } else if (event.key === onOn) {
      const after = rows[step + 1];
      const first = after ? (after.picked ?? after.ids[0]) : undefined;
      target = first === undefined ? undefined : KEY(after.step, first);
    } else return;
    event.preventDefault();
    places.get(target)?.focus();
  };

  // ---- A card can be moved: a press that travels a few pixels is a drag, and the click that ends it is not a choice
  function grab(event, key, button) {
    if (event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    const from = moved.get(key) ?? { dx: 0, dy: 0 };
    let travelled = false;
    const onMove = (next) => {
      const dx = next.clientX - start.x;
      const dy = next.clientY - start.y;
      if (!travelled && Math.hypot(dx, dy) < DRAG_START) return;
      travelled = true;
      moved.set(key, { dx: from.dx + dx / viewport.v.k, dy: from.dy + dy / viewport.v.k });
      const box = boxOf(key);
      button.style.left = `${box.l}px`;
      button.style.top = `${box.t}px`;
      paintEdges();
      minimap.setBoxes(allBoxes());
      syncControls();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!travelled) return;
      const swallow = (stop) => stop.stopPropagation();
      button.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => button.removeEventListener('click', swallow, { capture: true }), 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const note = (text) => el('p', 'max-w-xs rounded-md border border-border bg-surface-elevated px-2 py-1 type-meta text-foreground-secondary shadow-popover', text);

  function draw(refocus) {
    const result = route();
    chain = result.chain;
    rows = pathRows({ out, chain, weight });
    layout = layoutPaths(rows, direction);
    places.clear();
    cardsBox.replaceChildren();

    layout.labels.forEach((row) => {
      const label = el('p', 'absolute w-20 type-meta text-foreground-secondary', row.step === 0 ? 'Start' : `Click ${row.step}`);
      label.setAttribute('aria-hidden', 'true');
      label.style.left = `${row.l}px`;
      label.style.top = `${row.t}px`;
      label.style.textAlign = direction === 'down' ? 'right' : 'left';
      cardsBox.append(label);
    });
    rows.forEach((row) => {
      const name = row.step === 0 ? 'Start' : `Click ${row.step}`;
      const list = el('ol', 'contents');
      list.setAttribute('aria-label', name);
      row.ids.forEach((id) => {
        const key = KEY(row.step, id);
        const box = boxOf(key);
        const picked = id === row.picked;
        const item = el('li', 'contents');
        const button = el(
          'button',
          `absolute flex cursor-grab items-center gap-2 rounded-md border px-3 text-left transition-opacity active:cursor-grabbing ${focusRing} ${picked ? 'border-info-border bg-info-subtle text-info-text shadow-popover' : 'border-border bg-surface text-foreground hover:bg-surface-hover'}`,
        );
        button.type = 'button';
        button.dataset.node = '';
        Object.assign(button.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${NODE_W}px`, height: `${NODE_H}px` });
        if (picked) button.setAttribute('aria-current', 'step');
        button.setAttribute('aria-label', `${labelOf(id)}, ${pathOf(id)}`);
        const text = el('span', 'flex min-w-0 flex-1 flex-col');
        text.append(el('span', 'truncate type-meta', labelOf(id)), el('span', 'truncate type-meta text-foreground-secondary', pathOf(id)));
        const count = el('span', 'num type-meta text-foreground-secondary', String(weight(id)));
        count.setAttribute('aria-hidden', 'true');
        button.append(swatchOf(id), text, count);
        button.addEventListener('click', () => click(row.step, id));
        button.addEventListener('keydown', (event) => walk(event, row.step, id));
        button.addEventListener('pointerdown', (event) => grab(event, key, button));
        button.addEventListener('pointerenter', () => setLit(key));
        button.addEventListener('pointerleave', () => setLit(null));
        button.addEventListener('focus', () => setLit(key));
        button.addEventListener('blur', () => setLit(null));
        places.set(key, button);
        item.append(button);
        list.append(item);
      });
      if (row.more > 0) {
        const box = boxOf(KEY(row.step, MORE));
        const more = el('li', 'absolute flex items-center justify-center rounded-md border border-dashed border-border type-meta text-foreground-secondary', `+${row.more} more`);
        Object.assign(more.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${NODE_W}px`, height: `${NODE_H}px` });
        list.append(more);
      }
      cardsBox.append(list);
    });
    paintEdges();

    // Trail, counts and notes
    trail.replaceChildren();
    const crumbs = el('ol', 'flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-surface-elevated p-0.5 shadow-popover');
    chain.forEach((id, step) => {
      if (step > 0) {
        const sep = el('li', 'text-foreground-tertiary');
        sep.setAttribute('aria-hidden', 'true');
        sep.append(icon('chevron-right', 'size-icon-sm'));
        crumbs.append(sep);
      }
      const item = el('li');
      const atEnd = step === chain.length - 1;
      const button = el('button', `h-7 max-w-40 truncate rounded-sm px-2 type-meta hover:bg-surface-hover ${atEnd ? 'text-info-text' : 'text-foreground'} ${focusRing}`, labelOf(id));
      button.type = 'button';
      if (atEnd) button.setAttribute('aria-current', 'step');
      button.addEventListener('click', () => click(step, id));
      item.append(button);
      crumbs.append(item);
    });
    const clicks = chain.length - 1;
    const outs = infoOf.get(chain[chain.length - 1]) ?? 0;
    trail.append(crumbs, el('p', 'w-fit rounded-md border border-border bg-surface-elevated px-2 py-1 type-meta text-foreground-secondary shadow-popover', `${clicks} ${clicks === 1 ? 'click' : 'clicks'} from home, ${outs} ${outs === 1 ? 'link' : 'links'} out`));
    const last = rows[rows.length - 1];
    if (result.unreachable) trail.append(note('No chain of page links leads here from the home page, so the ladder stays at the home page.'));
    if (last && last.ids.length === 0) trail.append(note('This page has no links to other pages, so a visitor cannot go further from here.'));
    if (chain.length === 1 && !result.unreachable) trail.append(note('Pick a page to see where its links lead. Each row holds the pages the chosen page links to.'));
    root.style.paddingRight = panelOpen() ? '20rem' : '0';
    minimap.setBoxes(allBoxes());
    syncControls();

    // The first view and a change of direction show everything; a longer or other path brings its last row into sight
    const follow = `${direction}|${chain.join('>')}`;
    if (followed !== follow) {
      const wasDirection = followed?.split('|')[0];
      followed = follow;
      if (wasDirection !== direction) {
        // Everything when that stays readable (70 percent or more), else the chosen page and its row at 85 percent
        const fitted = viewport.fitTarget(contentBox());
        const here = boxOf(KEY(chain.length - 1, chain[chain.length - 1]));
        const next = rows[rows.length - 1].ids.length > 0 ? boxOf(KEY(rows.length - 1, rows[rows.length - 1].ids[0])) : here;
        const focus = { l: here.l, r: here.r, t: here.t, b: Math.max(here.b, next.b) };
        const target = fitted.k >= 0.7 ? fitted : viewport.centreTarget((focus.l + focus.r) / 2, (focus.t + focus.b) / 2, 0.85);
        viewport.set(target.x, target.y, target.k);
      } else {
        const tip = rows.length >= 2 ? rows[rows.length - 2] : null;
        const around = [tip && tip.picked !== null ? KEY(tip.step, tip.picked) : null, ...(rows[rows.length - 1]?.ids.map((id) => KEY(rows[rows.length - 1].step, id)) ?? [])].filter(Boolean).map(boxOf);
        const target = around.length > 0 ? viewport.visibleTarget(unionOf(around), 48) : null;
        if (target) viewport.animate(target, 260);
      }
    }
    if (refocus) places.get(refocus)?.focus();
  }

  surface.addEventListener('keydown', (event) => {
    if (event.target !== surface || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '0' || event.key === 'Home') {
      event.preventDefault();
      fit();
    }
  });
  const onKey = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || blocked() || !selected()) return;
    select(null);
  };
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => draw());

  return {
    changed: () => draw(),
    destroy() {
      clearTimeout(copiedTimer);
      document.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}
