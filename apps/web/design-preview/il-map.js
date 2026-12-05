/* global document, window, echarts, ResizeObserver, MutationObserver */
/**
 * Internal links, Link map tab: every live page of the crawl in one graph. A dot is a page, an arrow is a link in
 * the body of one page to another. Pages are placed by their links, so pages that link to each other sit together;
 * pages with no such link stand in a block of their own, by tier. Menu and footer links are not drawn (nearly every
 * page has the same ones): a page they point to carries that as a property, shown on the page's card and as a
 * highlight.
 *
 * Finding and reading a page:
 * - Every page carries its name. Names that would overlap give way to the page with more links, and come back as
 *   the reader zooms in.
 * - The search box lights the pages that match and dims the rest; Enter zooms to them.
 * - Pointing at a page shows its name and links without hiding the map. A click keeps the page and the pages it
 *   links with lit, links in and links out in two colours, and opens its card, until another click or Escape.
 *
 * The Pages tab is the accessible version of the same pages. Graph and layout: il-map-layout.js.
 */
import { BUTTON_SM, FIELD, icon, popoverOpen } from './perf-ui.js';
import { APP_BUTTON_SM, APP_ICON_BUTTON, appSegmented } from './il-ui.js';
import { el } from './prompts-parts.js';
import { HOST } from './il-data-source.js';
import { activePages, isActiveLink, links, number, pageById, plural, refresh, setFocus, state, tierIdOf, tierLabel, tierPosition, tiers } from './il-model.js';
import { menuSelect } from './il-pages.js';
import { closeInspector, openInspector } from './il-drawer.js';
import { buildGraph, layoutGraph, normaliseSearch, summarise } from './il-map-layout.js';
import { mountTrial } from './il-map-trial.js';
import { graphOptions, mountGraph } from './il-graph.js';
import { mountPaths } from './il-paths.js';
import { olderProblemAddresses } from './il-graph-extra.js';

const FOCUS_RING = 'focus-visible:focus-ring';
const CONTROL = `flex size-7 items-center justify-center rounded-sm text-foreground-secondary hover:bg-surface-hover aria-pressed:bg-primary-subtle aria-pressed:text-primary-text disabled:text-foreground-disabled disabled:hover:bg-transparent ${FOCUS_RING}`;
// Tiers must be told apart on a dot a few pixels wide, so the map gives each a hue of its own instead of the
// one-hue scale of the tier badges: the brand colour for T1, a neutral for the many content pages, a pale one for
// utility pages. `outline` keeps a pale dot visible on the canvas.
const TIER_STYLE = [
  { token: 'chart-1' },
  { token: 'chart-2' },
  { token: 'chart-other' },
  { token: 'chart-3' },
  { token: 'chart-4' },
  { token: 'chart-5' },
  { token: 'chart-6' },
  { token: 'chart-bar-neutral', outline: 'border-strong' },
];
const UNTIERED_STYLE = { token: 'surface', outline: 'border-strong' };
const SECTION_TOKEN = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6'];
// Links into the selected page and links out of it. Two things tell them apart, so neither has to be read by
// colour alone: links in are green and dotted, links out blue and solid.
const IN_TOKEN = 'chart-positive';
const OUT_TOKEN = 'chart-1';
const IN_LINE = { type: [1, 6], cap: 'round', width: 2.75 };
const LINKS_MENU = [['editorial', 'Editorial'], ['auto', 'Editorial and auto-generated']];
const COLOUR_MENU = [['tier', 'Tier'], ['section', 'Section']];
const LENSES = [
  ['', 'Nothing', () => true],
  ['isolated', 'No link in or out', (node) => node.in + node.out === 0],
  ['noIn', 'No links in', (node) => node.in === 0],
  ['deadEnd', 'Dead ends', (node) => node.in > 0 && node.out === 0],
  ['starved', 'Money pages with few links in', (node) => tierPosition(tierIdOf(pageById(node.id))) === 1 && node.in < STARVED_BELOW],
  ['sitewide', 'In the menu or footer', (node) => node.sitewide > 0],
];
// Chips on the canvas, in this order: the problems that most often need a fix
const INSIGHTS = ['isolated', 'deadEnd', 'starved', 'noIn'];
// A money page (tier 1) that fewer pages link to than this is starved
const STARVED_BELOW = 5;
const ZOOM = { min: 0.4, max: 12 };
// The views of the map, as in the app: the crawl graph in three layouts (il-graph.js), the hubs of a moving canvas
// (il-map-trial.js) and the ladder of clicks (il-paths.js)
const VIEW_MENU = [['force', 'Diagram'], ['3d', '3D diagram'], ['tree', 'Tree'], ['trial', 'Hubs'], ['paths', 'Click paths']];
// What the lines of a layout of the graph follow
const TREE_MENU = [['section', 'By address'], ['crawl', 'By link path']];
const HEADER = 'h:';
// Pixels of canvas per unit of the layout at which a dot has its plain size; a bigger canvas grows the dots
const PLAIN_SCALE = 0.8;

const m = () => state.map;
const token = (name, alpha) => window.PreviewCharts.token(name, alpha);
const escape = (text) => echarts.format.encodeHTML(String(text));
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// What survives a redraw of the page: the chart in view, where the reader looked and what they dragged
let chart = null;
let cleanup = () => {};
let view = { zoom: 1, center: null };
let viewKey = '';
const moved = new Map();
let maximised = false;
let style = 'graph';
// Dashed lines from the hub of a group to its pages, in the new style: they say "belongs to", not "links to"
let spokes = true;

/** The name a page carries on the map: the last part of its address, which is what tells pages apart. */
function nameOf(page) {
  const parts = page.path.split('/').filter(Boolean);
  if (parts.length === 0) return 'Home page';
  const last = parts[parts.length - 1];
  return last.length > 30 ? `${last.slice(0, 29)}...` : last;
}

function sectionOf(page) {
  const parts = page.path.split('/').filter(Boolean);
  if (parts.length === 0) return 'Home page';
  return parts.length === 1 ? 'Top level pages' : `/${parts[0]}`;
}

/** The groups the colour stands for, in legend order: `{ key, label, token, outline, count }`, and the key of a page. */
function colourGroups(nodes) {
  if (m().colour === 'tier') {
    const keyOf = (id) => tierIdOf(pageById(id)) ?? '';
    const list = [...tiers.map((tier) => tier.id), ''].map((key) => ({ key, label: tierLabel(key || null), ...(key ? TIER_STYLE[tierPosition(key) - 1] : UNTIERED_STYLE), count: 0 }));
    nodes.forEach((node) => {
      list.find((group) => group.key === keyOf(node.id)).count += 1;
    });
    return { keyOf, list: list.filter((group) => group.count > 0) };
  }
  const counts = new Map();
  nodes.forEach((node) => {
    const section = sectionOf(pageById(node.id));
    counts.set(section, (counts.get(section) ?? 0) + 1);
  });
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, SECTION_TOKEN.length);
  const named = new Set(top.map(([section]) => section));
  const keyOf = (id) => {
    const section = sectionOf(pageById(id));
    return named.has(section) ? section : 'other';
  };
  const list = top.map(([section, count], i) => ({ key: section, label: section, token: SECTION_TOKEN[i], count }));
  const rest = nodes.length - top.reduce((sum, [, count]) => sum + count, 0);
  if (rest > 0) list.push({ key: 'other', label: 'Other sections', token: 'chart-other', count: rest });
  return { keyOf, list };
}

/** Everything a draw needs, from the crawl in view and the controls. `below` puts the block of unlinked pages under the map. */
function model(below) {
  const graph = buildGraph({ pages: activePages(), links: links.filter((link) => isActiveLink(link)), host: HOST, withAuto: m().links === 'auto' });
  const layout = layoutGraph(graph, (id) => tierPosition(tierIdOf(pageById(id))) || 99, { below });
  return { graph, layout, below, summary: summarise(graph), colour: colourGroups(graph.nodes), byId: new Map(graph.nodes.map((node) => [node.id, node])) };
}

const linkWord = () => (m().links === 'auto' ? 'editorial or auto-generated link' : 'editorial link');

function sentence(data) {
  const { summary } = data;
  const word = linkWord();
  const parts = [`${plural(summary.pages, 'page')} and ${plural(summary.links, word)}.`];
  if (summary.largest > 1) parts.push(`${number(summary.largest)} pages hang together in the largest group.`);
  if (summary.unlinked > 0) parts.push(`${plural(summary.unlinked, 'page')} ${summary.unlinked === 1 ? 'has' : 'have'} no ${word} in or out: ${style === 'trial' ? 'the hollow dots' : `the block ${data.below ? 'below' : 'on the right'}`}.`);
  return parts.join(' ');
}

/** The same count in a few words, for the toolbar of the new style; the sentence is its tooltip. */
function brief(data) {
  const { summary } = data;
  return `${plural(summary.pages, 'page')}, ${plural(summary.links, 'link')}`;
}

/**
 * The pages in the light: the selected page with the pages it links with, or the pages the search and the
 * highlight leave. `lit` is null when nothing narrows the map.
 */
function focusOf(data) {
  const { graph, byId } = data;
  const selected = byId.has(m().selected) ? m().selected : null;
  if (selected) {
    const sources = new Set(graph.edges.filter((edge) => edge.to === selected).map((edge) => edge.from));
    const targets = new Set(graph.edges.filter((edge) => edge.from === selected).map((edge) => edge.to));
    return { selected, sources, targets, lit: new Set([selected, ...sources, ...targets]) };
  }
  const { text: query, address } = normaliseSearch(m().query, HOST);
  const lens = LENSES.find(([key]) => key === m().lens)[2];
  if (!query && !m().lens) return { selected: null, lit: null };
  const matches = (node) => {
    if (!query) return true;
    const page = pageById(node.id);
    // A pasted address is one page; other text is a part of an address or title
    if (address) return page.path.toLowerCase() === query;
    return page.path.toLowerCase().includes(query) || page.title.toLowerCase().includes(query);
  };
  return { selected: null, searching: Boolean(query), lit: new Set(graph.nodes.filter((node) => lens(node) && matches(node)).map((node) => node.id)) };
}

/** The row of problems on the canvas: each is a count of pages, and a switch that lights them on the map and lists them. */
function insightChips(data) {
  const row = el('div', 'flex flex-wrap items-center gap-1.5');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Find pages with a problem');
  INSIGHTS.forEach((key) => {
    const [, label, test] = LENSES.find(([lens]) => lens === key);
    const count = data.graph.nodes.filter(test).length;
    if (count === 0) return;
    const on = m().lens === key;
    const chip = el('button', `${APP_BUTTON_SM} bg-surface-elevated ${on ? 'border-primary bg-surface-selected' : ''} ${FOCUS_RING}`);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(on));
    chip.dataset.restore = `map-insight:${key}`;
    chip.append(el('span', 'num type-body-strong', number(count)), label.toLowerCase());
    chip.addEventListener('click', () => {
      m().lens = on ? '' : key;
      // A lens starts from the whole map: the page selected before is let go, and so is a search that would hide its pages
      m().selected = null;
      if (!on) m().query = '';
      refresh();
    });
    row.append(chip);
  });
  return row;
}

/** The pages the search box offers for its text, best first: the exact address, then addresses that start with it, then the rest. */
function suggestions(data, text) {
  const { text: query, address } = normaliseSearch(text, HOST);
  if (!query) return [];
  const rank = (page) => {
    const path = page.path.toLowerCase();
    if (path === query) return 0;
    if (address) return 9;
    if (path.startsWith(query)) return 1;
    if (path.includes(query)) return 2;
    return page.title.toLowerCase().includes(query) ? 3 : 9;
  };
  return data.graph.nodes
    .map((node) => ({ node, page: pageById(node.id), rank: rank(pageById(node.id)) }))
    .filter((item) => item.rank < 9)
    .sort((a, b) => a.rank - b.rank || b.node.in + b.node.out - (a.node.in + a.node.out) || a.page.path.localeCompare(b.page.path))
    .slice(0, 7)
    .map((item) => ({ id: item.node.id, path: item.page.path, title: item.page.title, exact: item.rank === 0 }));
}

/** The page whose address is exactly the search text, when the search lit it: Enter selects it, whatever else matched. */
function exactMatch(data, focus) {
  const { text: query } = normaliseSearch(m().query, HOST);
  if (!query || !focus.lit) return null;
  return [...focus.lit].find((id) => data.byId.has(id) && pageById(id).path.toLowerCase() === query) ?? null;
}

// With everything in view the minimap would only repeat the map (and cover a corner of it)
const minimapShown = () => m().minimap && view.zoom > 1.05;
const blockNamed = () => view.zoom >= 2;

// -------------------------------------------------------------------------------------------------
// The chart

/** Short on purpose: it sits beside the pointer, and the card of a clicked page has the rest. */
function tooltip(params, data) {
  const box = (inner) => `<div class="max-w-72 rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 shadow-popover whitespace-normal">${inner}</div>`;
  if (params.dataType === 'edge') {
    const edge = data.graph.edges[params.data.edge];
    return box(`<div class="type-meta text-foreground-secondary">${escape(pageById(edge.from).path)}</div><div class="type-table text-foreground [overflow-wrap:anywhere]">links to ${escape(pageById(edge.to).path)}</div>`);
  }
  const node = data.byId.get(params.name);
  if (!node) return '';
  const page = pageById(node.id);
  return box(`<div class="type-table text-foreground [overflow-wrap:anywhere]">${escape(page.path)}</div><div class="type-meta text-foreground-secondary">${escape(tierLabel(tierIdOf(page)))}, ${plural(node.in, 'link')} in, ${number(node.out)} out</div>`);
}

function option(data, width, height) {
  const { graph, layout, colour } = data;
  const focus = focusOf(data);
  const hidden = m().hidden;
  const styleOf = new Map(colour.list.map((group) => [group.key, group]));
  const shown = new Set(graph.nodes.filter((node) => !hidden.has(colour.keyOf(node.id))).map((node) => node.id));
  const surface = token('surface');
  const spot = (id) => moved.get(id) ?? layout.positions.get(id);

  // A line of the block counts the pages of its tier that are on the map now, and goes with them when a legend
  // group is off. The second header is empty: it keeps room for the text when the block is only a few pages wide.
  const inBlock = new Map();
  graph.nodes.forEach((node) => {
    if (node.in + node.out > 0 || !shown.has(node.id)) return;
    const key = tierPosition(tierIdOf(pageById(node.id))) || 99;
    inBlock.set(key, (inBlock.get(key) ?? 0) + 1);
  });
  const lines = layout.groups.filter((group) => inBlock.has(group.key));
  const first = lines[0];
  const headers = first ? [{ key: 'title', x: first.x, y: first.y - 30, text: `No ${linkWord()} in or out`, strong: true }, { key: 'room', x: first.x + 240, y: first.y, text: '' }, ...lines.map((group) => ({ key: group.key, x: group.x, y: group.y, text: `${tierLabel(tiers[group.key - 1]?.id ?? null)}: ${plural(inBlock.get(group.key), 'page')}` }))] : [];

  // The map keeps its shape in any canvas: the largest box of the map's own proportions, centred, with room
  // below for the zoom controls. A box given by its four edges would stretch the map to the canvas.
  const points = [...[...shown].map(spot), ...headers.map((header) => [header.x, header.y])];
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const span = { width: Math.max(1, Math.max(...xs) - Math.min(...xs)), height: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
  const shape = span.width / span.height;
  const room = { width: Math.max(1, width - 72), height: Math.max(1, height - 96) };
  const fitted = room.width / room.height > shape ? { width: room.height * shape, height: room.height } : { width: room.width, height: room.width / shape };
  const box = { left: 36 + (room.width - fitted.width) / 2, top: 28 + (room.height - fitted.height) / 2, ...fitted };
  // On a big canvas the pages lie further apart, so the dots and the names grow with it
  // and on a small one they shrink, so they do not run into each other
  const grow = Math.min(1.7, Math.max(0.55, fitted.width / span.width / PLAIN_SCALE));

  const nodes = graph.nodes.filter((node) => shown.has(node.id)).map((node) => {
    const [x, y] = spot(node.id);
    const page = pageById(node.id);
    const style = styleOf.get(colour.keyOf(node.id));
    const lit = !focus.lit || focus.lit.has(node.id);
    const selected = focus.selected === node.id;
    return {
      name: node.id,
      x,
      y,
      // Bigger with more links, in or out, so the page a group gathers around stands out
      symbolSize: (7 + 2.6 * Math.sqrt(node.in + node.out)) * grow * (selected ? 1.3 : 1),
      z: selected ? 5 : lit && focus.lit ? 4 : 2,
      itemStyle: { color: token(style.token), opacity: lit ? 1 : 0.13, borderColor: selected ? token('foreground') : style.outline ? token(style.outline) : surface, borderWidth: selected ? 2.5 : 1 },
      // In the block the dots stand too close for names: they come with a zoom, a search or a selection
      label: { show: lit && (node.in + node.out > 0 || Boolean(focus.lit) || blockNamed()), formatter: nameOf(page), color: token(selected || focus.lit ? 'foreground' : 'foreground-secondary'), fontWeight: selected ? 600 : 400 },
    };
  });
  headers.forEach((header) => nodes.push({
    name: `${HEADER}${header.key}`,
    x: header.x - 5,
    y: header.y,
    symbolSize: 0.01,
    draggable: false,
    cursor: 'default',
    tooltip: { show: false },
    emphasis: { disabled: true },
    label: { show: true, formatter: header.text, color: token(header.strong ? 'foreground' : 'foreground-secondary'), fontWeight: header.strong ? 600 : 400 },
  }));

  const line = token('foreground-tertiary');
  const edges = graph.edges.flatMap((edge, index) => {
    if (!shown.has(edge.from) || !shown.has(edge.to)) return [];
    let lineStyle = { color: line, opacity: 0.32, width: 1 };
    if (focus.selected) {
      if (edge.to === focus.selected) lineStyle = { color: token(IN_TOKEN), opacity: 1, ...IN_LINE };
      else if (edge.from === focus.selected) lineStyle = { color: token(OUT_TOKEN), opacity: 0.95, width: 1.75 };
      else lineStyle = { color: line, opacity: 0.05, width: 1 };
    } else if (focus.lit && !(focus.lit.has(edge.from) && focus.lit.has(edge.to))) lineStyle = { color: line, opacity: 0.05, width: 1 };
    return [{ source: edge.from, target: edge.to, edge: index, lineStyle }];
  });
  // Pointing at a page lights its links only while nothing else narrows the map, and never hides the rest
  const adjacency = !focus.lit;
  return {
    animation: !reducedMotion(),
    animationDuration: 0,
    animationDurationUpdate: 0,
    stateAnimation: { duration: 140, easing: 'cubicOut' },
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      confine: true,
      showDelay: 120,
      hideDelay: 0,
      transitionDuration: 0,
      backgroundColor: 'transparent',
      borderWidth: 0,
      padding: 0,
      extraCssText: 'box-shadow: none; pointer-events: none;',
      // Above the pointer, so the pages a page links with stay in sight
      position: (point, _params, _dom, _rect, size) => [point[0] + 14, point[1] - size.contentSize[1] - 12],
      formatter: (params) => tooltip(params, data),
    },
    thumbnail: { show: minimapShown(), width: 176, height: 116, right: 12, bottom: 12, itemStyle: { color: token('surface-subtle'), borderColor: token('border'), borderWidth: 1 }, windowStyle: { color: token('primary', 0.14), borderColor: token('primary'), borderWidth: 1, opacity: 1 } },
    series: [{
      type: 'graph',
      layout: 'none',
      roam: true,
      draggable: true,
      zoom: view.zoom,
      ...(view.center ? { center: view.center } : {}),
      scaleLimit: ZOOM,
      // Dots grow slower than the map when zooming in, so a dense group opens up
      nodeScaleRatio: 0.45,
      ...box,
      edgeSymbol: ['none', 'arrow'],
      edgeSymbolSize: 6 * grow,
      // A slight curve keeps a link and its return link apart
      lineStyle: { curveness: 0.14 },
      label: { position: 'right', distance: 4, textBorderColor: token('surface-subtle'), textBorderWidth: 3, fontFamily: window.PreviewCharts.fontFamily(), fontSize: grow > 1.25 ? 12 : grow < 0.8 ? 10 : 11 },
      // Names that would overlap give way to the bigger dot; zooming in makes room for more
      labelLayout: { hideOverlap: true },
      emphasis: { focus: adjacency ? 'adjacency' : 'none', scale: 1.2, label: { show: true, color: token('foreground') }, lineStyle: adjacency ? { width: 1.75, opacity: 0.95, color: token('primary') } : {} },
      blur: { itemStyle: { opacity: 0.4 }, lineStyle: { opacity: 0.1 }, label: { opacity: 0.35 } },
      data: nodes,
      links: edges,
    }],
  };
}

// -------------------------------------------------------------------------------------------------
// Controls

function toolbar(actions) {
  const bar = el('div', 'flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const field = el('div', 'relative block min-w-0 max-w-80 flex-[1_1_12rem]');
  // InputGroup of the app: the border and the focus ring belong to the group, the input inside draws neither
  const group = el('div', 'flex h-control-sm w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 focus-within:focus-ring');
  const search = el('input', 'h-full min-w-0 flex-1 bg-transparent outline-none type-body text-foreground placeholder:text-foreground-tertiary');
  search.type = 'search';
  search.placeholder = 'Find a page';
  search.setAttribute('aria-label', 'Find a page on the map');
  search.setAttribute('role', 'combobox');
  search.setAttribute('aria-autocomplete', 'list');
  search.setAttribute('aria-expanded', 'false');
  search.setAttribute('aria-controls', 'map-search-list');
  search.autocomplete = 'off';
  search.value = m().query;
  search.dataset.restore = 'map-search';
  const glass = icon('search', 'size-icon shrink-0 text-foreground-tertiary');
  // The pages the text may mean, to pick from: a pasted address finds its page exactly
  const list = el('ul', 'absolute inset-x-0 top-full z-20 mt-1 hidden max-h-72 flex-col overflow-auto rounded-md border border-border bg-surface-elevated py-1 shadow-popover');
  list.id = 'map-search-list';
  // Wider than the box, so a long address fits on one line
  list.style.width = 'min(32rem, 90vw)';
  list.style.right = 'auto';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Pages that match');
  let items = [];
  let active = -1;
  const close = () => {
    list.classList.add('hidden');
    list.classList.remove('flex');
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const choose = (item) => {
    search.value = item.path;
    m().query = item.path;
    close();
    actions.pick(item.id);
  };
  const mark = () => {
    [...list.children].forEach((node, index) => {
      node.setAttribute('aria-selected', String(index === active));
      node.classList.toggle('bg-surface-hover', index === active);
    });
    if (active >= 0) search.setAttribute('aria-activedescendant', `map-search-${active}`);
    else search.removeAttribute('aria-activedescendant');
  };
  const open = () => {
    items = suggestions(actions.data, search.value);
    list.replaceChildren();
    if (items.length === 0) {
      close();
      return;
    }
    items.forEach((item, index) => {
      const row = el('li', 'flex cursor-pointer flex-col px-2.5 py-1.5 hover:bg-surface-hover');
      row.id = `map-search-${index}`;
      row.setAttribute('role', 'option');
      row.append(el('span', 'type-table text-foreground [overflow-wrap:anywhere]', item.path), el('span', 'type-meta text-foreground-secondary truncate', item.title || 'No title'));
      // mousedown, not click: the box loses focus before a click lands and would close the list first
      row.addEventListener('mousedown', (event) => {
        event.preventDefault();
        choose(item);
      });
      list.append(row);
    });
    list.classList.remove('hidden');
    list.classList.add('flex');
    search.setAttribute('aria-expanded', 'true');
    // The exact address is ready: Enter takes it
    active = items[0].exact ? 0 : -1;
    mark();
  };
  group.append(glass, search);
  field.append(group, list);
  const found = el('span', 'type-meta text-foreground-secondary whitespace-nowrap');
  found.setAttribute('role', 'status');
  actions.found = (text, tip = '') => {
    found.textContent = text;
    // Out of a search the toolbar stays on one row: the count and what a dot means wait in the search box's tooltip
    search.title = tip;
  };
  search.addEventListener('input', () => {
    m().query = search.value;
    // A search starts from the whole map: the page clicked before is let go
    m().selected = null;
    actions.changed();
    open();
  });
  search.addEventListener('keydown', (event) => {
    const shown = !list.classList.contains('hidden');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!shown) open();
      else {
        event.preventDefault();
        active = (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        mark();
      }
    } else if (event.key === 'Enter') {
      if (shown && active >= 0) {
        event.preventDefault();
        choose(items[active]);
      } else {
        close();
        actions.zoomToLit();
      }
    } else if (event.key === 'Escape' && shown) {
      close();
    }
  });
  search.addEventListener('blur', () => window.setTimeout(close, 120));
  search.addEventListener('focus', () => {
    if (search.value.trim()) open();
  });
  const set = (key) => (value) => {
    m()[key] = value;
    if (key === 'colour') m().hidden.clear();
    refresh();
  };
  const controls = el('div', 'ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2');
  const full = el('button', `${APP_BUTTON_SM} ${FOCUS_RING}`);
  full.type = 'button';
  full.dataset.restore = 'map-full';
  full.append(icon(maximised ? 'minimize' : 'maximize', 'size-icon-sm text-foreground-tertiary'), el('span', '', maximised ? 'Leave full screen' : 'Full screen'));
  full.addEventListener('click', toggleFull);
  // One menu for the view, as in the app: the three layouts of the graph, then the Hubs and the Click paths
  const setView = (value) => {
    if (value === 'trial' || value === 'paths') style = value;
    else {
      style = 'graph';
      graphOptions.format = value;
    }
    refresh();
  };
  // In a layout of the graph, what its lines follow: the way the crawl found a page, or the address
  const treePick = appSegmented(el, icon, TREE_MENU, graphOptions.view, 'What the lines follow', (value) => {
    graphOptions.view = value;
    refresh();
  });
  const settings = el('button', `${APP_BUTTON_SM} ${FOCUS_RING}`);
  settings.type = 'button';
  settings.append(icon('settings-2', 'size-icon-sm text-foreground-tertiary'), el('span', '', 'Settings'));
  settings.addEventListener('click', () => actions.graphSettings?.());
  controls.append(
    menuSelect('View', VIEW_MENU, style === 'graph' ? graphOptions.format : style, setView, 'View of the map', true),
    ...(style === 'graph' ? [treePick] : []),
    // The graph has its own settings, which the Settings button opens; the Hubs keep two menus for what they draw
    ...(style === 'graph' || style === 'paths' ? [] : [menuSelect('Links', LINKS_MENU, m().links, set('links'), 'Links drawn', true), menuSelect('Colour', COLOUR_MENU, m().colour, set('colour'), 'Colour pages by', true)]),
    // The ladder follows one chosen path: a highlight of problem pages has nothing to light in it
    ...(style === 'paths' ? [] : [menuSelect('Highlight', LENSES.map(([key, label]) => [key, label]), m().lens, set('lens'), 'Highlight pages', true)]),
    ...(style === 'graph' ? [settings] : []),
    full,
  );
  bar.append(field, found, controls);
  return bar;
}

/** The map takes the whole window, and the whole screen where the browser allows its own full screen. */
function toggleFull() {
  maximised = !maximised;
  if (maximised) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
  refresh();
}

function swatch(group, on = true) {
  const dot = el('span', 'size-2.5 shrink-0 rounded-full border');
  // The token itself, not its colour now: the swatch follows a switch of theme without a redraw of the page
  dot.style.borderColor = `var(--${group.outline ?? group.token})`;
  dot.style.background = on ? `var(--${group.token})` : 'transparent';
  return dot;
}

/** The colours and what they stand for. A group is a switch: off takes its pages off the map. */
function legendChips(data, compact = false) {
  const chips = el('div', 'flex flex-wrap items-center gap-1.5');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', m().colour === 'tier' ? 'Tiers shown' : 'Sections shown');
  data.colour.list.forEach((group) => {
    const on = !m().hidden.has(group.key);
    const chip = el('button', `inline-flex ${compact ? 'h-6 px-1.5' : 'h-7 px-2'} items-center gap-1.5 rounded-md border border-border type-meta whitespace-nowrap hover:bg-surface-hover ${FOCUS_RING} ${on ? 'bg-surface text-foreground' : 'bg-surface-subtle text-foreground-tertiary'}`);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(on));
    chip.dataset.restore = `map-group:${group.key}`;
    chip.append(swatch(group, on), el('span', '', group.label), el('span', 'num text-foreground-tertiary', number(group.count)));
    chip.addEventListener('click', () => {
      if (on) m().hidden.add(group.key);
      else m().hidden.delete(group.key);
      refresh();
    });
    chips.append(chip);
  });
  return chips;
}

function legend(data) {
  const row = el('div', 'flex flex-wrap items-center gap-1.5 border-b border-border-subtle px-3 py-2');
  row.append(legendChips(data), el('span', 'ml-auto type-meta text-foreground-tertiary', 'Bigger dot: more links'));
  return row;
}

/**
 * The help sits in the canvas, above the bar its button is in (as on the Journey canvas). A popover would open
 * downwards from a button at the foot of the page and fall off the screen.
 */
function helpPanel() {
  const panel = el('div', 'absolute bottom-14 left-3 max-h-[calc(100%-5rem)] w-[26rem] max-w-[calc(100%-1.5rem)] overflow-auto rounded-lg border border-border bg-surface-elevated p-3 shadow-popover');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Reading the map');
  const list = el('dl', 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 type-meta');
  [
    ['Dot', 'A live page. Redirects and duplicate addresses count as the page they point to. A bigger dot has more links.'],
    ['Arrow', 'A link in the body of one page to another, pointing at the page it opens.'],
    ['Not drawn', 'Menu and footer links. Nearly every page has the same ones, so they are a property of the page: its card says so, and Highlight shows them.'],
    ['Find a page', 'Type part of an address or title. Matching pages stay lit; Enter zooms to them.'],
    ['Click a page', 'Keeps the page and the pages it links with lit, and opens its card. Click the background or press Escape to let go.'],
    ['Scroll', 'Zooms in and out; more names appear as you zoom in. Drag the background to move the map.'],
    ['Drag a dot', 'Moves that page.'],
  ].forEach(([term, text]) => list.append(el('dt', 'text-foreground whitespace-nowrap', term), el('dd', 'text-foreground-secondary', text)));
  panel.append(el('p', 'mb-2 type-body-strong text-foreground', 'Reading the map'), list);
  return panel;
}

/** The card of the selected page: what it is, its links by direction, and the ways on from here. */
function fillCard(card, data, actions, compact = false) {
  const node = data.byId.get(m().selected);
  // Not the hidden attribute: the card's own display class would win over it
  card.style.display = node ? '' : 'none';
  if (!node) return;
  const page = pageById(node.id);
  const group = data.colour.list.find((candidate) => candidate.key === data.colour.keyOf(node.id));
  const head = el('div', 'flex items-start gap-2');
  const words = el('div', 'min-w-0 flex-1');
  words.append(el('p', 'type-body-strong text-foreground [overflow-wrap:anywhere]', page.path), el('p', 'type-meta text-foreground-secondary', page.title || 'No title'));
  const close = el('button', `${CONTROL} -mr-1 -mt-1 shrink-0`);
  close.type = 'button';
  close.setAttribute('aria-label', 'Close the card');
  close.append(icon('x', 'size-icon-sm'));
  close.addEventListener('click', actions.letGo);
  head.append(words, close);
  const tier = el('p', 'flex items-center gap-1.5 type-meta text-foreground');
  tier.append(swatch(group), tierLabel(tierIdOf(page)));
  // The mark is the line as drawn on the map: dotted for links in, solid for links out
  const direction = (tokenName, count, word) => {
    const row = el('p', 'flex items-center gap-1.5 type-meta text-foreground');
    const mark = el('span', `w-5 shrink-0 border-t-[3px] ${tokenName === IN_TOKEN ? 'border-dotted' : 'border-solid'}`);
    mark.style.borderColor = `var(--${tokenName})`;
    row.append(mark, el('span', 'num', number(count)), el('span', 'text-foreground-secondary', word));
    return row;
  };
  const facts = el('div', 'flex flex-col gap-1');
  // In the panel the two lists below carry these counts, with the same marks
  facts.append(tier);
  if (!compact) facts.append(direction(IN_TOKEN, node.in, node.in === 1 ? 'page links to it' : 'pages link to it'), direction(OUT_TOKEN, node.out, node.out === 1 ? 'page it links to' : 'pages it links to'));
  if (node.sitewide > 0) facts.append(el('p', 'type-meta text-foreground-secondary', `In the menu or footer of ${number(node.sitewide)} pages (not drawn).`));
  const details = el('button', `${BUTTON_SM} ${FOCUS_RING}`, 'Page details');
  details.type = 'button';
  details.addEventListener('click', () => openInspector(node.id));
  const journey = el('button', `${BUTTON_SM} ${FOCUS_RING}`);
  journey.type = 'button';
  journey.append(icon('workflow', 'size-icon-sm text-foreground-tertiary'), el('span', '', 'Open in Journey'));
  journey.addEventListener('click', () => setFocus(node.id));
  const foot = el('div', 'flex flex-wrap gap-2');
  foot.append(details, journey);
  card.replaceChildren(head, facts, foot);
}

/** The card of the selected page, in the corner of the map. */
function cardOn(stage) {
  const card = el('aside', 'absolute left-3 top-3 flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-2.5 rounded-lg border border-border bg-surface-elevated p-3 shadow-popover');
  card.setAttribute('aria-label', 'Selected page');
  stage.append(card);
  return card;
}

/**
 * The new style's panel: docked on the right, so it never covers the map. It holds what the card holds, and the pages
 * linked from and linked to in full, which the map shows only the first dozen of.
 */
function panelOn(stage) {
  // On a short screen the two lists cannot both keep their rows: the panel scrolls, so the second is not cut off
  const panel = el('aside', 'absolute inset-y-0 right-0 z-10 flex min-h-0 w-80 max-w-full flex-col gap-3 overflow-y-auto border-l border-border bg-surface-elevated p-3');
  panel.style.overflowX = 'hidden';
  panel.setAttribute('aria-label', 'Selected page');
  stage.append(panel);
  return panel;
}

/**
 * A list of pages, most linked first. A page in it is a button: choosing it puts that page in the middle of the map.
 * The lists share the height the panel has left and scroll inside it; a long one has a box to filter it.
 */
function pageList(title, ids, data, actions, side) {
  const section = el('section', 'flex min-h-0 flex-col gap-1');
  section.dataset.list = side;
  section.style.flex = '0 1 auto';
  const heading = el('h3', 'flex items-center gap-2 type-label text-foreground-secondary');
  // The mark is the line as drawn on the map: dotted green for links in, solid blue for links out
  const mark = el('span', `w-5 shrink-0 border-t-[3px] ${side === 'left' ? 'border-dotted' : 'border-solid'}`);
  mark.style.borderColor = `var(--${side === 'left' ? IN_TOKEN : OUT_TOKEN})`;
  const headingText = el('span', '', `${title} (${number(ids.length)})`);
  heading.append(mark, headingText);
  section.append(heading);
  if (ids.length === 0) {
    section.append(el('p', 'type-meta text-foreground-tertiary', 'None'));
    return section;
  }
  const rows = [...ids]
    .sort((a, b) => data.byId.get(b).in + data.byId.get(b).out - (data.byId.get(a).in + data.byId.get(a).out) || a.localeCompare(b))
    .map((id) => {
      const page = pageById(id);
      const group = data.colour.list.find((candidate) => candidate.key === data.colour.keyOf(id));
      const row = el('button', `flex h-7 w-full shrink-0 items-center gap-2 px-2 text-left type-meta text-foreground hover:bg-surface-hover ${FOCUS_RING}`);
      row.type = 'button';
      row.title = page.path;
      row.append(swatch(group), el('span', 'min-w-0 flex-1 truncate', page.path));
      row.addEventListener('click', () => actions.pick(id));
      const item = el('li', 'shrink-0');
      item.append(row);
      return { item, path: page.path.toLowerCase() };
    });
  const list = el('ul', 'flex min-h-0 flex-col overflow-y-auto rounded-md border border-border-subtle');
  list.style.flex = '1 1 auto';
  // A list never shrinks below its first rows (three at most), however crowded the panel is
  list.style.minHeight = `${Math.min(rows.length, 3) * 28 + 2}px`;
  list.setAttribute('aria-label', title);
  list.append(...rows.map((row) => row.item));
  if (ids.length > 12) {
    const filter = el('input', `${FIELD} h-7 w-full`);
    filter.type = 'search';
    filter.placeholder = `Filter ${number(ids.length)} pages`;
    filter.setAttribute('aria-label', `Filter ${title.toLowerCase()}`);
    filter.addEventListener('input', () => {
      const text = filter.value.trim().toLowerCase();
      let shown = 0;
      rows.forEach((row) => {
        const hit = !text || row.path.includes(text);
        row.item.hidden = !hit;
        if (hit) shown += 1;
      });
      headingText.textContent = text ? `${title} (${number(shown)} of ${number(ids.length)})` : `${title} (${number(ids.length)})`;
    });
    section.append(filter);
  }
  section.append(list);
  // A section never shrinks below its heading, its filter and the first rows of its list (written out: a flex item
  // would otherwise take the whole length of its list as its smallest size)
  section.style.minHeight = `${22 + (ids.length > 12 ? 32 : 0) + Math.min(rows.length, 3) * 28 + 2}px`;
  return section;
}

/** Fills the panel: the page, its tier and links, the ways on from here, and who links to it and whom it links to. */
function fillPanel(panel, data, actions) {
  const node = data.byId.get(m().selected);
  const lens = LENSES.find(([key]) => key === m().lens);
  // With a problem chosen and no page selected, the panel lists the pages with that problem
  if (!node && lens && lens[0]) {
    panel.style.display = '';
    const focus = focusOf(data);
    const head = el('div', 'flex items-start gap-2');
    const words = el('div', 'min-w-0 flex-1');
    words.append(el('p', 'type-body-strong text-foreground', lens[1]), el('p', 'type-meta text-foreground-secondary', `${plural(focus.lit.size, 'page')} on this map. Choose one to see its links.`));
    const close = el('button', `${CONTROL} -mr-1 -mt-1 shrink-0`);
    close.type = 'button';
    close.setAttribute('aria-label', 'Show every page again');
    close.append(icon('x', 'size-icon-sm'));
    close.addEventListener('click', () => {
      m().lens = '';
      refresh();
    });
    head.append(words, close);
    panel.replaceChildren(head, pageList('Pages', [...focus.lit], data, actions, 'lens'));
    return;
  }
  panel.style.display = node ? '' : 'none';
  if (!node) return;
  fillCard(panel, data, actions, true);
  // The card's own frame is the panel's: its first child is the head, the rest follows
  const focus = focusOf(data);
  if (node.in + node.out === 0) {
    panel.append(el('p', 'rounded-md bg-surface-subtle p-2 type-meta text-foreground-secondary', 'No page links to this one, and it links to no page.'));
    return;
  }
  panel.append(pageList('Linked from', [...focus.sources], data, actions, 'left'), pageList('Links to', [...focus.targets], data, actions, 'right'));
}

/** The browser left its full screen (Escape, or its own control): the panel follows. */
function leftFull() {
  if (!document.fullscreenElement && maximised) {
    maximised = false;
    refresh();
  }
}

/** Escape leaves a full screen that is only the window's, where the browser's own is not in use. */
function leaveWindowFull() {
  if (maximised && !document.fullscreenElement) {
    maximised = false;
    refresh();
  }
}

/** The trial style: the same pages, links, search, highlight and card, drawn by il-map-trial.js. */
function renderTrial({ stage, canvas, data, actions }) {
  const card = panelOn(stage);
  const shown = data.graph.nodes.filter((node) => !m().hidden.has(data.colour.keyOf(node.id)));
  const ids = new Set(shown.map((node) => node.id));
  const styleOf = new Map(data.colour.list.map((group) => [group.key, group]));
  const trial = mountTrial({
    stage,
    host: canvas,
    // Grouped another way is another picture
    viewKey: `${viewKey}|${m().colour}`,
    nodes: shown,
    edges: data.graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)),
    styleOf: (id) => styleOf.get(data.colour.keyOf(id)),
    // Grouped as coloured: a tier, or a folder of the site (the biggest few, and the rest together)
    clusterOf: (id) => {
      const key = data.colour.keyOf(id);
      return { key, label: styleOf.get(key).label };
    },
    nameOf: (id) => nameOf(pageById(id)),
    focus: () => focusOf(data),
    select: (id) => {
      // A click of the empty canvas lets go of the page and closes the drawer of a page
      if (id === null) closeInspector();
      m().selected = id;
      actions.changed();
    },
    // The legend and the count stand on the canvas, so nothing but the toolbar takes room above the map
    legend: legendChips(data, true),
    insights: insightChips(data),
    lensOn: () => Boolean(m().lens),
    spokes,
    keepSpokes: (on) => {
      spokes = on;
    },
    controlClass: APP_ICON_BUTTON,
    reducedMotion,
    blocked: () => Boolean(state.open) || popoverOpen(),
    escapeRest: leaveWindowFull,
    more: (side) => actions.openList(side),
    panelOpen: () => Boolean(m().selected && data.byId.has(m().selected)) || Boolean(m().lens),
  });
  actions.changed = () => {
    const focus = focusOf(data);
    actions.found(focus.searching ? `${number(focus.lit.size)} of ${plural(data.graph.nodes.length, 'page')}` : '', focus.searching ? '' : `${brief(data)}. ${sentence(data)} Bigger dot: more links. Hollow dot: no link in or out.`);
    fillPanel(card, data, actions);
    trial.changed();
  };
  actions.letGo = () => {
    m().selected = null;
    actions.changed();
  };
  // The "+n more" chip on the map: show that list in the panel, with its filter ready
  actions.openList = (side) => {
    const section = card.querySelector(`[data-list="${side}"]`);
    if (!section) return;
    section.scrollIntoView({ block: 'nearest' });
    section.querySelector('input')?.focus();
  };
  // A page chosen in the panel's lists goes to the middle of the map
  actions.pick = (id) => {
    m().selected = id;
    actions.changed();
  };
  actions.zoomToLit = () => {
    const focus = focusOf(data);
    if (!focus.lit || focus.lit.size === 0) return;
    const exact = exactMatch(data, focus);
    if (exact) m().selected = exact;
    else if (focus.lit.size === 1) [m().selected] = focus.lit;
    actions.changed();
    trial.frameLit();
  };
  document.addEventListener('fullscreenchange', leftFull);
  cleanup = () => {
    document.removeEventListener('fullscreenchange', leftFull);
    trial.destroy();
    cleanup = () => {};
  };
  actions.changed();
}

/**
 * The graph style: the whole crawl as a tree, by crawl path or by address, in three layouts (il-graph.js). The
 * search, the highlight and the list of a selected page are the map's own.
 */
function renderGraph({ stage, canvas, data, actions }) {
  const card = panelOn(stage);
  const live = activePages();
  const extra = olderProblemAddresses(live);
  const styleOf = new Map(data.colour.list.map((group) => [group.key, group]));
  const graph = mountGraph({
    stage,
    host: canvas,
    dataKey: viewKey,
    pages: [...live, ...extra.pages],
    links: [...links.filter((link) => isActiveLink(link)), ...extra.links],
    // A crawl that never saw the home page still has a tree: it starts at its first live page
    home: (live.find((page) => page.path === '/') ?? live.find((page) => page.status === 200) ?? live[0]).id,
    hostName: HOST,
    groups: data.colour.list,
    groupOf: (id) => (data.byId.has(id) ? styleOf.get(data.colour.keyOf(id)) : null),
    groupBy: m().colour,
    setGroupBy: (key) => {
      m().colour = key;
      m().hidden.clear();
      refresh();
    },
    nameOf,
    focus: () => focusOf(data),
    select: (id) => {
      // A click of the empty canvas lets go of the page and closes the drawer of a page
      if (id === null) closeInspector();
      m().selected = id;
      actions.changed();
    },
    canSelect: (id) => data.byId.has(id),
    controlClass: APP_ICON_BUTTON,
    reducedMotion,
    blocked: () => Boolean(state.open) || popoverOpen(),
    escapeRest: leaveWindowFull,
    panelOpen: () => Boolean(m().selected && data.byId.has(m().selected)) || Boolean(m().lens),
    more: (side) => actions.openList(side),
    details: openInspector,
    journey: setFocus,
  });
  // The "+n less linked" chip beside a selected page: show that list in the docked lists, with its filter ready
  actions.openList = (side) => {
    const section = card.querySelector(`[data-list="${side}"]`);
    if (!section) return;
    section.scrollIntoView({ block: 'nearest' });
    section.querySelector('input')?.focus();
  };
  // The Settings button of the toolbar opens the settings of the graph
  actions.graphSettings = graph.toggleSettings;
  actions.changed = () => {
    const focus = focusOf(data);
    actions.found(focus.searching ? `${number(focus.lit.size)} of ${plural(data.graph.nodes.length, 'page')}` : '', focus.searching ? '' : `${brief(data)}. Right-click a page for its branch and its links.`);
    fillPanel(card, data, actions);
    graph.changed();
  };
  actions.letGo = () => {
    m().selected = null;
    actions.changed();
  };
  actions.pick = (id) => {
    m().selected = id;
    actions.changed();
  };
  actions.zoomToLit = () => {
    const focus = focusOf(data);
    if (!focus.lit || focus.lit.size === 0) return;
    const exact = exactMatch(data, focus);
    if (exact) m().selected = exact;
    else if (focus.lit.size === 1) [m().selected] = focus.lit;
    actions.changed();
    graph.frameLit();
  };
  document.addEventListener('fullscreenchange', leftFull);
  cleanup = () => {
    document.removeEventListener('fullscreenchange', leftFull);
    graph.destroy();
    cleanup = () => {};
  };
  actions.changed();
}

/**
 * The Click paths style: a ladder of clicks from the home page (il-paths.js). The search and the list of a
 * selected page are the map's own; the panel of the selected page docks on the right as in the other styles.
 */
function renderPaths({ stage, canvas, data, actions }) {
  const card = panelOn(stage);
  const live = activePages();
  const styleOf = new Map(data.colour.list.map((group) => [group.key, group]));
  const start = (live.find((page) => page.path === '/') ?? live.find((page) => page.status === 200) ?? live[0]).id;
  const home = data.byId.has(start) ? start : data.graph.nodes[0].id;
  // The ladder is a list of buttons, not a picture
  canvas.removeAttribute('role');
  canvas.removeAttribute('aria-label');
  const ladder = mountPaths({
    host: canvas,
    ids: data.graph.nodes.map((node) => node.id),
    edges: data.graph.edges,
    home,
    selected: () => m().selected,
    select: (id) => {
      // A click of the empty canvas lets go of the page and closes the drawer of a page
      if (id === null) closeInspector();
      m().selected = id;
      actions.changed();
    },
    labelOf: (id) => nameOf(pageById(id)),
    pathOf: (id) => pageById(id).path,
    weight: (id) => data.byId.get(id)?.in ?? 0,
    swatchOf: (id) => swatch(styleOf.get(data.colour.keyOf(id))),
    groups: data.colour.list,
    swatchOfGroup: (group) => swatch(group),
    panelOpen: () => Boolean(m().selected && data.byId.has(m().selected)),
    blocked: () => Boolean(state.open) || popoverOpen(),
    focusRing: FOCUS_RING,
  });
  actions.openList = (side) => {
    const section = card.querySelector(`[data-list="${side}"]`);
    if (!section) return;
    section.scrollIntoView({ block: 'nearest' });
    section.querySelector('input')?.focus();
  };
  actions.changed = () => {
    const focus = focusOf(data);
    actions.found(focus.searching ? `${number(focus.lit.size)} of ${plural(data.graph.nodes.length, 'page')}` : '', focus.searching ? '' : `${brief(data)}. Pick a page to see where its links lead.`);
    fillPanel(card, data, actions);
    ladder.changed();
  };
  actions.letGo = () => {
    m().selected = null;
    actions.changed();
  };
  actions.pick = (id) => {
    m().selected = id;
    actions.changed();
  };
  // Enter in the search box: one exact match is chosen, as in the other styles
  actions.zoomToLit = () => {
    const focus = focusOf(data);
    if (!focus.lit || focus.lit.size === 0) return;
    const exact = exactMatch(data, focus);
    if (exact) m().selected = exact;
    else if (focus.lit.size === 1) [m().selected] = focus.lit;
    actions.changed();
  };
  cleanup = () => {
    ladder.destroy();
    cleanup = () => {};
  };
  actions.changed();
}

// -------------------------------------------------------------------------------------------------

export function render(host) {
  cleanup();
  // Another crawl or another set of links is another picture: the view and the dragged pages start over
  const key = `${state.crawl}|${m().links}`;
  if (key !== viewKey) {
    view = { zoom: 1, center: null };
    moved.clear();
    viewKey = key;
  }
  const actions = {};
  // The panel fills the page and the map takes what its toolbar and legend leave (20 rem at the least), so the page
  // does not scroll under it; full screen fills the window
  const panel = el('section', `flex min-h-0 flex-col overflow-hidden border-border bg-surface ${maximised ? 'fixed inset-0 z-(--z-inspector)' : 'rounded-lg border'}`);
  panel.setAttribute('aria-label', 'Link map');
  const stage = el('div', `relative isolate bg-surface-subtle ${maximised ? 'min-h-0 flex-1' : ''}`);
  // The app's own rule (map-tab.tsx): 15 rem of the window goes to the page header and the panel toolbar
  if (!maximised) stage.style.height = 'max(32rem, calc(100dvh - 15rem))';
  const canvas = el('div', 'absolute inset-0');
  canvas.setAttribute('role', 'img');
  stage.append(canvas);
  const bar = toolbar(actions);
  panel.append(bar, stage);
  host.append(panel);

  // A canvas taller than wide gets the block of unlinked pages under the map, not beside it
  const isBelow = () => canvas.clientWidth < canvas.clientHeight;
  const data = model(isBelow());
  actions.data = data;
  if (data.graph.nodes.length === 0) {
    maximised = false;
    panel.replaceWith(el('p', 'rounded-lg border border-border bg-surface px-4 py-10 text-center type-body text-foreground-secondary', 'This crawl found no live page, so there is nothing to map yet.'));
    return;
  }
  canvas.setAttribute('aria-label', `Map of internal links. ${sentence(data)} All pages, under Pages, lists every page with its links.`);
  if (style === 'trial') {
    renderTrial({ stage, canvas, data, actions });
    return;
  }
  if (style === 'graph') {
    renderGraph({ stage, canvas, data, actions });
    return;
  }
  if (style === 'paths') {
    renderPaths({ stage, canvas, data, actions });
    return;
  }
  bar.after(legend(data), el('p', 'border-b border-border-subtle px-3 py-2 type-meta text-foreground-secondary', sentence(data)));

  chart = echarts.init(canvas);
  // The series is replaced whole (so a view without a centre is the fitted one); the tooltip is kept, because a
  // repaint under the pointer must not take a tooltip that is about to show
  const paint = () => chart.setOption(option(data, chart.getWidth(), chart.getHeight()), { replaceMerge: ['series'] });

  const card = cardOn(stage);

  /** After the search, the highlight or the selection changed: the map, the card and the count follow. */
  const changed = () => {
    const focus = focusOf(data);
    actions.found(focus.searching ? `${number(focus.lit.size)} of ${plural(data.graph.nodes.length, 'page')}` : '');
    fillCard(card, data, actions);
    paint();
  };
  actions.changed = changed;
  actions.letGo = () => {
    m().selected = null;
    changed();
  };
  // A page chosen in the search box's list
  actions.pick = (id) => {
    m().selected = id;
    changed();
  };
  // Brings the lit pages into view: one page is selected, several are framed together
  actions.zoomToLit = () => {
    const focus = focusOf(data);
    if (!focus.lit || focus.lit.size === 0) return;
    const spots = [...focus.lit].map((id) => moved.get(id) ?? data.layout.positions.get(id));
    const all = [...data.layout.positions.values()];
    const span = (list, axis) => Math.max(...list.map((point) => point[axis])) - Math.min(...list.map((point) => point[axis]));
    const middle = (axis) => (Math.max(...spots.map((point) => point[axis])) + Math.min(...spots.map((point) => point[axis]))) / 2;
    const zoom = Math.min(span(all, 0) / (span(spots, 0) + 160), span(all, 1) / (span(spots, 1) + 160), 4);
    view = { zoom: Math.max(1, zoom), center: [middle(0), middle(1)] };
    const exact = exactMatch(data, focus);
    if (exact) m().selected = exact;
    else if (focus.lit.size === 1) [m().selected] = focus.lit;
    changed();
    sync();
  };

  const control = (name, label, run) => {
    const button = el('button', CONTROL);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.dataset.tip = label;
    button.append(icon(name, 'size-icon-sm'));
    button.addEventListener('click', run);
    return button;
  };
  const percent = el('button', `h-7 w-12 rounded-sm type-meta num text-foreground-secondary hover:bg-surface-hover ${FOCUS_RING}`);
  percent.type = 'button';
  percent.setAttribute('aria-label', 'Fit everything');
  percent.dataset.tip = 'Fit everything';
  const zoomTo = (zoom) => {
    view = { ...view, zoom: Math.min(ZOOM.max, Math.max(ZOOM.min, zoom)) };
    paint();
    sync();
  };
  const fit = () => {
    view = { zoom: 1, center: null };
    paint();
    sync();
  };
  const zoomOut = control('zoom-out', 'Zoom out', () => zoomTo(view.zoom / 1.4));
  const zoomIn = control('zoom-in', 'Zoom in', () => zoomTo(view.zoom * 1.4));
  percent.addEventListener('click', fit);
  const mapButton = control('square-dashed', 'Minimap', () => {
    m().minimap = !m().minimap;
    paint();
    sync();
  });
  const helpBox = helpPanel();
  const showHelp = (open) => {
    helpBox.style.display = open ? '' : 'none';
    helpButton.setAttribute('aria-expanded', String(open));
    helpButton.setAttribute('aria-pressed', String(open));
  };
  const helpButton = control('circle-help', 'Reading the map', () => showHelp(helpBox.style.display === 'none'));
  showHelp(false);
  function sync() {
    percent.textContent = `${Math.round(view.zoom * 100)}%`;
    zoomOut.disabled = view.zoom <= ZOOM.min + 0.001;
    zoomIn.disabled = view.zoom >= ZOOM.max - 0.001;
    mapButton.setAttribute('aria-pressed', String(m().minimap));
  }
  const controls = el('div', 'absolute bottom-3 left-3 flex items-center gap-0.5 rounded-md border border-border bg-surface-elevated p-0.5 shadow-popover');
  controls.append(zoomOut, percent, zoomIn, el('span', 'mx-0.5 h-4 w-px bg-border'), control('scan', 'Fit everything', fit), mapButton, helpButton);
  stage.append(helpBox, controls);

  chart.on('graphroam', () => {
    const series = chart.getOption().series[0];
    const before = [minimapShown(), blockNamed()];
    view = { zoom: series.zoom, center: series.center ?? null };
    // The minimap and the names in the block come and go with the zoom
    if (minimapShown() !== before[0] || blockNamed() !== before[1]) paint();
    sync();
  });
  // A drag ends in a click too: only a press and release on the same spot selects
  let pressed = null;
  let held = null;
  const still = (event) => pressed && Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) <= 4;
  chart.getZr().on('mousedown', (event) => {
    pressed = [event.offsetX, event.offsetY];
  });
  chart.on('mousedown', (params) => {
    held = params.dataType === 'node' && !params.name.startsWith(HEADER) ? params.name : null;
  });
  // On the canvas, not the dot: a fast drag is released beside the dot it moves
  chart.getZr().on('mouseup', () => {
    if (!held) return;
    const points = chart.getModel().getSeriesByIndex(0).getData();
    const [x, y] = points.getItemLayout(points.indexOfName(held));
    const [startX, startY] = moved.get(held) ?? data.layout.positions.get(held);
    if (Math.hypot(x - startX, y - startY) > 0.01) moved.set(held, [x, y]);
    held = null;
  });
  chart.on('click', (params) => {
    if (params.dataType !== 'node' || params.name.startsWith(HEADER) || !still(params.event)) return;
    m().selected = m().selected === params.name ? null : params.name;
    changed();
  });
  // A click on the background lets the selected page go
  chart.getZr().on('click', (event) => {
    if (!event.target && m().selected && still(event)) actions.letGo();
  });

  const resizer = new ResizeObserver(() => {
    // The block of unlinked pages changes sides when the canvas turns from wide to tall
    if (isBelow() !== data.below) {
      moved.clear();
      refresh();
      return;
    }
    chart.resize();
    paint();
  });
  resizer.observe(canvas);
  // The colours are read from the theme: a theme switch repaints
  const theme = new MutationObserver(changed);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('fullscreenchange', leftFull);
  // Escape lets the selected page go first, then leaves full screen where the browser's own is not in use;
  // an open inspector or menu takes it before either
  const onEscape = (event) => {
    if (event.key !== 'Escape' || state.open || popoverOpen()) return;
    if (helpBox.style.display !== 'none') showHelp(false);
    else if (m().selected) actions.letGo();
    else leaveWindowFull();
  };
  document.addEventListener('keydown', onEscape);
  cleanup = () => {
    resizer.disconnect();
    theme.disconnect();
    document.removeEventListener('fullscreenchange', leftFull);
    document.removeEventListener('keydown', onEscape);
    chart.dispose();
    chart = null;
    cleanup = () => {};
  };
  changed();
  sync();
}

/** The page shell calls this when another tab or page takes over: the chart goes, and so does full screen. */
export function leave() {
  cleanup();
  if (!maximised) return;
  maximised = false;
  if (document.fullscreenElement) document.exitFullscreen();
}

export function exportRows() {
  const { graph } = model(false);
  return [
    ['Page', 'Title', 'Tier', 'Links in', 'Links out', 'On the map', 'Menu or footer links from (pages)'],
    ...graph.nodes.map((node) => {
      const page = pageById(node.id);
      return [page.path, page.title, tierLabel(tierIdOf(page)), node.in, node.out, node.in + node.out > 0 ? 'Linked' : 'No link in or out', node.sitewide];
    }),
  ];
}
