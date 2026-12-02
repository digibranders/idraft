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
import { audit, issuesOf } from './issues-audit.js';
import { goToCheck } from './il-drawer.js';
import { activePages, crawlOrder, currentCrawl, depth, pages, state, tierCode, tierIdOf, tierLabel, tiers, lostToTop } from './il-model.js';
import { listPages } from './perf-data.js';
import { chartHost, mountChart } from './aiov-charts.js';
import { el } from './aiov-parts.js';

const charts = window.PreviewCharts;
const CARD = 'flex min-w-0 flex-col rounded-lg border border-border bg-surface';
const BADGE = 'h-badge inline-flex shrink-0 items-center px-1.5 rounded-sm border border-dashed border-border-strong type-label text-foreground-secondary whitespace-nowrap';
const share = (n, total) => (total > 0 ? formatPercent(n / total, { decimals: n > 0 && n / total < 0.01 ? 1 : 0 }) : '0%');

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
  if (title) host.querySelector(`[aria-label="${title}: chart or table"] [aria-pressed="true"]`)?.focus();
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

/**
 * A card with a title, a note, a Chart or Table switch and its body. `chart` is `{ height, label, build, onChart }` and
 * `table` is `{ columns, rows }` (rows are arrays of text; a row can carry `go` to open its pages).
 */
function chartCard({ title, note, legend, sample, chart, table, wide = false }) {
  const root = el('section', `${CARD} ${wide ? 'xl:col-span-2' : ''}`);
  root.setAttribute('aria-label', title);
  const head = el('div', 'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2');
  head.append(el('h2', 'type-section-title', title));
  if (note) head.append(el('span', 'min-w-0 type-meta', note));
  // A legend for a chart whose marks carry no label of their own (the stacked bars of sections)
  if (legend) {
    const keys = el('span', 'flex items-center gap-3 type-meta');
    legend.forEach((entry) => {
      const swatch = el('span', 'size-2.5 rounded-xs');
      swatch.style.background = `var(--${entry.color})`;
      const item = el('span', 'inline-flex items-center gap-1.5');
      item.append(swatch, entry.label);
      keys.append(item);
    });
    head.append(keys);
  }
  if (sample) {
    const badge = el('span', BADGE, 'Sample data');
    badge.dataset.tip = sample;
    head.append(badge);
  }
  const asTable = tableCards.has(title);
  const switcher = el('div', 'ml-auto inline-flex rounded-md border border-border bg-surface p-0.5');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', `${title}: chart or table`);
  [['chart', 'Chart'], ['table', 'Table']].forEach(([id, label]) => {
    const pressed = (id === 'table') === asTable;
    const button = el('button', `h-6 px-2 rounded-sm whitespace-nowrap focus-visible:focus-ring ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover'}`, label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', () => {
      if (id === 'table') tableCards.add(title);
      else tableCards.delete(title);
      refocus = title;
      // The tab is drawn again, which keeps every card consistent with the crawl in view
      window.dispatchEvent(new window.Event('pages-overview-redraw'));
    });
    switcher.append(button);
  });
  head.append(switcher);
  const body = el('div', 'px-4 pb-4');
  if (asTable) body.append(tableNode(table));
  else {
    const host = chartHost(chart.height, chart.label);
    body.append(host);
    root.append(head, body);
    disposers.push(mountChart(host, chart.build, { redrawOnResize: true, onChart: (instance) => chart.onChart?.(instance) }));
    return root;
  }
  root.append(head, body);
  return root;
}

function tableNode({ columns, rows }) {
  const wrap = el('div', 'overflow-x-auto rounded-md border border-border');
  const table = el('table', 'w-full type-table');
  const thead = el('thead', 'bg-surface-subtle');
  const headRow = el('tr', 'h-row-compact');
  columns.forEach((label, index) => headRow.append(el('th', `px-3 font-normal text-left type-label text-foreground-secondary ${index > 0 ? 'text-right' : ''}`, label)));
  thead.append(headRow);
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    row.cells.forEach((cell, index) => {
      const td = el('td', `px-3 ${index > 0 ? 'text-right num' : ''}`);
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

function strip(data) {
  const row = el('div', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
  const wrap = el('div', '@container');
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'The site in numbers');
  const tracked = listPages().filter((entry) => activePages().some((page) => page.path === entry.path)).length;
  const items = [
    ['Addresses crawled', formatInteger(data.addresses), 'Every address the crawl found: pages, redirects and errors.', { filters: [] }],
    ['Live pages', formatInteger(data.live), `${share(data.live, data.addresses)} of the addresses return 200.`, { filters: statusFilter('200') }],
    ['Indexable', formatInteger(data.indexable), `${share(data.indexable, data.live)} of the live pages can be indexed by Google.`, { view: 'indexable' }],
    ['Reachable by links', formatInteger(data.reachable), `Live pages a visitor can reach from the home page by following links: ${share(data.reachable, data.live)} of them. The others are found only through the sitemap, or not at all.`, { view: 'reachable' }],
    ['Pages with an issue', formatInteger(data.withIssue), `${share(data.withIssue, data.addresses)} of the addresses have at least one issue, error pages included. A page with several counts once.`, { view: 'withIssues' }],
    ['Tracked', formatInteger(tracked), 'Pages followed month by month under Monitoring.', { view: 'tracked' }],
  ];
  items.forEach(([label, value, hint, go]) => {
    const item = el('button', 'flex h-control min-w-0 items-center gap-2 bg-surface px-3 text-left hover:bg-surface-hover focus-visible:focus-ring-inset');
    item.type = 'button';
    item.dataset.tip = hint;
    item.setAttribute('aria-label', `${label}: ${value}. ${hint} Opens the list.`);
    item.append(el('span', 'min-w-0 flex-1 truncate type-meta text-foreground-secondary', label), el('span', 'num type-body-strong text-foreground', value));
    item.addEventListener('click', () => openPages(go));
    row.append(item);
  });
  wrap.append(row);
  return wrap;
}

// -------------------------------------------------------------------------------------------------
// The cards

function statusCard(data) {
  const colors = { live: 'chart-1', redirect: 'warning-solid', client: 'negative-solid', server: 'chart-4', other: 'chart-other' };
  // Each group opens exactly the pages it counts; a group with no list of its own opens nothing
  const goOf = (key) => ({ live: { filters: statusFilter('200') }, redirect: { view: 'redirects' }, client: { view: 'clientErrors' }, server: { view: 'serverErrors' } })[key] ?? null;
  const root = el('section', CARD);
  root.setAttribute('aria-label', 'Status of every address');
  const head = el('div', 'flex min-h-12 flex-wrap items-center gap-x-3 px-4 py-2');
  head.append(el('h2', 'type-section-title', 'Status of every address'), el('span', 'type-meta', 'by what the address answers'));
  const body = el('div', 'flex flex-wrap items-center gap-6 px-4 pb-4');
  const host = chartHost(168, `Status of the ${formatInteger(data.addresses)} addresses: ${data.status.map((group) => `${group.label} ${group.count}`).join(', ')}`);
  host.className = 'w-44 shrink-0';
  const list = el('ul', 'flex min-w-48 flex-1 flex-col');
  data.status.forEach((group) => {
    const li = el('li', 'border-b border-border-subtle last:border-b-0');
    const button = el('button', 'flex w-full items-center gap-2 py-2 text-left hover:bg-surface-hover');
    button.type = 'button';
    const swatch = el('span', 'size-2.5 shrink-0 rounded-xs');
    swatch.style.background = `var(--${colors[group.key]})`;
    button.append(swatch, el('span', 'min-w-0 flex-1 type-body text-foreground', group.label), el('span', 'type-meta', group.detail), el('span', 'num type-body-strong text-foreground w-12 text-right', formatInteger(group.count)), el('span', 'num type-meta w-10 text-right', share(group.count, data.addresses)));
    button.addEventListener('click', () => goOf(group.key) && openPages(goOf(group.key)));
    li.append(button);
    list.append(li);
  });
  body.append(host, list);
  root.append(head, body);
  disposers.push(mountChart(host, () => ({
    animation: false,
    // A ring answers per segment, not per axis
    tooltip: { ...charts.tooltipTheme((rows) => rows.map((param) => ({ color: param.color, name: param.name, value: `${formatInteger(param.value)} (${share(param.value, data.addresses)})` }))), trigger: 'item' },
    series: [{ type: 'pie', radius: ['62%', '88%'], center: ['50%', '50%'], padAngle: 1, label: { show: false }, emphasis: { scale: false }, data: data.status.filter((group) => group.count > 0).map((group) => ({ name: group.label, value: group.count, key: group.key, itemStyle: { color: charts.token(colors[group.key]) } })) }],
    graphic: [{ type: 'text', left: 'center', top: '40%', style: { text: formatInteger(data.addresses), fill: charts.token('foreground'), fontSize: 20, fontWeight: 600, textAlign: 'center' } }, { type: 'text', left: 'center', top: '54%', style: { text: 'addresses', fill: charts.token('chart-label'), fontSize: 12, textAlign: 'center' } }],
  }), { redrawOnResize: true, onChart: (instance) => clickable(instance, (params) => goOf(params.data?.key)) }));
  return root;
}

/** One series of horizontal bars, the first row on top. Each row is `{ label, value, color, go }`. */
function barsOption(rows, axisMax, { stackedWith = null, shareBase = axisMax } = {}) {
  const base = {
    type: 'bar', barMaxWidth: 22, label: { show: true, position: 'right', color: charts.token('chart-label'), formatter: (param) => formatInteger(param.value) },
    emphasis: { focus: 'none' },
  };
  return () => ({
    animation: false,
    grid: { left: 8, right: 56, top: 4, bottom: 4, containLabel: true, outerBoundsMode: 'none' },
    xAxis: { type: 'value', show: false, max: axisMax },
    yAxis: { type: 'category', inverse: true, data: rows.map((row) => row.label), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: charts.token('foreground'), fontSize: 12, width: 190, overflow: 'truncate' } },
    tooltip: charts.tooltipTheme((list) => list.map((param) => ({ color: param.color, name: stackedWith ? param.seriesName : param.name, value: `${formatInteger(param.value)}${shareBase ? ` (${share(param.value, shareBase)})` : ''}` }))),
    series: stackedWith
      ? stackedWith.map((entry) => ({ ...base, name: entry.name, stack: 'rows', label: { show: false }, data: rows.map((row) => ({ value: row[entry.key], go: row.go })), itemStyle: { color: charts.token(entry.color) } }))
      : [{ ...base, data: rows.map((row) => ({ value: row.value, go: row.go, itemStyle: { color: charts.token(row.color) } })) }],
  });
}

function funnelCard(data) {
  const rows = [
    { label: 'Addresses crawled', value: data.addresses, color: 'chart-other', go: { filters: [] } },
    { label: 'Live pages', value: data.live, color: 'chart-1', go: { filters: statusFilter('200') } },
    { label: 'Indexable', value: data.indexable, color: 'chart-1', go: { view: 'indexable' } },
    { label: 'Indexable and in the sitemap', value: data.funnel[3].count, color: 'chart-1', go: { view: 'inSitemapIndexable' } },
  ];
  // Whether Google indexed them cannot be known from the crawl: Search Console says, for the pages it reports
  const indexed = Math.round(data.funnel[3].count * 0.93);
  // No list behind the last bar: the pages Google indexed are known only from Search Console
  const withGoogle = [...rows, { label: 'Indexed by Google', value: indexed, color: 'positive-solid', go: null }];
  return chartCard({
    title: 'From address to index',
    note: 'each step is a subset of the one above',
    sample: 'The last bar is illustrative: whether Google indexed a page comes from Search Console, which this crawl does not hold',
    chart: { height: 190, label: `Funnel: ${withGoogle.map((row) => `${row.label} ${row.value}`).join(', ')}`, build: barsOption(withGoogle, data.addresses), onChart: (instance) => clickable(instance, (params) => params.data?.go) },
    table: { columns: ['Step', 'Pages', 'Share of addresses'], rows: withGoogle.map((row) => ({ cells: [row.label, formatInteger(row.value), share(row.value, data.addresses)], go: row.go })) },
  });
}

function sectionsCard(data) {
  const top = data.sections.top.map((entry) => ({ label: entry.section, clean: entry.live - entry.withIssues, issues: entry.withIssues, live: entry.live, go: { filters: [{ field: 'folder', value: entry.section, label: `Folder: ${entry.section}` }, ...statusFilter('200')] } }));
  const others = data.sections.others;
  const rows = others.count > 0 ? [...top, { label: `${others.count} other sections`, clean: others.live - others.withIssues, issues: others.withIssues, live: others.live, go: null }] : top;
  const widest = Math.max(1, ...rows.map((row) => row.live));
  return chartCard({
    title: 'Pages by section',
    note: 'live pages, the first folder of the address',
    legend: [{ label: 'Without issues', color: 'chart-1' }, { label: 'With issues', color: 'warning-solid' }],
    chart: {
      height: Math.max(150, rows.length * 26 + 24),
      label: `Live pages by section: ${rows.map((row) => `${row.label} ${row.live}, ${row.issues} with issues`).join('; ')}`,
      build: barsOption(rows.map((row) => ({ ...row, value: row.live })), widest, { shareBase: data.live, stackedWith: [{ name: 'Without issues', key: 'clean', color: 'chart-1' }, { name: 'With issues', key: 'issues', color: 'warning-solid' }] }),
      onChart: (instance) => clickable(instance, (params) => params.data?.go),
    },
    table: { columns: ['Section', 'Live pages', 'With issues'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.live), formatInteger(row.issues)], go: row.go })) },
  });
}

function tiersCard(data) {
  const entries = [...tiers.map((tier) => tier.id), null].map((id) => ({ id, count: data.tiers.find((entry) => entry.id === id)?.count ?? 0 }));
  const label = (id) => (id ? tierCode(id) : 'Untiered');
  const colorOf = (id) => (id ? `seq-${[7, 6, 5, 4, 3, 3, 2, 2][tiers.findIndex((tier) => tier.id === id)] ?? 3}` : 'chart-other');
  // The card counts live pages, so the list it opens does too
  const goOf = (id) => ({ filters: [{ field: 'tier', value: id ?? 'none', label: `Tier: ${id ? tierLabel(id) : 'Untiered'}` }, ...statusFilter('200')] });
  return chartCard({
    title: 'Pages by tier',
    note: 'how you ranked your pages by importance',
    chart: {
      height: 190,
      label: `Live pages by tier: ${entries.map((entry) => `${label(entry.id)} ${entry.count}`).join(', ')}`,
      build: () => {
        const axes = charts.axisTheme();
        return {
          animation: false,
          grid: { left: 36, right: 8, top: 18, bottom: 24, outerBoundsMode: 'none' },
          xAxis: { type: 'category', data: entries.map((entry) => label(entry.id)), ...axes.x },
          yAxis: { type: 'value', minInterval: 1, ...axes.y },
          tooltip: charts.tooltipTheme((list) => list.map((param) => ({ color: param.color, name: param.name, value: `${formatInteger(param.value)} (${share(param.value, data.live)})` }))),
          series: [{ type: 'bar', barMaxWidth: 44, label: { show: true, position: 'top', color: charts.token('chart-label'), formatter: (param) => formatInteger(param.value) }, data: entries.map((entry) => ({ value: entry.count, id: entry.id, itemStyle: { color: charts.token(colorOf(entry.id)) } })) }],
        };
      },
      onChart: (instance) => clickable(instance, (params) => goOf(params.data?.id ?? null)),
    },
    table: { columns: ['Tier', 'Live pages', 'Share'], rows: entries.map((entry) => ({ cells: [entry.id ? tierLabel(entry.id) : 'Untiered', formatInteger(entry.count), share(entry.count, data.live)], go: goOf(entry.id) })) },
  });
}

function depthCard(data) {
  const columns = [...data.depth.columns.map((column) => ({ label: column.label, count: column.count, color: 'chart-1' })), { label: 'Not reachable', count: data.depth.unreachable, color: 'warning-solid' }];
  return chartCard({
    title: 'Clicks from the home page',
    note: 'how deep the live pages sit',
    chart: {
      height: 190,
      label: `Live pages by click depth: ${columns.map((column) => `${column.label} clicks ${column.count}`).join(', ')}`,
      build: () => {
        const axes = charts.axisTheme();
        return {
          animation: false,
          grid: { left: 36, right: 8, top: 18, bottom: 24, outerBoundsMode: 'none' },
          // Every depth is named, so no label is skipped for lack of room
          xAxis: { type: 'category', data: columns.map((column) => column.label), ...axes.x, axisLabel: { ...axes.x.axisLabel, interval: 0 } },
          yAxis: { type: 'value', minInterval: 1, ...axes.y },
          tooltip: charts.tooltipTheme((list) => list.map((param) => ({ color: param.color, name: param.name === 'Not reachable' ? param.name : `${param.name} clicks`, value: `${formatInteger(param.value)} (${share(param.value, data.live)})` }))),
          series: [{ type: 'bar', barMaxWidth: 40, label: { show: true, position: 'top', color: charts.token('chart-label'), formatter: (param) => formatInteger(param.value) }, data: columns.map((column) => ({ value: column.count, unreachable: column.label === 'Not reachable', itemStyle: { color: charts.token(column.color) } })) }],
        };
      },
      onChart: (instance) => clickable(instance, (params) => (params.data?.unreachable ? { view: 'unreachable' } : null)),
    },
    table: { columns: ['Clicks from home', 'Live pages', 'Share'], rows: columns.map((column) => ({ cells: [column.label === 'Not reachable' ? column.label : `${column.label} ${column.label === '1' ? 'click' : 'clicks'}`, formatInteger(column.count), share(column.count, data.live)], go: column.label === 'Not reachable' ? { view: 'unreachable' } : null })) },
  });
}

function sitemapCard(data) {
  const rows = [
    { label: 'Indexable and in the sitemap', value: data.sitemap.both, color: 'chart-1', go: { view: 'inSitemapIndexable' } },
    { label: 'Indexable, missing from the sitemap', value: data.sitemap.missing, color: 'warning-solid', go: { view: 'notInSitemap' } },
    { label: 'In the sitemap, not live', value: data.sitemap.notLive, color: 'negative-solid', go: { view: 'sitemapNotLive' } },
  ];
  return chartCard({
    title: 'Sitemap coverage',
    note: 'the sitemap should list the pages you want indexed, and only those',
    chart: { height: 130, label: `Sitemap: ${rows.map((row) => `${row.label} ${row.value}`).join(', ')}`, build: barsOption(rows, Math.max(1, ...rows.map((row) => row.value)), { shareBase: null }), onChart: (instance) => clickable(instance, (params) => params.data?.go) },
    table: { columns: ['Group', 'Pages'], rows: rows.map((row) => ({ cells: [row.label, formatInteger(row.value)], go: row.go })) },
  });
}

function issuesCard(data) {
  const root = el('section', CARD);
  root.setAttribute('aria-label', 'Issues');
  const head = el('div', 'flex min-h-12 flex-wrap items-center gap-x-3 px-4 py-2');
  const all = el('button', 'ml-auto type-table text-link hover:underline', 'All issues');
  all.type = 'button';
  all.addEventListener('click', () => {
    window.location.hash = '#/issues';
  });
  head.append(el('h2', 'type-section-title', 'Issues'), el('span', 'type-meta', 'found by the crawl'), all);
  const body = el('div', 'flex flex-col gap-3 px-4 pb-4');
  const counts = el('div', 'grid grid-cols-3 gap-px overflow-hidden rounded-md border border-border bg-border-subtle');
  [['Pages with an error', data.issues.error, 'negative-text'], ['Pages with a warning', data.issues.warning, 'warning-text'], ['Pages with a notice', data.issues.notice, 'foreground']].forEach(([label, value, tone]) => {
    const cell = el('div', 'flex flex-col gap-0.5 bg-surface px-3 py-2');
    cell.append(el('span', 'type-label text-foreground-tertiary', label), el('span', `type-metric num text-${tone}`, formatInteger(value)));
    counts.append(cell);
  });
  const top = audit().results.filter((result) => result.kind === 'crawl' && result.findings.length > 0).sort((a, b) => b.findings.length - a.findings.length).slice(0, 5);
  const list = el('ul', 'flex flex-col');
  top.forEach((result) => {
    const li = el('li', 'border-b border-border-subtle last:border-b-0');
    const button = el('button', 'flex w-full items-center gap-2 py-1.5 text-left hover:bg-surface-hover');
    button.type = 'button';
    button.append(el('span', 'min-w-0 flex-1 truncate type-body text-foreground', result.name), el('span', 'num type-body-strong text-foreground', formatInteger(result.findings.length)));
    button.addEventListener('click', () => goToCheck(result.id, result.tab));
    li.append(button);
    list.append(li);
  });
  body.append(counts, el('p', 'type-label text-foreground-tertiary', 'Most common'), top.length > 0 ? list : el('p', 'type-body text-foreground-secondary', 'The crawl found no issue.'));
  root.append(head, body);
  return root;
}

function changesCard() {
  const root = el('section', CARD);
  root.setAttribute('aria-label', 'Since the last crawl');
  const head = el('div', 'flex min-h-12 flex-wrap items-center gap-x-3 px-4 py-2');
  const changes = el('button', 'ml-auto type-table text-link hover:underline', 'All changes');
  changes.type = 'button';
  changes.addEventListener('click', () => {
    window.location.hash = '#/internal-links/changes';
  });
  head.append(el('h2', 'type-section-title', 'Since the last crawl'), changes);
  const body = el('div', 'px-4 pb-4');
  const delta = crawlChanges(pages, crawlOrder(currentCrawl().id));
  if (!delta) {
    body.append(el('p', 'type-body text-foreground-secondary', 'This is the first crawl, so there is nothing to compare it with. New pages, removed pages and lost links show here from the second crawl on.'));
  } else {
    const lost = lostToTop().length;
    const grid = el('div', 'grid grid-cols-3 gap-px overflow-hidden rounded-md border border-border bg-border-subtle');
    [['New pages', delta.added, 'positive-text'], ['Removed pages', delta.removed, delta.removed > 0 ? 'warning-text' : 'foreground'], ['Lost links to key pages', lost, lost > 0 ? 'negative-text' : 'foreground']].forEach(([label, value, tone]) => {
      const cell = el('div', 'flex flex-col gap-0.5 bg-surface px-3 py-2');
      cell.append(el('span', 'type-label text-foreground-tertiary', label), el('span', `type-metric num text-${tone}`, formatInteger(value)));
      grid.append(cell);
    });
    body.append(grid);
  }
  root.append(head, body);
  return root;
}

// -------------------------------------------------------------------------------------------------
// The page

const site = () => ({ pages: activePages(), depth, tierOf: (page) => tierIdOf(page), issuesOf });

let current = null;

export function render(host) {
  leave();
  const data = overviewData(site());
  current = data;
  const grid = el('div', 'grid gap-4 xl:grid-cols-2');
  grid.append(statusCard(data), funnelCard(data), sectionsCard(data), tiersCard(data), depthCard(data), sitemapCard(data), issuesCard(data), changesCard());
  host.append(strip(data), grid);
  currentHost = host;
}

export function exportRows() {
  if (!current) return [['Card', 'Item', 'Pages']];
  const data = current;
  const rows = [['Card', 'Item', 'Pages']];
  data.status.forEach((group) => rows.push(['Status of every address', group.label, group.count]));
  data.funnel.forEach((step) => rows.push(['From address to index', step.label, step.count]));
  data.sections.top.forEach((entry) => rows.push(['Pages by section', entry.section, entry.live]));
  if (data.sections.others.count > 0) rows.push(['Pages by section', `${data.sections.others.count} other sections`, data.sections.others.live]);
  data.tiers.forEach((entry) => rows.push(['Pages by tier', entry.id ? tierLabel(entry.id) : 'Untiered', entry.count]));
  data.depth.columns.forEach((column) => rows.push(['Clicks from the home page', column.label, column.count]));
  rows.push(['Clicks from the home page', 'Not reachable', data.depth.unreachable]);
  rows.push(['Sitemap coverage', 'Indexable and in the sitemap', data.sitemap.both], ['Sitemap coverage', 'Indexable, missing from the sitemap', data.sitemap.missing], ['Sitemap coverage', 'In the sitemap, not live', data.sitemap.notLive]);
  return rows;
}
