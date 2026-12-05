/* global document, window, history, location, setTimeout, URLSearchParams */
/**
 * Pages > Performance for the static preview (docs/32-page-performance.md). The watchlist, its filters, the
 * health verdicts and the page detail, all on one illustrative Search Console world (perf-data.js).
 *
 * The state lives in the query string, so a link reproduces a view. "Preview state" at the top right switches the
 * screen through the states of section 5.10 (not connected, empty, first sync, reconnect, Google busy).
 */
import { FINAL_THROUGH, HEALTH, attentionKey, compareName, formatDay, formatInt, formatMetric, rangeText } from './perf-calc.js';
import { createDetail, changeSpan, healthBadge } from './perf-detail.js';
import { build as buildFilters } from './perf-filters.js';
import { openAddDialog, WATCH_LIMIT } from './perf-add.js';
import { sparkline } from './perf-chart.js';
import { HOST_NAME, listPages, queryCountOf, removePages } from './perf-data.js';
import { conflictsOfPath } from './canni-data.js';
import { tierBadge, tierCode, tierIdOf } from './il-model.js';
import { QUERY_KEYS, pageModel, readState, rangesOf, sparkOf, writeState } from './perf-model.js';
import { BUTTON, BUTTON_PRIMARY, BUTTON_SM, badge, button, closePopovers, downloadCsv, icon, popoverOpen, resizeHandle, selectField, toast } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { leavePagesHost, showPagesIn } from './il.js';
import { closeInspector, crawlPageOf, openInspector, redrawInspector } from './il-drawer.js';
import * as inventoryTab from './il-pages.js';
import * as overviewTab from './pages-overview.js';

// The app's small primary button (Button primary, size sm): 32 px high, 8 px sides
const PRIMARY_SM = 'h-control-sm px-2 rounded-md bg-primary text-primary-foreground type-body-strong flex items-center gap-2 whitespace-nowrap hover:bg-primary-hover';

/**
 * A row of Monitoring opens the same page drawer as All pages, on its Search tab, and steps through the rows of this
 * list. The old drawer of its own is gone (docs/32 D-PP-2: one detail component); the full-page shell remains.
 */
function openPageDrawer(page) {
  const crawled = crawlPageOf(page.path);
  if (!crawled) {
    toast({ title: 'Page not in the crawl', description: `${page.path} was not found in the crawl in view, so it has no page details yet.`, tone: 'info' });
    return;
  }
  openInspector(crawled.id, 'search', () => visibleRows().rows.map(({ page: entry }) => crawlPageOf(entry.path)?.id).filter(Boolean));
}

const view = document.querySelector('[data-view="pages"]');

const REVIEW_STATES = [
  ['connected', 'Connected'],
  ['notconnected', 'Not connected'],
  ['nopages', 'Connected, no pages'],
  ['syncing', 'First sync running'],
  ['reauth', 'Reconnect needed'],
  ['quota', 'Google busy (live tabs)'],
];
const INDEX_LABEL = { indexed: ['Indexed', 'positive'], not_indexed: ['Not indexed', 'negative'], warning: ['Canonical differs', 'warning'] };

let state = readState(location.search);
let tab = 'performance';
let mounted = false;
let selected = new Set();
let loadingIds = new Set();
let detail = null;
let detailKey = '';
let drawerHost = null;
let lastFocus = null;
let filters = null;
const refs = {};

// -------------------------------------------------------------------------------------------------
// State

const get = () => state;
function set(patch) {
  state = { ...state, ...patch };
  history.replaceState(null, '', `${location.pathname}${writeState(state)}${location.hash}`);
  render();
}

// -------------------------------------------------------------------------------------------------
// Rows

function sortValue(row, key) {
  if (key === 'attention') return attentionKey(row.model.health);
  if (key === 'path') return row.page.path;
  if (key === 'queries') return row.queries.cur ?? 0;
  if (key === 'cannibal') return row.conflicts.likely * 100 + row.conflicts.keywords;
  if (key === 'clicksChange') return row.model.tiles.clicks.change?.pct ?? 0;
  const tile = row.model.tiles[key];
  return tile?.cur ?? 0;
}

/** The crawled page behind a tracked page, with its tier and title; null when the crawl in view lacks it. */
const crawledOf = (page) => crawlPageOf(page.path);
const tierOfTracked = (page) => {
  const crawled = crawledOf(page);
  return crawled ? tierIdOf(crawled) : null;
};
// What was typed in the search box over the table; it is not kept in the address
let searchText = '';
let typingSearch = false;

/** The pages of the list that pass the Tier filter and the search box. */
function matchingPages() {
  const needle = searchText.trim().toLowerCase();
  return listPages()
    .filter((page) => state.tier === '' || (state.tier === 'none' ? tierOfTracked(page) === null : tierOfTracked(page) === state.tier))
    .filter((page) => needle === '' || page.path.toLowerCase().includes(needle) || (crawledOf(page)?.title ?? '').toLowerCase().includes(needle));
}

function visibleRows() {
  const ranges = rangesOf(state);
  const rows = matchingPages()
    .map((page) => ({
      page,
      model: pageModel(page.id, state),
      loading: loadingIds.has(page.id),
      queries: { cur: queryCountOf(page.id, ranges.current), prev: queryCountOf(page.id, ranges.compare) },
      conflicts: conflictsOfPath(page.path),
    }))
    .filter((row) => state.health === '' || row.model.health.verdict === state.health);
  const descending = state.sort.startsWith('-');
  const key = state.sort.replace(/^-/, '');
  rows.sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return descending ? -order : order;
  });
  return { rows, ranges };
}

// -------------------------------------------------------------------------------------------------
// Pieces of the list

function metricCell(row, key) {
  const td = el('td', 'px-3 whitespace-nowrap');
  if (row.loading || state.review === 'syncing') {
    td.append(el('span', 'inline-block h-3 w-16 rounded-sm bg-surface-hover animate-skeleton-pulse'));
    return td;
  }
  const tile = row.model.tiles[key];
  td.append(el('span', 'num type-table text-foreground', tile.cur === null ? 'Not collected yet' : formatMetric(key, tile.cur)));
  // The change is a smaller, lighter figure than the value, so the value is read first
  if (tile.change && tile.cur !== null && tile.change.text !== 'Not collected yet') td.append(' ', changeSpan(tile.change, 'ml-1', true));
  return td;
}

/** How many queries showed the page, with the change from the period before. More queries is good news. */
function queriesCell(row) {
  const td = el('td', 'px-3 whitespace-nowrap');
  if (row.loading || state.review === 'syncing') {
    td.append(el('span', 'inline-block h-3 w-12 rounded-sm bg-surface-hover animate-skeleton-pulse'));
    return td;
  }
  td.append(el('span', 'num type-table text-foreground', row.queries.cur === null ? 'Not collected yet' : formatInt(row.queries.cur)));
  const { cur, prev } = row.queries;
  if (cur !== null && prev !== null && cur !== prev) {
    const change = { text: `${cur > prev ? '+' : '-'}${formatInt(Math.abs(cur - prev))}`, tone: cur > prev ? 'positive' : 'negative', note: `${formatInt(prev)} queries in the period before` };
    td.append(' ', changeSpan(change, 'ml-1', true));
  }
  return td;
}

/** Whether the page competes with another page of the site, from the Cannibalization page's checks. */
function cannibalCell(row) {
  const td = el('td', 'px-3 whitespace-nowrap');
  const { keywords, likely, co, unstable } = row.conflicts;
  if (keywords === 0) {
    td.append(el('span', 'type-table text-foreground-tertiary', 'None'));
    return td;
  }
  const button = el('button', 'rounded-sm focus-visible:focus-ring');
  button.type = 'button';
  button.append(badge(`${formatInt(keywords)} ${keywords === 1 ? 'keyword' : 'keywords'}`, likely > 0 ? 'warning' : 'neutral'));
  const parts = [[likely, 'likely'], [co, 'co-ranking'], [unstable, 'unstable']].filter(([count]) => count > 0).map(([count, name]) => `${count} ${name}`);
  button.dataset.tip = `Competes with another of your pages on ${formatInt(keywords)} ${keywords === 1 ? 'keyword' : 'keywords'}: ${parts.join(', ')}. Opens Cannibalization.`;
  button.setAttribute('aria-label', `${row.page.path} competes with another page on ${keywords} keywords. Opens Cannibalization.`);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    location.hash = '#/cannibalization';
  });
  td.append(button);
  return td;
}

function headerCell(label, key) {
  const th = el('th', `px-1 border-r border-border-subtle ${key === 'path' ? '' : ''}`);
  th.setAttribute('aria-sort', state.sort === key ? 'ascending' : state.sort === `-${key}` ? 'descending' : 'none');
  const active = state.sort === key || state.sort === `-${key}`;
  const node = el('button', `w-full h-8 px-2 rounded-md flex items-center gap-1 type-label hover:bg-surface-hover hover:text-foreground`);
  node.type = 'button';
  node.append(label, icon(!active ? 'arrow-up-down' : state.sort.startsWith('-') ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide', `size-icon-xs ${active ? '' : 'text-foreground-muted'}`));
  node.addEventListener('click', () => {
    const first = key === 'path' ? key : `-${key}`;
    set({ sort: state.sort === first ? (first.startsWith('-') ? key : `-${key}`) : first });
  });
  th.append(node);
  return th;
}

function renderTable(rows, ranges) {
  const wrap = el('div', 'relative isolate min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-surface');
  const table = el('table', 'w-full border-collapse type-table min-w-272');
  const thead = el('thead', 'bg-surface-subtle');
  const head = el('tr', 'h-row-header text-left');
  const all = el('th', 'w-10 pl-4 pr-2 border-r border-border-subtle');
  const allBox = el('input', 'size-4 rounded-sm accent-primary align-middle');
  allBox.type = 'checkbox';
  allBox.setAttribute('aria-label', 'Select all pages');
  allBox.checked = rows.length > 0 && rows.every(({ page }) => selected.has(page.id));
  allBox.addEventListener('change', () => {
    selected = allBox.checked ? new Set(rows.map(({ page }) => page.id)) : new Set();
    render();
  });
  all.append(allBox);
  head.append(all, headerCell('Page', 'path'));
  head.append(el('th', 'hidden 2xl:table-cell px-3 type-label border-r border-border-subtle', 'Tier'));
  head.append(headerCell('Health', 'attention'));
  // Health is the search trend plus the index status (D-PP-8), so the index status is always in view
  head.append(el('th', 'px-3 type-label border-r border-border-subtle', 'Indexing'));
  head.append(headerCell('Clicks', 'clicks'), headerCell('Impressions', 'impressions'), headerCell('CTR', 'ctr'), headerCell('Average position', 'position'), headerCell('Queries', 'queries'), headerCell('Cannibalization', 'cannibal'));
  head.append(el('th', 'hidden 2xl:table-cell px-3 type-label', 'Trend'));
  // The header stays in view while the rows scroll. The table collapses its borders, which do not travel with a pinned
  // cell, so the line under the header is drawn as an inset shadow.
  // The box and the page stay at the left when the table is wider than the panel and scrolls sideways
  head.querySelectorAll('th').forEach((th, index) => th.classList.add('sticky', 'top-0', index === 0 ? 'left-0' : index === 1 ? 'left-10' : 'left-auto', index < 2 ? 'z-(--z-sticky)' : 'z-(--z-table-header)', 'bg-surface-subtle', 'shadow-[inset_0_-1px_0_var(--color-border)]'));
  thead.append(head);
  const tbody = el('tbody');
  if (rows.length === 0) {
    const empty = el('tr');
    const cell = el('td', 'px-4 py-8 text-center type-body text-foreground-secondary', 'No tracked pages match these filters.');
    cell.colSpan = 12;
    empty.append(cell);
    tbody.append(empty);
  }
  rows.forEach((row) => {
    const { page, model } = row;
    const tr = el('tr', `h-row-compact border-t border-border-subtle hover:bg-surface-hover ${state.page === page.id ? 'bg-surface-selected' : 'bg-surface'}`);
    const boxCell = el('td', 'sticky left-0 z-(--z-pinned-cell) w-10 bg-inherit pl-4 pr-2');
    const box = el('input', 'size-4 rounded-sm accent-primary align-middle');
    box.type = 'checkbox';
    box.checked = selected.has(page.id);
    box.setAttribute('aria-label', `Select ${page.path}`);
    box.addEventListener('change', () => {
      if (box.checked) selected.add(page.id); else selected.delete(page.id);
      render();
    });
    boxCell.append(box);
    // The title is cut with an ellipsis instead of widening the whole table
    const pathCell = el('td', 'sticky left-10 z-(--z-pinned-cell) min-w-48 max-w-56 bg-inherit px-3');
    const open = el('button', 'type-body-strong text-link hover:underline text-left break-all');
    open.type = 'button';
    open.dataset.pageId = String(page.id);
    open.textContent = page.path;
    open.addEventListener('click', (event) => {
      event.stopPropagation();
      openPageDrawer(page);
    });
    // The page title says what the page is; the host is the same on every row
    const title = el('span', 'block truncate type-meta', crawledOf(page)?.title ?? '');
    title.dataset.tip = `${HOST_NAME}${page.path}`;
    pathCell.append(open, title);
    const tierCell = el('td', 'hidden 2xl:table-cell px-3');
    tierCell.append(tierBadge(tierOfTracked(page)));
    const health = el('td', 'px-3');
    if (row.loading || state.review === 'syncing') health.append(el('span', 'inline-block h-3 w-16 rounded-sm bg-surface-hover animate-skeleton-pulse'));
    else health.append(healthBadge(model.health.verdict));
    const indexCell = el('td', 'px-3 whitespace-nowrap');
    const [indexText, indexTone] = INDEX_LABEL[model.index.state];
    indexCell.append(badge(indexText, indexTone));
    const trend = el('td', 'hidden 2xl:table-cell px-3');
    if (!row.loading && state.review !== 'syncing') trend.append(sparkline(sparkOf(page.id, state, ranges)));
    tr.append(boxCell, pathCell, tierCell, health, indexCell, metricCell(row, 'clicks'), metricCell(row, 'impressions'), metricCell(row, 'ctr'), metricCell(row, 'position'), queriesCell(row), cannibalCell(row), trend);
    tr.addEventListener('click', (event) => {
      if (event.target.closest('input, button, a')) return;
      openPageDrawer(page);
    });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

function renderSummary(allRows) {
  const counts = {};
  allRows.forEach(({ model }) => { counts[model.health.verdict] = (counts[model.health.verdict] ?? 0) + 1; });
  const line = el('div', 'flex items-center gap-2 flex-wrap');
  line.append(el('span', 'type-body-strong', `${allRows.length} pages`));
  const order = ['lost', 'sharp_drop', 'declining', 'stable', 'growing', 'new', 'low_data', 'no_data'];
  order.filter((key) => counts[key]).forEach((key) => {
    const node = el('button', `h-badge px-2 rounded-sm type-micro flex items-center gap-1 whitespace-nowrap border ${state.health === key ? 'border-primary bg-primary-subtle text-primary-text' : 'border-border-subtle bg-surface text-foreground-secondary hover:bg-surface-hover'}`);
    node.type = 'button';
    node.append(HEALTH[key].label, el('span', 'num type-micro', String(counts[key])));
    node.setAttribute('aria-pressed', String(state.health === key));
    node.addEventListener('click', () => set({ health: state.health === key ? '' : key }));
    line.append(node);
  });
  if (state.health) line.append(button('Show all', { className: `${BUTTON_SM} text-foreground-secondary`, onClick: () => set({ health: '' }) }));
  // Search the tracked pages by path or title
  const search = el('label', 'relative ml-auto flex items-center');
  const field = el('input', 'h-control-sm w-56 max-w-full pl-8 pr-2 rounded-md border border-border bg-surface type-body text-foreground placeholder:text-foreground-tertiary');
  field.type = 'search';
  field.placeholder = 'Search pages';
  field.setAttribute('aria-label', 'Search tracked pages');
  field.value = searchText;
  field.dataset.perfSearch = '';
  field.addEventListener('input', () => {
    searchText = field.value;
    typingSearch = true;
    render();
  });
  search.append(icon('search', 'size-icon-sm absolute left-2.5 text-foreground-tertiary pointer-events-none'), field);
  line.append(search);
  return line;
}

function renderBulk(rows) {
  const bar = el('div', 'rounded-lg border border-border bg-surface-subtle px-3 py-2 flex items-center gap-3 flex-wrap');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Bulk actions');
  bar.append(el('span', 'type-body-strong', `${selected.size} selected`));
  bar.append(button('Export selection', { className: BUTTON_SM, iconName: 'download', onClick: () => exportRows(rows.filter(({ page }) => selected.has(page.id))) }));
  bar.append(button('Stop tracking', { className: `${BUTTON_SM} text-negative-text`, onClick: () => {
    const count = selected.size;
    removePages([...selected]);
    if (state.page && selected.has(state.page)) state = { ...state, page: null };
    selected = new Set();
    toast({ title: `Removed ${count} pages`, description: 'Their history is kept, so adding them again restores it.', tone: 'success' });
    set({});
    // An open drawer shows a removed page as not tracked, not as a live detail whose controls do nothing
    redrawInspector();
  } }));
  bar.append(button('Clear', { className: `${BUTTON_SM} ml-auto`, onClick: () => { selected = new Set(); render(); } }));
  return bar;
}

function exportRows(rows) {
  const ranges = rangesOf(state);
  const out = [['Page', 'Tier', 'Health', 'Index status', 'Clicks', 'Clicks before', 'Impressions', 'Impressions before', 'CTR', 'CTR before', 'Average position', 'Average position before']];
  rows.forEach(({ page, model }) => {
    const t = model.tiles;
    const cell = (key, which) => (t[key]?.[which] === null || t[key]?.[which] === undefined ? '' : key === 'ctr' ? Number(t[key][which].toFixed(4)) : key === 'position' ? Number(t[key][which].toFixed(1)) : Math.round(t[key][which]));
    out.push([page.path, tierOfTracked(page) ? tierCode(tierOfTracked(page)) : 'Untiered', HEALTH[model.health.verdict].label, INDEX_LABEL[model.index.state][0], cell('clicks', 'cur'), cell('clicks', 'prev'), cell('impressions', 'cur'), cell('impressions', 'prev'), cell('ctr', 'cur'), cell('ctr', 'prev'), cell('position', 'cur'), cell('position', 'prev')]);
  });
  downloadCsv(`page-performance-${ranges.current.from}-${ranges.current.to}.csv`, out);
}

// -------------------------------------------------------------------------------------------------
// States (docs/32 section 5.10)

function emptyState({ heading, text, actions }) {
  const box = el('section', 'rounded-lg border border-border bg-surface px-6 py-12 flex flex-col items-center gap-3 text-center');
  box.append(icon('chart-line', 'size-icon-md text-foreground-tertiary'), el('h2', 'type-section-title', heading), el('p', 'type-body text-foreground-secondary max-w-reading', text));
  const row = el('div', 'flex items-center gap-2 flex-wrap justify-center pt-1');
  actions.forEach((node) => row.append(node));
  box.append(row);
  return box;
}

function openAdd() {
  openAddDialog({
    onAdded: (outcomes) => {
      const added = outcomes.filter((item) => item.outcome === 'added');
      if (added.length === 0) return;
      added.forEach((item) => loadingIds.add(item.id));
      toast({ title: `Added ${added.length} ${added.length === 1 ? 'page' : 'pages'}`, description: 'Loading their history, the last 28 days first.', tone: 'success' });
      render();
      setTimeout(() => { added.forEach((item) => loadingIds.delete(item.id)); render(); }, 1800);
    },
  });
}

// -------------------------------------------------------------------------------------------------
// Detail: a drawer next to the list, or the whole page

function stepOrder() {
  return visibleRows().rows.map(({ page }) => page.id);
}
function step(delta) {
  const order = stepOrder();
  const at = order.indexOf(state.page);
  const target = order[at + delta];
  if (target !== undefined) set({ page: target });
}
function closeDetail() {
  const back = lastFocus;
  set({ page: null, shell: 'drawer' });
  back?.focus?.();
}

function mountDetail() {
  const key = `${state.page}|${state.shell}`;
  if (!state.page || !listPages().some((page) => page.id === state.page)) {
    unmountDetail();
    return;
  }
  if (detail && detailKey === key) {
    detail.update();
    return;
  }
  unmountDetail();
  detailKey = key;
  const order = stepOrder();
  const api = {
    get, set, shell: state.shell, pageId: state.page, onClose: closeDetail, onStep: step,
    canStep: (delta) => order[order.indexOf(state.page) + delta] !== undefined,
  };
  detail = createDetail(api);
  if (state.shell === 'drawer') {
    drawerHost = el('div', 'fixed inset-0 z-(--z-drawer) flex justify-end');
    const scrim = el('div', 'absolute inset-0 bg-(--scrim) md:bg-transparent');
    scrim.addEventListener('click', closeDetail);
    const panel = el('aside', 'relative w-(--drawer-w) max-md:w-full h-full bg-background border-l border-border shadow-inspector flex flex-col');
    panel.setAttribute('aria-labelledby', 'perf-detail-title-drawer');
    // Wide by default, because the charts and the What changed tables want room; the width is remembered
    panel.append(detail.root, resizeHandle(panel, { min: 480, fallback: 720, gutter: 56, key: 'preview.pages.drawer-width' }));
    drawerHost.append(scrim, panel);
    document.body.append(drawerHost);
    detail.focusTitle();
  } else {
    refs.pageSlot.replaceChildren(detail.root);
    window.scrollTo(0, 0);
    detail.focusTitle();
  }
}
function unmountDetail() {
  detail?.dispose();
  detail = null;
  detailKey = '';
  drawerHost?.remove();
  drawerHost = null;
  refs.pageSlot?.replaceChildren();
}

// -------------------------------------------------------------------------------------------------
// Frame

function frame() {
  view.replaceChildren();
  // As Keywords, Prompts and Cannibalization: no page title on the page (the breadcrumb names it) and one toolbar row
  // of h-control height. Left to right: the tabs, the context of the tab, then the actions at the end of the row.
  // A fixed-height page like Keywords and Cannibalization (template T2): the toolbar and the filters stay put and the
  // table scrolls inside its panel with its header pinned. Below 480 px of height the page scrolls as a whole.
  view.className = 'flex h-page-body min-h-page-body-min flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5';
  const toolbar = el('div', 'flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap');

  const nav = el('ul', 'flex gap-6 border-b border-border');
  const navWrap = el('nav', 'min-w-0 shrink-0 overflow-x-auto');
  navWrap.setAttribute('aria-label', 'Pages views');
  navWrap.append(nav);
  const navHolder = el('div', 'max-w-full min-w-0 basis-full md:basis-auto');
  navHolder.append(navWrap);
  // Overview is what the crawl says the site is made of (pages-overview.js) and the page Pages opens on. All pages is
  // the crawl inventory (il-pages.js); both are drawn through il.js. Monitoring is the Search Console list of the pages
  // you track.
  // The planned Landing pages tab (doc 20 section 5.5) is gone: it listed the same pages with rank and citation columns,
  // which belong in the columns and views of All pages and in the page inspector (owner, 2026-11-26).
  [['overview', 'Overview', '#/pages'], ['all', 'All pages', '#/pages/all'], ['performance', 'Monitoring', '#/pages/performance']].forEach(([value, text, href]) => {
    const link = el('a', '');
    // The label reserves its bold width, so the tabs do not move when the current one changes
    const label = el('span', 'grid');
    const hidden = el('span', 'invisible col-start-1 row-start-1 type-body-strong', text);
    hidden.setAttribute('aria-hidden', 'true');
    label.append(el('span', 'col-start-1 row-start-1', text), hidden);
    link.append(label);
    link.href = href;
    link.dataset.pagesTab = value;
    const item = el('li', 'flex shrink-0');
    item.append(link);
    nav.append(item);
  });
  refs.tabs = nav;

  // The context of the tab: Monitoring shows the Search Console property here, All pages the crawl (il.js fills it)
  refs.meta = el('p', 'min-w-0 truncate type-meta');
  refs.crawlContext = el('div', 'flex min-w-0 items-center');
  const context = el('div', 'scrollbar-none flex min-w-0 flex-1 basis-full items-center gap-3 overflow-x-auto md:basis-0');
  context.append(refs.crawlContext, refs.meta);

  // Actions: the mock's own Preview state first, then the page's buttons. All pages: il.js fills crawlActions and crawlReview.
  refs.crawlReview = el('div', 'flex items-center');
  refs.crawlActions = el('div', 'flex items-center gap-2');
  // The dashed select is the mock's own control: it has no visible label, so the row keeps its room for the page
  const review = el('label', 'flex items-center');
  refs.review = selectField(REVIEW_STATES, state.review, (value) => set({ review: value }), 'Preview state');
  refs.review.classList.add('border-dashed');
  refs.review.dataset.tip = 'Preview state';
  review.append(refs.review);
  refs.reviewWrap = review;
  // The app's two buttons are small and carry no icon
  refs.export = button('Export CSV', { className: `${BUTTON_SM} hidden lg:flex`, onClick: () => exportRows(visibleRows().rows) });
  refs.add = button('Add pages', { className: PRIMARY_SM, onClick: openAdd });
  const actions = el('div', 'flex items-center gap-2 md:ml-auto');
  actions.append(review, refs.crawlReview, refs.export, refs.add, refs.crawlActions);
  toolbar.append(navHolder, context, actions);

  refs.banner = el('div', 'flex flex-col gap-2 empty:hidden');
  filters = buildFilters({ get, set, scope: 'list' });
  // The body takes what the toolbar leaves; the panel inside it (All pages or Monitoring) scrolls its own table
  refs.body = el('div', 'flex min-h-0 flex-1 flex-col gap-3');
  refs.pageSlot = el('div', 'flex min-h-0 flex-1 flex-col overflow-auto');
  const head = el('div', '@container flex min-w-0 flex-col gap-2');
  head.append(el('h1', 'sr-only outline-none', 'Pages'), toolbar);
  view.append(head, refs.banner, refs.pageSlot, filters.root, refs.body);
}

/** The tabs as the underlined row of Competitors. */
function renderTabs() {
  const links = [...refs.tabs.querySelectorAll('a')];
  links.forEach((link) => {
    const on = link.dataset.pagesTab === tab;
    // One joined group of any length: the first is rounded on the left, the last on the right, the ones between are square
    link.className = `inline-flex h-tab shrink-0 items-center gap-1.5 outline-none select-none focus-visible:focus-ring-inset relative cursor-pointer ${on ? 'type-body-strong text-primary-text after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary' : 'type-body text-foreground-secondary hover:text-foreground'}`;
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function banner(text, tone, extra) {
  const row = el('div', `rounded-lg px-4 py-3 flex items-center gap-3 flex-wrap border ${tone === 'warning' ? 'border-warning-border bg-warning-subtle' : 'border-info-border bg-info-subtle'}`);
  row.append(icon(tone === 'warning' ? 'triangle-alert' : 'info', `size-icon shrink-0 ${tone === 'warning' ? 'text-warning-text' : 'text-info-text'}`), el('span', 'type-body text-foreground flex-1 min-w-0', text));
  if (extra) row.append(extra);
  return row;
}

function render() {
  if (!mounted) return;
  renderTabs();
  refs.banner.replaceChildren();
  refs.body.replaceChildren();
  refs.review.value = state.review;
  // All pages has the crawl's own Preview state; this one switches the Search Console states of Monitoring
  const fromCrawl = tab !== 'performance';
  [refs.reviewWrap, refs.meta].forEach((node) => (node.hidden = fromCrawl));
  [refs.crawlContext, refs.crawlActions, refs.crawlReview].forEach((node) => (node.hidden = !fromCrawl));
  if (fromCrawl) {
    [filters.root, refs.add, refs.export, refs.pageSlot].forEach((node) => (node.hidden = true));
    refs.body.hidden = false;
    unmountDetail();
    // A drawer opened from Monitoring steps through Monitoring's rows: it does not stay open over All pages
    closeInspector();
    showPagesIn(refs.body, { context: refs.crawlContext, actions: refs.crawlActions, review: refs.crawlReview }, tab === 'overview' ? overviewTab : inventoryTab);
    return;
  }
  leavePagesHost();
  const connected = state.review !== 'notconnected';
  const pages = state.review === 'nopages' ? [] : listPages();
  const wholePage = state.shell === 'page' && state.page && tab === 'performance' && connected && pages.length > 0;
  refs.meta.textContent = connected ? `${HOST_NAME}, final data to ${formatDay(FINAL_THROUGH, true)}` : 'Search Console is not connected';
  // The row is short on room, so the line says the least; the tooltip has the full sentence
  refs.meta.dataset.tip = connected ? `Search Console property ${HOST_NAME}. Final data through ${formatDay(FINAL_THROUGH, true)} (Pacific Time).` : 'Search Console is not connected.';
  refs.export.hidden = !connected || pages.length === 0;
  refs.add.hidden = !connected;
  filters.root.hidden = wholePage || !connected || pages.length === 0 || tab !== 'performance';
  refs.pageSlot.hidden = !wholePage;
  refs.body.hidden = wholePage;

  if (!connected) {
    unmountDetail();
    const connect = button('Connect Search Console', { className: BUTTON_PRIMARY, onClick: () => { toast({ title: 'Preview: connected', description: 'In the product this opens Google sign-in for an owner or admin.', tone: 'info' }); set({ review: 'connected' }); } });
    refs.body.append(emptyState({
      heading: 'Connect Search Console to see how your pages perform',
      text: 'Pick the pages that matter and see clicks, impressions, CTR and average position for each one, compared with the previous month, with the location, device and query that explain every change. Owners and admins can connect.',
      actions: [connect],
    }));
    return;
  }

  if (state.review === 'reauth') {
    refs.banner.append(banner('Sync paused since Oct 20. Google asked us to sign in again. The numbers below stay visible.', 'warning', button('Reconnect', { className: BUTTON_SM, onClick: () => set({ review: 'connected' }) })));
  }
  if (state.review === 'syncing') {
    const bar = el('div', 'flex items-center gap-3 flex-1 min-w-48');
    const track = el('span', 'block h-1.5 flex-1 rounded-full bg-border-subtle overflow-hidden');
    const fill = el('span', 'block h-1.5 bg-primary');
    fill.style.width = '12%';
    track.append(fill);
    bar.append(track, el('span', 'type-meta num whitespace-nowrap', '58 of 487 days'));
    refs.banner.append(banner('Loading your history. The last 28 days load first, so you can already look around.', 'info', bar));
  }

  if (pages.length === 0) {
    unmountDetail();
    refs.body.append(emptyState({
      heading: 'Add the pages that matter',
      text: `Paste URLs, pick the pages that get the most clicks, or read a sitemap. You can track up to ${WATCH_LIMIT} pages per project.`,
      actions: [button('Add pages', { className: PRIMARY_SM, onClick: openAdd })],
    }));
    return;
  }

  filters.sync();
  const { rows, ranges } = visibleRows();
  // A selection holds only rows that can be seen: a search or a filter drops the others, so "Stop tracking" and
  // "Export selection" act on what the bar counts
  selected = new Set([...selected].filter((id) => rows.some(({ page }) => page.id === id)));
  const ranged = el('p', 'type-meta');
  // A month is named once: "September 2026", not "September 2026 (September 2026)"
  const spelled = (range) => (range.label === rangeText(range) ? range.label : `${range.label} (${rangeText(range)})`);
  ranged.textContent = ranges.compare ? `${spelled(ranges.current)} against ${ranges.compare.label}. ${compareName(state.compare, ranges.current)}. Changes in clicks and impressions are per day when the ranges differ in length.` : `${ranges.current.label}. No comparison.`;

  const all = matchingPages().map((page) => ({ page, model: pageModel(page.id, state) }));
  refs.body.append(renderSummary(all));
  if (selected.size > 0) refs.body.append(renderBulk(rows));
  refs.body.append(renderTable(rows, ranges), ranged);
  mountDetail();
  if (typingSearch) {
    typingSearch = false;
    const field = refs.body.querySelector('[data-perf-search]');
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }
}

// -------------------------------------------------------------------------------------------------
// Keyboard and routing

document.addEventListener('keydown', (event) => {
  if (!mounted || tab !== 'performance' || !state.page || popoverOpen()) return;
  const typing = event.target.closest?.('input, textarea, select, [contenteditable]');
  if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    closeDetail();
    return;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'j') step(1);
  else if (event.key === 'k') step(-1);
  else if (event.key === 'e') document.querySelector('[aria-label="Export this page as CSV"]')?.click();
  else if (event.key === '[' || event.key === ']') {
    const order = ['prev', 'year', 'none'];
    const at = order.indexOf(state.compare);
    set({ compare: order[(Math.max(0, at) + (event.key === ']' ? 1 : order.length - 1)) % order.length] });
  }
});

function show(section) {
  tab = section === 'performance' || section === 'all' ? section : 'overview';
  if (!mounted) {
    mounted = true;
    frame();
  }
  state = readState(location.search);
  render();
}
// The tier of a page is set in the drawer, which can be open over this list: redraw it when the crawl side changed
window.addEventListener('il-render', () => {
  if (mounted && tab === 'performance' && window.PreviewUI.currentRoute().view === 'pages') render();
});

function hide() {
  leavePagesHost();
  unmountDetail();
  closePopovers();
  // The Pages query stays with Pages: the next page to open must not read its sort, page or filters. Only Pages' own keys
  // go; a key that the page opening next put in the address (the check the drawer sends Issues to) stays.
  const params = new URLSearchParams(location.search);
  QUERY_KEYS.forEach((key) => params.delete(key));
  const rest = params.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
}

window.addEventListener('preview-route', (event) => {
  if (event.detail.view === 'pages') show(event.detail.section);
  else if (mounted) hide();
});
if (location.hash.startsWith('#/pages')) show(location.hash.split('/')[2]);

