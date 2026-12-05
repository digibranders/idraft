/* global window */
/**
 * Pages > Overview: what the crawl in view says the site is made of, in eight cards. It answers the questions the list
 * of pages cannot: how many pages are live and how many can be indexed, which sections hold the pages, how deep they
 * sit, which cannot be reached by links, how much of the sitemap is right, and what changed since the last crawl.
 *
 * It is a way into the list, not a second Issues page: a bar, a ring segment or a number opens All pages on the pages
 * it counts, and the issue totals have one card that opens Issues. Numbers come from pages-overview-data.js. The
 * cards that cannot be known from the crawl alone (indexed by Google) carry a "Sample data" badge.
 *
 * Exports `render(host)`, `exportRows()` and `leave()`, the parts of a tab of Pages (see perf.js and il.js).
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { crawlChanges, overviewData } from './pages-overview-data.js';
import { issuesOf } from './issues-audit.js';
import { activePages, crawlOrder, currentCrawl, depth, linkChanges, pages, state, tierIdOf, tierLabel, tiers, lostToTop } from './il-model.js';
import { chartHost, mountChart } from './aiov-charts.js';
import { el, icon } from './aiov-parts.js';
import { createMdStrip } from './md-strip.js';
import { tierBadge } from './il-model.js';

const charts = window.PreviewCharts;

// What was drawn, so a redraw lets go of it; and which cards show their table instead of their chart
let disposers = [];
const tableCards = new Set();
// The host this tab is drawn in, and the card whose switch was used (to put the focus back on it after a redraw)
let currentHost = null;
let refocus = null;

// One listener for the life of the page: a card's Chart or Table switch asks for a new drawing of the whole tab
window.addEventListener('pages-overview-redraw', () => {
  if (!currentHost?.isConnected) return;
  const host = currentHost;
  const title = refocus;
  host.replaceChildren();
  render(host);
  if (title) host.querySelector(`[aria-label="${title} view"] button`)?.focus();
});

/** The name of the file Export saves from this tab (il.js). */
export const fileName = 'pages-overview.csv';

export function leave() {
  disposers.forEach((dispose) => dispose());
  disposers = [];
  current = null;
  currentHost = null;
}

/** Opens All pages on a view and filters: the cards are ways into the list. */
function openPages({ view = null, filters = [] }) {
  Object.assign(state, { worklist: view, search: '', filters });
  state.selected.clear();
  window.location.hash = '#/pages/all';
}
const statusFilter = (value) => [{ field: 'status', value, label: `Status: ${value}` }];

// -------------------------------------------------------------------------------------------------
// Cards

const CARD_INFO = {
  'Addresses by status': 'Every address the crawl read, by what it answered. Shares are of every address.',
  'From crawled to indexable': 'How many addresses are live pages, how many of those Google may index, and how many of those the sitemap lists.',
  'Pages by section': 'Live pages by the first folder of their address. Shares are of live pages.',
  'Pages by tier': 'Live pages by their tier today. Shares are of live pages.',
  'Click depth': 'How many clicks from the home page each live page is. Shares are of live pages.',
  'Sitemap coverage': 'Indexable pages the sitemap lists and misses, and addresses it lists that are not live or not indexable.',
};
const ICON_BUTTON = 'inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring';

/**
 * A card of the app's overview (ChartFrame): the title, a Table switch (an icon button) and an info button, then the
 * body. `chart` is `{ build(host) }` and draws the chart view; `table` is `{ columns, rows }` for the Table view.
 */
function chartCard({ title, build, table }) {
  const root = el('section', 'flex h-full flex-col gap-3 relative rounded-lg border border-border bg-surface p-4');
  root.setAttribute('aria-label', title);
  const head = el('div', 'flex items-start gap-2');
  const lead = el('div', 'flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2');
  const text = el('div', 'flex min-w-0 shrink grow basis-56 flex-col');
  const line = el('div', 'flex items-center gap-2');
  line.append(el('h2', 'type-section-title', title));
  text.append(line);
  const asTable = tableCards.has(title);
  const group = el('div', 'flex items-center gap-1');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `${title} view`);
  const toggle = el('button', `${ICON_BUTTON} size-control-sm px-0 aria-pressed:border-primary aria-pressed:bg-surface-selected aria-pressed:text-foreground`);
  toggle.type = 'button';
  toggle.dataset.tip = asTable ? 'Chart' : 'Table';
  toggle.setAttribute('aria-label', asTable ? 'Chart' : 'Table');
  toggle.setAttribute('aria-pressed', String(asTable));
  toggle.append(icon(asTable ? 'chart-column' : 'table-2', 'size-icon-sm'));
  toggle.addEventListener('click', () => {
    if (asTable) tableCards.delete(title);
    else tableCards.add(title);
    refocus = title;
    // The tab is drawn again, which keeps every card consistent with the crawl in view
    window.dispatchEvent(new window.Event('pages-overview-redraw'));
  });
  group.append(toggle);
  lead.append(text, group);
  const info = el('button', `${ICON_BUTTON} size-6 px-0`);
  info.type = 'button';
  info.dataset.tip = CARD_INFO[title];
  info.setAttribute('aria-label', `About ${title}`);
  info.append(icon('info', 'size-icon-sm'));
  head.append(lead, info);
  const body = el('div', 'relative min-h-0 flex-1');
  root.append(head, body);
  if (asTable) body.append(tableNode(table));
  else build(body);
  return root;
}

/** A plain card: the title and a list of rows that open something (Issues, Since the last crawl). */
function listCard(title, rows) {
  const root = el('section', 'flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-4');
  root.setAttribute('aria-label', title);
  const list = el('ul', 'flex flex-col');
  rows.forEach(({ label, value, go }) => {
    const item = el('li');
    const row = el('button', 'flex min-h-control-sm w-full items-center justify-between gap-3 rounded-sm px-1 text-left hover:bg-surface-hover focus-visible:focus-ring');
    row.type = 'button';
    row.setAttribute('aria-label', `${label}, ${value}`);
    row.append(el('span', 'min-w-0 type-body', label), el('span', 'shrink-0 num type-body-strong', value));
    row.addEventListener('click', go);
    item.append(row);
    list.append(item);
  });
  root.append(el('h2', 'type-section-title', title), list);
  return root;
}

/** The rows of the app's BarList: label and count, the bar, the share. Each row opens the pages it counts. */
function barRows(label, rows) {
  const widest = Math.max(1, ...rows.map((row) => row.count));
  const box = el('div', '@container flex flex-col gap-2');
  const list = el('ul', 'flex flex-col');
  list.setAttribute('aria-label', label);
  rows.forEach((row) => {
    const item = el('li');
    const link = el(row.go ? 'button' : 'div', `flex w-full flex-col justify-center min-h-row rounded-sm text-left${row.go ? ' hover:bg-surface-hover focus-visible:focus-ring' : ''}`);
    if (row.go) {
      link.type = 'button';
      link.addEventListener('click', () => openPages(row.go));
    }
    link.setAttribute('aria-label', `${row.label}, ${formatInteger(row.count)}${row.go ? '. Opens All pages' : ''}`);
    const inner = el('div', 'flex flex-col gap-1 py-1 @md:flex-row @md:flex-wrap @md:items-center @md:gap-x-3 @md:gap-y-1 @2xl:flex-nowrap');
    inner.setAttribute('aria-hidden', 'true');
    const name = el('div', 'flex min-w-0 items-center gap-2 @md:w-40 @md:shrink-0');
    if (row.badge) name.append(row.badge);
    const count = (extra) => {
      const wrap = el('span', extra);
      wrap.append(el('span', 'num type-meta whitespace-nowrap text-foreground-tertiary', formatInteger(row.count)));
      return wrap;
    };
    name.append(el('span', 'min-w-0 flex-1 truncate text-foreground type-body', row.label), count('shrink-0 @md:hidden'));
    const bar = el('div', 'flex min-w-0 items-center gap-2 @md:flex-1');
    const track = el('div', 'min-w-0 flex-1');
    const fill = el('div', 'bar-column');
    fill.style.cssText = `--bar-color: var(--${row.color ?? 'chart-bar-neutral'}); width: ${(row.count / widest) * 100}%; min-width: 0.875rem;`;
    track.append(fill);
    const value = el('div', 'hidden w-28 shrink-0 @md:block');
    value.append(el('span', 'num type-meta whitespace-nowrap text-foreground-tertiary', formatInteger(row.count)));
    bar.append(track, value);
    const trailing = el('div', 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 empty:hidden @md:w-full @2xl:w-56 @2xl:shrink-0 @2xl:empty:flex');
    if (row.share) {
      const text = el('span', 'max-w-full min-w-0 truncate type-meta text-foreground-tertiary', row.share);
      text.title = row.share;
      trailing.append(text);
    }
    inner.append(name, bar, trailing);
    link.append(inner);
    item.append(link);
    list.append(item);
  });
  box.append(list);
  return box;
}

function tableNode({ columns, rows }) {
  // The app's table view of a card (ChartFrame): a bordered panel, a 40 px header row and 32 px rows, everything left aligned
  const wrap = el('div', 'relative overflow-x-auto rounded-lg border border-border bg-surface');
  const table = el('table', 'w-full');
  table.dataset.appType = '';
  const thead = el('thead', 'bg-surface-subtle');
  const headRow = el('tr', '');
  columns.forEach((label) => headRow.append(el('th', 'h-row-header px-3 type-table-header whitespace-nowrap first:px-4 last:px-4 text-left', label)));
  thead.append(headRow);
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    row.cells.forEach((cell, index) => {
      const td = el(index === 0 ? 'th' : 'td', index === 0 ? 'px-4 type-table font-normal text-foreground text-left' : 'px-3 num type-table text-foreground-secondary last:px-4 whitespace-nowrap text-left');
      if (index === 0 && row.go) {
        const link = el('button', 'text-left text-link hover:underline', cell);
        link.type = 'button';
        link.addEventListener('click', () => openPages(row.go));
        td.append(link);
      } else td.textContent = cell;
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

/** A click on a mark of a chart opens the pages it counts. */
const clickable = (instance, goOf) => instance.on('click', (params) => {
  const go = goOf(params);
  if (go) openPages(go);
});

// -------------------------------------------------------------------------------------------------
// The strip of numbers

const mdStrip = createMdStrip('Page counts of this crawl');

function renderStrip(data) {
  const errors = data.status.filter((group) => group.key === 'client' || group.key === 'server').reduce((sum, group) => sum + group.count, 0);
  const cell = (label, count, hint, go) => ({ label, value: formatInteger(count), hint, onOpen: () => openPages(go) });
  mdStrip.set([
    cell('Addresses crawled', data.addresses, 'Every address the crawl read, parameter variants included', { filters: [] }),
    cell('Live pages', data.live, 'Pages that answered 200 with HTML, of every address', { filters: statusFilter('200') }),
    cell('Indexable', data.indexable, 'Of live pages', { view: 'indexable' }),
    cell('Orphan pages', data.unreachable, 'Of live pages', { view: 'unreachable' }),
    cell('Error pages', errors, 'Addresses that answered with a client or server error, of every address', { view: 'clientErrors' }),
    { label: 'Pages with an issue', value: formatInteger(data.withIssue), onOpen: () => { window.location.hash = '#/issues'; } },
  ]);
  return mdStrip.root;
}

// -------------------------------------------------------------------------------------------------
// The cards

const pct = (n, total) => (total > 0 ? formatPercent(n / total, { decimals: 1 }) : '');

function statusCard(data) {
  const colors = { live: 'chart-2', redirect: 'chart-4', client: 'chart-5', server: 'chart-3', other: 'chart-other' };
  const labels = { live: 'Live pages', redirect: 'Redirects', client: 'Client errors', server: 'Server errors', other: 'Other addresses' };
  // Each group opens exactly the pages it counts; a group with no list of its own opens nothing
  const goOf = (key) => ({ live: { filters: statusFilter('200') }, redirect: { view: 'redirects' }, client: { view: 'clientErrors' }, server: { view: 'serverErrors' } })[key] ?? null;
  const groups = data.status.filter((group) => group.count > 0);
  return chartCard({
    title: 'Addresses by status',
    table: { columns: ['Group', 'Pages', 'Share'], rows: groups.map((group) => ({ cells: [labels[group.key], formatInteger(group.count), pct(group.count, data.addresses)], go: goOf(group.key) })) },
    build: (body) => {
      const box = el('div', 'flex flex-col gap-2');
      const frame = el('div', 'relative');
      frame.style.height = '180px';
      const host = chartHost(180, `Addresses by status: ${groups.map((group) => `${labels[group.key]} ${group.count}`).join(', ')}`);
      frame.append(host, Object.assign(el('span', 'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 num text-foreground type-metric', `${formatInteger(data.live)} live`)));
      const list = el('ul', 'flex flex-col');
      list.setAttribute('aria-label', 'Addresses by status');
      groups.forEach((group) => {
        const item = el('li');
        const row = el(goOf(group.key) ? 'button' : 'div', `flex min-h-row-compact w-full items-center px-1 text-left rounded-sm${goOf(group.key) ? ' hover:bg-surface-hover focus-visible:focus-ring' : ''}`);
        if (goOf(group.key)) {
          row.type = 'button';
          row.addEventListener('click', () => openPages(goOf(group.key)));
        }
        const inner = el('span', 'flex min-w-0 items-center gap-2 w-full');
        inner.append(el('span', `size-2 shrink-0 rounded-2xs bg-${colors[group.key]}`), el('span', 'min-w-0 flex-1 truncate type-body text-foreground', labels[group.key]), el('span', 'num type-meta whitespace-nowrap text-foreground-tertiary', formatInteger(group.count)), el('span', 'num type-meta whitespace-nowrap text-foreground-tertiary', pct(group.count, data.addresses)));
        row.append(inner);
        item.append(row);
        list.append(item);
      });
      box.append(frame, list);
      body.append(box);
      disposers.push(mountChart(host, () => ({
        animation: false,
        // A ring answers per segment, not per axis
        tooltip: { ...charts.tooltipTheme((rows) => rows.map((param) => ({ color: param.color, name: param.name, value: `${formatInteger(param.value)} (${pct(param.value, data.addresses)})` }))), trigger: 'item' },
        series: [{ type: 'pie', radius: ['62%', '88%'], center: ['50%', '50%'], padAngle: 1, label: { show: false }, emphasis: { scale: false }, data: groups.map((group) => ({ name: labels[group.key], value: group.count, key: group.key, itemStyle: { color: charts.token(colors[group.key]) } })) }],
      }), { redrawOnResize: true, onChart: (instance) => clickable(instance, (params) => goOf(params.data?.key)) }));
    },
  });
}

function funnelCard(data) {
  const rows = [
    { label: 'Addresses crawled', count: data.addresses, go: { filters: [] } },
    { label: 'Live pages', count: data.live, go: { filters: statusFilter('200') } },
    { label: 'Indexable', count: data.indexable, go: { view: 'indexable' } },
    { label: 'Indexable and in the sitemap', count: data.funnel[3].count, go: { view: 'inSitemapIndexable' } },
  ].map((row) => ({ ...row, share: pct(row.count, data.addresses) }));
  return chartCard({
    title: 'From crawled to indexable',
    table: { columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) },
    build: (body) => body.append(barRows('From crawled to indexable', rows)),
  });
}

function sectionsCard(data) {
  const top = data.sections.top.map((entry) => ({ label: entry.section, count: entry.live, share: pct(entry.live, data.live), go: { filters: [{ field: 'folder', value: entry.section, label: `Folder: ${entry.section}` }, ...statusFilter('200')] } }));
  const others = data.sections.others;
  const rows = others.count > 0 ? [...top, { label: `Other sections (${others.count})`, count: others.live, share: pct(others.live, data.live), go: null }] : top;
  return chartCard({
    title: 'Pages by section',
    table: { columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) },
    build: (body) => body.append(barRows('Pages by section', rows)),
  });
}

function tiersCard(data) {
  const entries = [...tiers.map((tier) => tier.id), null].map((id) => ({ id, count: data.tiers.find((entry) => entry.id === id)?.count ?? 0 }));
  // The card counts live pages, so the list it opens does too
  const goOf = (id) => ({ filters: [{ field: 'tier', value: id ?? 'none', label: `Tier: ${id ? tierLabel(id) : 'Untiered'}` }, ...statusFilter('200')] });
  const nameOf = (id) => (id ? tierLabel(id).replace(/^T\d\s*/, '') : 'Untiered');
  const rows = entries.map((entry) => ({ label: nameOf(entry.id), count: entry.count, share: pct(entry.count, data.live), go: goOf(entry.id), id: entry.id }));
  return chartCard({
    title: 'Pages by tier',
    table: { columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) },
    build: (body) => body.append(barRows('Pages by tier', rows.map((row) => ({ ...row, badge: tierBadge(row.id) })))),
  });
}

function depthCard(data) {
  const label = (column) => (column.key === '0' ? 'Home page' : column.key === '6' ? '6 clicks and more' : `${column.key} ${column.key === '1' ? 'click' : 'clicks'}`);
  const rows = [
    ...data.depth.columns.map((column) => ({ label: label(column), count: column.count, share: pct(column.count, data.live), color: 'seq-5', go: null })),
    { label: 'Not reachable by links', count: data.depth.unreachable, share: pct(data.depth.unreachable, data.live), color: 'warning-solid', go: { view: 'unreachable' } },
  ];
  return chartCard({
    title: 'Click depth',
    table: { columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) },
    build: (body) => body.append(barRows('Click depth', rows)),
  });
}

function sitemapCard(data) {
  const rows = [
    { label: 'In the sitemap and indexable', count: data.sitemap.both, color: 'chart-2', go: { view: 'inSitemapIndexable' } },
    { label: 'Indexable, missing from the sitemap', count: data.sitemap.missing, color: 'warning-solid', go: { view: 'notInSitemap' } },
    { label: 'In the sitemap, not live', count: data.sitemap.notLive, color: 'negative-solid', go: { view: 'sitemapNotLive' } },
    { label: 'In the sitemap, not indexable', count: data.sitemap.notIndexable, color: 'chart-4', go: null },
  ].map((row) => ({ ...row, share: pct(row.count, row.label === 'In the sitemap, not live' ? data.addresses : data.live) }));
  return chartCard({
    title: 'Sitemap coverage',
    table: { columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) },
    build: (body) => {
      const box = el('div', 'flex flex-col gap-3');
      const note = 'Shares are of live pages, except addresses in the sitemap that are not live, which are of every address.';
      const strip = el('div', 'flex flex-col gap-1');
      const head = el('div', 'flex flex-wrap items-center justify-between gap-x-4');
      head.append(el('span', 'inline-flex items-center gap-2 type-body', 'Sitemap coverage'), el('span', 'num type-meta', note));
      const segments = el('div', 'flex gap-px overflow-hidden h-8 rounded-md');
      segments.setAttribute('role', 'img');
      segments.setAttribute('aria-label', `Sitemap coverage: ${rows.map((row) => `${row.label} ${row.share}, ${row.count}`).join(', ')}`);
      rows.filter((row) => row.count > 0).forEach((row) => {
        const part = el('div', `relative min-w-0 basis-0 overflow-hidden bg-${row.color}`);
        part.style.flexGrow = String(row.count);
        const chip = el('span', 'absolute inset-0 flex items-center justify-center');
        chip.append(el('span', `rounded-2xs px-1 num type-micro whitespace-nowrap bg-${row.color} text-foreground`, row.share));
        part.append(chip);
        segments.append(part);
      });
      strip.append(head, segments);
      box.append(strip, tableNode({ columns: ['Group', 'Pages', 'Share'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.count), row.share], go: row.go })) }));
      body.append(box);
    },
  });
}

function issuesCard(data) {
  const open = (severity) => () => {
    window.location.hash = '#/issues';
    window.history.replaceState(null, '', `${window.location.pathname}?severity=${severity}${window.location.hash}`);
  };
  return listCard('Issues', [
    { label: 'Pages with an error', value: formatInteger(data.issues.error), go: open('error') },
    { label: 'Pages with a warning', value: formatInteger(data.issues.warning), go: open('warning') },
    { label: 'Pages with a notice', value: formatInteger(data.issues.notice), go: open('notice') },
  ]);
}

function changesCard() {
  const delta = crawlChanges(pages, crawlOrder(currentCrawl().id));
  const goChanges = () => {
    window.location.hash = '#/internal-links/changes';
  };
  if (!delta) return listCard('Since the last crawl', [{ label: 'This is the first crawl. Changes appear after the next one.', value: '', go: goChanges }]);
  const lost = lostToTop().length;
  const links = linkChanges();
  return listCard('Since the last crawl', [
    { label: 'Pages added', value: formatInteger(delta.added), go: goChanges },
    { label: 'Pages removed', value: formatInteger(delta.removed), go: goChanges },
    { label: 'Editorial links added and lost', value: `${formatInteger(links.added.length)} added, ${formatInteger(links.lost.length)} lost`, go: goChanges },
    { label: 'Links lost to important tiers', value: formatInteger(lost), go: goChanges },
  ]);
}

// -------------------------------------------------------------------------------------------------
// The page

const site = () => ({ pages: activePages(), depth, tierOf: (page) => tierIdOf(page), issuesOf });

let current = null;

export function render(host) {
  leave();
  const data = overviewData(site());
  current = data;
  const grid = el('div', 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4');
  grid.append(statusCard(data), funnelCard(data), sectionsCard(data), tiersCard(data), depthCard(data), sitemapCard(data), issuesCard(data), changesCard());
  // The strip and the cards scroll inside the page body, as the app's overview does
  const scroller = el('div', 'relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto');
  scroller.append(renderStrip(data), grid);
  host.append(scroller);
  currentHost = host;
}

export function exportRows() {
  if (!current) return [['Card', 'Item', 'Pages']];
  const data = current;
  const rows = [['Card', 'Item', 'Pages']];
  data.status.forEach((group) => rows.push(['Addresses by status', group.label, group.count]));
  data.funnel.forEach((step) => rows.push(['From crawled to indexable', step.label, step.count]));
  data.sections.top.forEach((entry) => rows.push(['Pages by section', entry.section, entry.live]));
  if (data.sections.others.count > 0) rows.push(['Pages by section', `${data.sections.others.count} other sections`, data.sections.others.live]);
  data.tiers.forEach((entry) => rows.push(['Pages by tier', entry.id ? tierLabel(entry.id) : 'Untiered', entry.count]));
  data.depth.columns.forEach((column) => rows.push(['Click depth', column.label, column.count]));
  rows.push(['Click depth', 'Not reachable', data.depth.unreachable]);
  rows.push(['Sitemap coverage', 'Indexable and in the sitemap', data.sitemap.both], ['Sitemap coverage', 'Indexable, missing from the sitemap', data.sitemap.missing], ['Sitemap coverage', 'In the sitemap, not live', data.sitemap.notLive]);
  return rows;
}
