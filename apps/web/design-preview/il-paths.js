/* global document, ResizeObserver, requestAnimationFrame */
/**
 * Internal links, Link map, Click paths style: a ladder of clicks. The first row is the home page. Each row below
 * holds the pages the chosen page of the row above links to, and the last row holds the choices after the path. The
 * chosen path is in colour and the lines run from each chosen page to the pages it links to.
 *
 * - A page clicked here extends the path it was clicked on: the rows under it are cleared and its own links show.
 * - A page chosen in the search box or in a list of the panel gets the fewest clicks that lead to it from the home page.
 * - A page with no links out says so, and a page no chain of links reaches leaves the ladder at the home page.
 * - Escape lets the selected page go. The panel of the selected page is the map's own.
 *
 * The same model is in the app: lib/internal-links/click-paths.ts.
 */
import { el } from './prompts-parts.js';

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

/**
 * Mounts the ladder in `host` (an empty, positioned box). `selected()` is the page selected now; `select(id)` tells
 * the map a page was chosen here. Returns `{ changed, destroy }`: `changed` after the selection moved from outside.
 */
export function mountPaths({ host, ids, edges, home, selected, select, labelOf, pathOf, weight, swatchOf, groups, swatchOfGroup, panelOpen, blocked, focusRing }) {
  const out = linkIndex(ids, edges);
  let clicked = [];
  let landed = false;
  const places = new Map();

  const root = el('div', 'absolute inset-0 flex flex-col overflow-hidden');
  const scroll = el('div', 'min-h-0 flex-1 overflow-y-auto px-4 py-4');
  const inner = el('div', 'relative flex flex-col gap-10');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'pointer-events-none absolute inset-0 size-full overflow-visible');
  const rowsBox = el('div', 'flex flex-col gap-10');
  const notes = el('div', 'mt-4 flex flex-col gap-1');
  inner.append(svg, rowsBox);
  scroll.append(inner, notes);
  const legend = el('ul', 'flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle px-4 py-2');
  legend.setAttribute('aria-label', 'What the colours stand for');
  groups.forEach((group) => {
    const item = el('li', 'flex items-center gap-1.5 type-meta text-foreground-secondary');
    item.append(swatchOfGroup(group), el('span', '', group.label));
    legend.append(item);
  });
  root.append(scroll, legend);
  host.append(root);

  let rows = [];
  let unreachable = false;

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

  const measure = () => {
    const box = inner.getBoundingClientRect();
    svg.replaceChildren();
    rows.forEach((row, at) => {
      const below = rows[at + 1];
      const from = row.picked === null ? null : places.get(`${row.step}:${row.picked}`);
      if (!below || !from) return;
      const start = from.getBoundingClientRect();
      below.ids.forEach((id) => {
        const target = places.get(`${below.step}:${id}`);
        if (!target) return;
        const end = target.getBoundingClientRect();
        const x1 = start.left + start.width / 2 - box.left;
        const y1 = start.bottom - box.top;
        const x2 = end.left + end.width / 2 - box.left;
        const y2 = end.top - box.top;
        const middle = (y1 + y2) / 2;
        const chosen = id === below.picked;
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', `M${x1},${y1} C${x1},${middle} ${x2},${middle} ${x2},${y2}`);
        path.setAttribute('fill', 'none');
        path.setAttribute('class', chosen ? 'stroke-info-text' : 'stroke-border-strong');
        path.setAttribute('stroke-width', chosen ? '2' : '1');
        path.setAttribute('stroke-opacity', chosen ? '1' : '0.6');
        svg.append(path);
      });
    });
  };

  const click = (step, chain, id) => {
    landed = false;
    clicked = [...chain.slice(0, step), id];
    select(id);
  };

  const draw = () => {
    const result = route();
    unreachable = result.unreachable;
    rows = pathRows({ out, chain: result.chain, weight });
    places.clear();
    rowsBox.replaceChildren();
    rows.forEach((row) => {
      const line = el('div', 'flex items-start gap-3');
      const name = row.step === 0 ? 'Start' : `Click ${row.step}`;
      line.append(el('p', 'type-meta w-16 shrink-0 pt-1.5 text-foreground-secondary', name));
      const list = el('ol', 'flex min-w-0 flex-1 flex-wrap justify-center gap-2');
      list.setAttribute('aria-label', name);
      row.ids.forEach((id) => {
        const item = el('li');
        const picked = id === row.picked;
        const button = el(
          'button',
          `inline-flex max-w-44 items-center gap-1.5 rounded-md border px-2 py-1 type-meta ${focusRing} ${picked ? 'border-info-border bg-info-subtle text-info-text' : 'border-border bg-surface text-foreground hover:bg-surface-hover'}`,
        );
        button.type = 'button';
        if (picked) button.setAttribute('aria-current', 'step');
        button.setAttribute('aria-label', `${labelOf(id)}, ${pathOf(id)}`);
        button.append(swatchOf(id), el('span', 'truncate', labelOf(id)));
        button.addEventListener('click', () => click(row.step, result.chain, id));
        places.set(`${row.step}:${id}`, button);
        item.append(button);
        list.append(item);
      });
      if (row.more > 0) list.append(el('li', 'rounded-md border border-dashed border-border px-2 py-1 type-meta text-foreground-secondary', `+${row.more} more`));
      line.append(list);
      rowsBox.append(line);
    });
    notes.replaceChildren();
    const last = rows[rows.length - 1];
    if (unreachable) notes.append(el('p', 'type-meta text-foreground-secondary', 'No chain of page links leads here from the home page, so the ladder stays at the home page.'));
    if (last && last.ids.length === 0) notes.append(el('p', 'type-meta text-foreground-secondary', 'This page has no links to other pages, so a visitor cannot go further from here.'));
    if (result.chain.length === 1 && !unreachable) notes.append(el('p', 'type-meta text-foreground-secondary', 'Pick a page to see where its links lead. Each row holds the pages the chosen page links to.'));
    root.style.paddingRight = panelOpen() ? '20rem' : '0';
    requestAnimationFrame(measure);
  };

  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  watch?.observe(inner);
  const onKey = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || blocked() || !selected()) return;
    select(null);
  };
  document.addEventListener('keydown', onKey);
  draw();

  return {
    changed: draw,
    destroy() {
      watch?.disconnect();
      document.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}
