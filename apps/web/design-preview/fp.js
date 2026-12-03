/* global document, window, location, history, URLSearchParams, navigator */
/**
 * The Site footprint page of the static preview (route #/footprint, tabs #/footprint/pages, /prompts, /competition,
 * /first-party): where AI answers cite the whole site, wherever it appears, not only for the prompts the project tracks.
 *
 * Layout (template T2, as Citations): one toolbar with the scope (Platform, its market) and the source note, the
 * MetricStrip with six measures, the page tabs, then the tab. Overview is a grid of cards; Pages, Prompts and Competition
 * are tables that open the right inspector (440 px). First-party reads the reports Google and Bing publish.
 *
 * The numbers come from fp-data.js, a real read of the DataForSEO LLM Mentions API. It is a modeled sample of AI answers,
 * so the page says so wherever a figure could be taken for a total. Every control writes the address.
 */
import { formatInteger, formatPercent, formatRelativeChange } from './vendor/format/number.js';
import { COVERAGE, FETCHED, MARKETS, PLATFORM_IDS, SEARCH_CONSOLE, SITE, answerOf, coDomains, competitors, hostOf, monthly, otherPages, ownPages, pathOf, promptsOf, summary } from './fp-data.js';
import { chartHost, disposeCharts, lineOption, mountChart } from './aiov-charts.js';
import { createSelect } from './aiov-controls.js';
import { NEUTRAL_BADGE, barList, cardFrame, el, emptyBody, icon, infoButton, plural, sampleBadge } from './aiov-parts.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="footprint"]');
const inspector = ui.$('#inspector');
const panelOf = (name) => ui.$(`[data-panel="${name}"]`, inspector);

// -------------------------------------------------------------------------------------------------
// State, kept in the address

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'pages', label: 'Pages' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'competition', label: 'Competition' },
  { id: 'first-party', label: 'First-party reports' },
];
const OWNERS = [
  { id: 'own', label: 'Your pages' },
  { id: 'other', label: 'Cited with you' },
];
const DEFAULTS = { platform: 'google', owner: 'own', search: '' };
const state = { ...DEFAULTS, tab: 'overview', pageSort: { key: 'answers', dir: 'desc' }, promptSort: { key: 'volume', dir: 'desc' }, domainSort: { key: 'answers', dir: 'desc' } };

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.platform = PLATFORM_IDS.includes(params.get('platform')) ? params.get('platform') : DEFAULTS.platform;
  state.owner = OWNERS.some((owner) => owner.id === params.get('owner')) ? params.get('owner') : DEFAULTS.owner;
  state.search = (params.get('q') ?? '').slice(0, 200);
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.platform !== DEFAULTS.platform) params.set('platform', state.platform);
  if (state.owner !== DEFAULTS.owner) params.set('owner', state.owner);
  if (state.search !== '') params.set('q', state.search);
  // The open drawer keeps its place in the address
  const inspect = new URLSearchParams(location.search).get('inspect');
  if (inspect) params.set('inspect', inspect);
  const query = params.toString();
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

function set(patch) {
  Object.assign(state, patch);
  writeUrl();
  render();
}

// -------------------------------------------------------------------------------------------------
// Small pieces

const pct0 = (ratio) => formatPercent(ratio, { decimals: 0 });
const BUTTON = 'h-control px-3 rounded-md border border-border bg-surface flex items-center gap-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const SMALL_BUTTON = 'h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const HEADER = 'sticky top-0 h-row-header border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';
const PIN = 'sticky left-0 z-(--z-pinned-cell) bg-surface group-hover:bg-surface-hover group-data-[active=true]:bg-surface-selected';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const market = () => MARKETS[state.platform];
const dot = (token) => {
  const mark = el('span', 'size-2 shrink-0 rounded-full');
  mark.style.background = `var(--${token})`;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
};
const OWNER_TEXT = { own: 'You', competitor: 'Competitor', third: 'Third-party' };
const OWNER_TOKEN = { own: 'chart-1', competitor: 'chart-2', third: 'chart-other' };
function ownerLabel(owner) {
  const wrap = el('span', 'inline-flex items-center gap-2 min-w-0');
  wrap.append(dot(OWNER_TOKEN[owner]), el('span', 'truncate', OWNER_TEXT[owner]));
  return wrap;
}

/** The marks of the platforms that have no entry in the shared engine logos. */
function engineMark(name) {
  const files = { Perplexity: 'perplexity', Copilot: 'copilot', Gemini: 'gemini', ChatGPT: 'chatgpt', 'AI Mode': 'google', 'AI Overview': 'google' };
  const img = document.createElement('img');
  img.src = `./vendor/logos/${files[name]}.svg`;
  img.alt = '';
  img.width = 16;
  img.height = 16;
  img.className = `size-icon shrink-0${files[name] === 'chatgpt' ? ' dark:invert' : ''}`;
  return img;
}

const INFO = {
  answers: { what: 'How many AI answers in the sample cite a page of your site.', how: 'The data source keeps a large sample of real prompts and the answers AI gave. One answer that cites your site counts once, however many of your pages it cites.' },
  volume: { what: 'The modeled search demand behind those answers. It is an estimate, not a count of people.', how: 'For Google AI Overview it comes from Google search volume for the prompt. For ChatGPT it is modeled from People Also Ask data. The two are not comparable.' },
  pages: { what: 'How many different pages of your site those answers cite.', how: 'Distinct URLs on your domain in the sources of the answers. A link that jumps to a text fragment counts as its page.' },
  top: { what: 'The share of those answers that cite one of your two most cited pages.', how: 'Answers citing either page, divided by all answers that cite you. A high share means the footprint depends on two pages.' },
  domains: { what: 'How many other domains AI cites in the same answers: the field your pages compete in.', how: 'Distinct domains in the sources of the answers that cite you, your own excluded.' },
  recent: { what: 'How many of those answers the sample saw again in the last 30 days.', how: 'Answers whose latest recording is on or after Nov 2, 2026. An answer is recorded again when the data source asks the prompt again.' },
};

// -------------------------------------------------------------------------------------------------
// Toolbar: the platform and its market on the left, the source and Export on the right

const title = el('h1', 'sr-only', 'Site footprint');
const platformSelect = createSelect({
  name: 'Platform',
  options: PLATFORM_IDS.map((id) => ({ id, label: MARKETS[id].label, logo: MARKETS[id].engine })),
  get: () => state.platform,
  set: (id) => set({ platform: id }),
  width: 'min-w-56',
  triggerWidth: 'sm:w-72',
});
// The market is fixed by the data source, so it is a label with its reason, not a control that would offer places with no data
const marketChip = el('div', 'h-control px-3 rounded-md border border-border-subtle bg-surface-subtle flex items-center gap-2 whitespace-nowrap type-body text-foreground-secondary outline-none focus-visible:focus-ring');
marketChip.tabIndex = 0;
const sourceText = el('span', 'hidden xl:inline type-meta whitespace-nowrap', `Sample from DataForSEO, read ${FETCHED}`);
const sourceInfo = infoButton('About this data', {
  what: 'A modeled sample of real AI answers that cite your site, collected by DataForSEO. It is not limited to the prompts this project tracks.',
  how: 'It shows how often and where AI cites you, and which pages and prompts lead there. It is a sample: read direction, not exact totals. Monthly counts follow how many answers the sample recorded that month.',
});
const exportButton = el('button', BUTTON);
exportButton.type = 'button';
exportButton.dataset.previewNote = 'Exporting the footprint';
exportButton.append(icon('download', 'size-icon-sm'), el('span', '', 'Export'));
const toolbarRight = el('div', 'flex items-center gap-x-3 min-w-0 xl:ml-auto');
toolbarRight.append(sourceText, sourceInfo, exportButton);
const scopeBar = el('div', 'grid grid-cols-1 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center');
scopeBar.setAttribute('role', 'group');
scopeBar.setAttribute('aria-label', 'Scope');
scopeBar.append(platformSelect.trigger, marketChip);
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Scope and actions');
toolbar.append(title, scopeBar, toolbarRight);

function renderMarket() {
  const current = market();
  marketChip.replaceChildren(icon('map-pin', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', '', `${current.location}, ${current.language}`));
  marketChip.dataset.tip = `${current.why} The sample holds ${formatInteger(current.responses)} answers for this market.`;
  marketChip.setAttribute('aria-label', `Market: ${current.location}, ${current.language}. ${current.why}`);
}

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures, each with its definition one hover away

const strip = el('dl', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
const stripGroup = el('div', '@container');
stripGroup.setAttribute('role', 'group');
stripGroup.setAttribute('aria-label', 'Footprint measures');
stripGroup.append(strip);

function stripItem({ key, label, value, context, tip }) {
  const item = el('div', 'flex h-control min-w-0 items-center gap-2 bg-surface px-3');
  const dt = el('dt', 'min-w-0 flex-1 truncate type-meta text-foreground-secondary', label);
  const dd = el('dd', 'flex shrink-0 items-center gap-1.5 rounded-sm outline-none focus-visible:focus-ring-inset');
  dd.append(el('span', `num type-body-strong ${value === 'n/a' ? 'text-foreground-tertiary' : 'text-foreground'}`, value));
  const hint = [INFO[key].what, context && `${context.charAt(0).toUpperCase()}${context.slice(1)}.`, tip, INFO[key].how].filter(Boolean).join(' ');
  dd.tabIndex = 0;
  dd.dataset.tip = hint;
  dd.setAttribute('aria-label', `${label}: ${value}. ${hint}`);
  item.dataset.tip = hint;
  item.append(dt, dd);
  return item;
}

function renderStrip(data) {
  const here = market();
  const sample = `in the ${here.label} sample for ${here.location}`;
  strip.replaceChildren(
    stripItem({ key: 'answers', label: 'Answers citing you', value: formatInteger(data.answers), context: sample, tip: `The sample holds ${formatInteger(here.responses)} answers for this market.` }),
    stripItem({ key: 'volume', label: 'AI search volume', value: formatInteger(data.volume), context: 'modeled, summed over those answers' }),
    stripItem({ key: 'pages', label: 'Cited pages', value: formatInteger(data.pages), context: `pages of ${SITE}` }),
    stripItem({ key: 'top', label: 'Top two pages', value: data.topShare === null ? 'n/a' : pct0(data.topShare), context: data.topPages.length === 2 ? `${data.topPages[0].path} and ${data.topPages[1].path}` : undefined }),
    stripItem({ key: 'domains', label: 'Other cited domains', value: formatInteger(data.domains), context: 'in the same answers' }),
    stripItem({ key: 'recent', label: 'Seen in 30 days', value: formatInteger(data.recent), context: `of ${plural(data.answers, 'answer')}` }),
  );
}

// -------------------------------------------------------------------------------------------------
// Tabs, in the route

const tabs = el('div', 'inline-flex max-w-full shrink-0 overflow-x-auto');
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Site footprint views');
const tabLinks = Object.fromEntries(TABS.map((tab, index) => [tab.id, Object.assign(el('a', ''), { href: index === 0 ? '#/footprint' : `#/footprint/${tab.id}` })]));
tabs.append(...Object.values(tabLinks));

function renderTabs() {
  TABS.forEach((tab, index) => {
    const on = state.tab === tab.id;
    const link = tabLinks[tab.id];
    link.className = `inline-flex h-control-sm shrink-0 items-center justify-center gap-1.5 border px-2.5 select-none focus-visible:relative focus-visible:focus-ring-inset ${index === 0 ? 'rounded-l-md' : '-ml-px'} ${index === TABS.length - 1 ? 'rounded-r-md' : ''} ${on ? 'relative border-primary-border bg-primary-subtle type-body-strong text-primary-text' : 'border-border bg-surface type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    link.textContent = tab.label;
  });
}

const body = el('div', 'flex flex-col gap-3');
view.replaceChildren(toolbar, stripGroup, tabs, body);

// -------------------------------------------------------------------------------------------------
// Tables: one builder for every record list of the page

/** A sortable column header. */
function sortHeader(label, key, sort, onSort, { tip, className = '' } = {}) {
  const th = el('th', `${HEADER} ${className.includes('left-0') ? 'z-(--z-sticky)' : 'z-(--z-table-header)'} ${className}`);
  th.scope = 'col';
  const active = sort.key === key;
  th.setAttribute('aria-sort', active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  if (tip) th.dataset.tip = tip;
  const button = el('button', 'flex min-w-0 items-center gap-1 rounded-sm focus-visible:focus-ring');
  button.type = 'button';
  button.append(el('span', `truncate type-table-header${active ? ' text-foreground' : ''}`, label));
  if (active) button.append(icon(sort.dir === 'asc' ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow', 'size-icon-sm shrink-0 text-foreground'));
  button.addEventListener('click', () => onSort({ key, dir: active && sort.dir === 'desc' ? 'asc' : 'desc' }));
  th.append(button);
  return th;
}

function plainHeader(label, { tip, className = '' } = {}) {
  const th = el('th', `${HEADER} z-(--z-table-header) ${className}`);
  th.scope = 'col';
  if (tip) th.dataset.tip = tip;
  th.append(el('span', 'truncate type-table-header', label));
  return th;
}

const sorted = (rows, sort, value) =>
  [...rows].sort((a, b) => {
    const [x, y] = [value(a, sort.key), value(b, sort.key)];
    const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return sort.dir === 'asc' ? order : -order;
  });

/**
 * `columns`: `{ key, label, width, tip, sortable, className, cell(row) }`; the first is the pinned column and a width of
 * `null` is the one flexible column. `open(row, opener)` makes the rows open a drawer.
 */
function buildTable({ columns, rows, sort, onSort, open, openLabel }) {
  const table = el('table', 'table-fixed border-separate border-spacing-0 type-table');
  table.dataset.selectable = '';
  table.style.width = '100%';
  table.style.minWidth = `${columns.reduce((sum, column) => sum + (column.width ?? 220), 0)}px`;
  const colgroup = el('colgroup');
  columns.forEach((column) => {
    const col = el('col');
    if (column.width !== null) col.style.width = `${column.width}px`;
    colgroup.append(col);
  });
  const headRow = el('tr');
  columns.forEach((column, index) => {
    const className = `${index === 0 ? 'left-0' : ''} ${column.className ?? ''}`;
    headRow.append(column.sortable ? sortHeader(column.label, column.key, sort, onSort, { tip: column.tip, className }) : plainHeader(column.label, { tip: column.tip, className }));
  });
  const thead = el('thead');
  thead.append(headRow);
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', `group h-row bg-surface hover:bg-surface-hover data-[active=true]:bg-surface-selected${open ? ' cursor-pointer' : ''}`);
    tr.dataset.id = row.id;
    columns.forEach((column, index) => {
      const td = el('td', `${CELL} ${index === 0 ? PIN : ''} ${column.cellClass ?? ''}`);
      const content = column.cell(row);
      if (index === 0 && open) {
        const button = el('button', 'min-w-0 max-w-full text-left rounded-sm outline-none focus-visible:focus-ring flex items-center gap-2');
        button.type = 'button';
        button.setAttribute('aria-label', `Open ${openLabel(row)}`);
        button.append(content);
        td.append(button);
      } else td.append(content);
      tr.append(td);
    });
    if (open) tr.addEventListener('click', () => open(row, tr));
    tbody.append(tr);
  });
  table.append(colgroup, thead, tbody);
  return table;
}

/** A table panel: a bar with the filters, the table (scrolls inside), and a footer with the count. */
function tablePanel({ barLeft, searchLabel, table, footer, empty }) {
  const panel = el('section', 'flex min-h-96 flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
  const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
  search.type = 'search';
  search.maxLength = 200;
  search.value = state.search;
  search.placeholder = searchLabel;
  search.setAttribute('aria-label', searchLabel);
  search.addEventListener('input', () => {
    state.search = search.value.trim();
    writeUrl();
    renderTab(true);
    // The table draws again, so the field keeps the focus and the caret
    const next = ui.$('input[type="search"]', body);
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });
  searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
  bar.append(...(barLeft ? [barLeft] : []), searchWrap);
  const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
  scroller.style.maxHeight = 'calc(100dvh - var(--size-topbar) - 17rem)';
  scroller.style.minHeight = '20rem';
  if (empty) {
    const box = el('div', 'flex flex-col items-center gap-2 px-4 py-12 text-center');
    box.append(el('p', 'type-subsection-title', empty.title), el('p', 'max-w-reading type-meta', empty.text));
    if (empty.action) {
      const action = el('button', `mt-2 ${SMALL_BUTTON}`, empty.action.label);
      action.type = 'button';
      action.addEventListener('click', empty.action.run);
      box.append(action);
    }
    scroller.append(box);
  } else scroller.append(table);
  const foot = el('div', 'flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3');
  foot.append(el('span', 'type-meta num', footer), el('span', 'ml-auto type-meta whitespace-nowrap', `Sample from DataForSEO, read ${FETCHED}`));
  panel.append(bar, scroller, foot);
  return panel;
}

const matches = (text) => state.search === '' || text.toLowerCase().includes(state.search.toLowerCase());

// -------------------------------------------------------------------------------------------------
// Overview

/** A compact table inside a card (Compact rows, 12 section 6). */
function miniTable(heads, rows) {
  const table = el('table', 'w-full table-fixed type-table');
  const head = el('thead');
  const headRow = el('tr', 'border-t border-border-subtle bg-surface-subtle h-row-compact');
  heads.forEach(({ label, className = '' }) => {
    const th = el('th', `px-2 first:pl-4 last:pr-4 text-left font-normal type-label whitespace-nowrap ${className}`, label);
    th.scope = 'col';
    headRow.append(th);
  });
  head.append(headRow);
  const tbody = el('tbody');
  tbody.append(...rows);
  table.append(head, tbody);
  return table;
}

/** Charts are mounted once their card is in the page, so ECharts measures a host that has a size. */
const mounts = [];

function trendCard() {
  const months = monthly(state.platform);
  const other = monthly(PLATFORM_IDS.find((id) => id !== state.platform));
  const labels = months.map((month) => `${month.short} ${String(month.year).slice(2)}`);
  const ceiling = Math.max(...months.map((month) => month.answers), ...other.map((month) => month.answers));
  const top = Math.ceil((ceiling + 1) / 10) * 10;
  const host = chartHost(232, `Answers citing you per month, ${labels[0]} to ${labels.at(-1)}. ${market().label}: ${months.map((month) => month.answers).join(', ')}. The other platform is dashed.`);
  host.dataset.chart = 'footprint-trend';
  mounts.push(() =>
    mountChart(host, () =>
    lineOption({
      labels,
      lines: [
        { name: market().label, token: 'chart-1', values: months.map((month) => month.answers) },
        { name: MARKETS[PLATFORM_IDS.find((id) => id !== state.platform)].label, token: 'chart-other', values: other.map((month) => month.answers), dashed: true, width: 1.5 },
      ],
      min: 0,
      max: top,
      format: (value) => String(value),
      tooltipFormat: (value) => (value === null ? 'n/a' : `${formatInteger(value)} answers`),
      markers: true,
    }),
    ),
  );
  // The numbers for people who do not use the chart
  const caption = el('table', 'sr-only');
  caption.append(el('caption', '', 'Answers citing you per month'));
  const bodyRows = months.map((month, index) => {
    const tr = el('tr');
    tr.append(el('th', '', month.label), el('td', '', String(month.answers)), el('td', '', String(other[index].answers)));
    return tr;
  });
  const headRow = el('tr');
  headRow.append(el('th', '', 'Month'), el('th', '', market().label), el('th', '', MARKETS[PLATFORM_IDS.find((id) => id !== state.platform)].label));
  const head = el('thead');
  head.append(headRow);
  const tbody = el('tbody');
  tbody.append(...bodyRows);
  caption.append(head, tbody);
  const legend = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-1 pt-2');
  [market().label, MARKETS[PLATFORM_IDS.find((id) => id !== state.platform)].label].forEach((name, index) => {
    const item = el('span', 'inline-flex items-center gap-2 type-meta');
    const swatch = el('span', `h-0 w-4 border-t-2 ${index === 0 ? 'border-solid' : 'border-dashed'}`);
    swatch.style.borderColor = `var(--${index === 0 ? 'chart-1' : 'chart-other'})`;
    swatch.setAttribute('aria-hidden', 'true');
    item.append(swatch, el('span', '', index === 0 ? name : `${name}, ${MARKETS[PLATFORM_IDS.find((id) => id !== state.platform)].location}`));
    legend.append(item);
  });
  const note = el('p', 'pt-2 type-meta', 'The sample records a different number of answers each month, so read the direction over several months, not one month against the next.');
  return cardFrame({ key: 'fp.trend', title: 'Answers citing you by month', meta: `${labels[0]} to ${labels.at(-1)}`, body: [host, caption, legend, note] });
}

function openRow(kind, id, opener) {
  ui.openInspector(id, opener, kind);
}

/**
 * A ranked list of long labels (page paths, domains): the label takes the rest of the row and truncates, the bar and the
 * figure keep their width. barList gives the label its full length, which squeezes the bar in a narrow card.
 */
function rankList(rows, { max, token = 'chart-bar-neutral' } = {}) {
  const top = max ?? Math.max(...rows.map((row) => row.value), 1);
  const table = el('table', 'w-full table-fixed');
  const tbody = el('tbody');
  rows.forEach((row) => {
    const tr = el('tr', 'h-10');
    const name = el('td', 'pr-3 min-w-0');
    const label = row.onClick ? el('button', 'block max-w-full truncate text-left type-body text-foreground rounded-sm hover:underline focus-visible:focus-ring', row.label) : el('span', 'block truncate type-body text-foreground-secondary', row.label);
    if (row.onClick) {
      label.type = 'button';
      label.addEventListener('click', () => row.onClick(label));
    }
    label.dataset.tip = row.tip ?? row.label;
    name.append(label);
    const barCell = el('td', 'w-24 pr-2');
    const bar = el('div', 'bar-cylinder');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.width = `${Math.max(1, Math.round((row.value / top) * 100))}%`;
    bar.style.minWidth = '14px';
    bar.style.setProperty('--bar-color', `var(--${row.barToken ?? token})`);
    barCell.append(bar);
    const value = el('td', 'w-20 text-right type-label num whitespace-nowrap');
    value.append(el('span', '', formatInteger(row.value)));
    if (row.note) value.append(el('span', 'ml-1.5 type-meta', row.note));
    tr.append(name, barCell, value);
    tbody.append(tr);
  });
  table.append(tbody);
  return table;
}

function pagesCard(data) {
  const pages = ownPages(state.platform).slice(0, 6);
  const rows = pages.map((page) => ({
    label: page.path,
    value: page.answers,
    barToken: 'chart-1',
    note: pct0(page.answers / data.answers),
    tip: `${page.path}: cited in ${plural(page.answers, 'answer')}, ${pct0(page.answers / data.answers)} of the answers that cite you`,
    onClick: (opener) => openRow('fp-page', page.id, opener),
  }));
  const max = Math.max(...rows.map((row) => row.value), 1);
  const open = el('button', 'type-body text-link hover:underline mt-1 self-start', `All ${plural(data.pages, 'page')}`);
  open.type = 'button';
  open.addEventListener('click', () => (location.hash = '#/footprint/pages'));
  return cardFrame({
    key: 'fp.pages',
    title: 'Your pages AI cites most',
    meta: `answers, of ${formatInteger(data.answers)}`,
    body: [rankList(rows, { max, token: 'chart-1' }), open],
  });
}

function domainsCard(data) {
  const domains = coDomains(state.platform).filter((entry) => entry.owner !== 'own');
  const top = domains.slice(0, 8);
  const rows = top.map((entry) => ({
    label: entry.domain,
    value: entry.answers,
    barToken: entry.owner === 'competitor' ? 'chart-2' : 'chart-bar-neutral',
    note: pct0(entry.answers / data.answers),
    tip: `${entry.domain} is cited in ${plural(entry.answers, 'answer')} that also cite you`,
  }));
  const open = el('button', 'type-body text-link hover:underline mt-1 self-start', `All ${formatInteger(domains.length)} domains`);
  open.type = 'button';
  open.addEventListener('click', () => (location.hash = '#/footprint/competition'));
  return cardFrame({
    key: 'fp.domains',
    title: 'Cited in the same answers',
    meta: 'answers that also cite you',
    body: [rankList(rows), open],
  });
}

function coverageCard() {
  const cell = (text) => {
    const td = el('td', 'px-2 min-w-0');
    td.append(text ? el('span', 'block truncate text-foreground', text) : el('span', 'text-foreground-tertiary', 'None'));
    if (text) td.dataset.tip = text;
    return td;
  };
  const rows = COVERAGE.map((entry) => {
    const tr = el('tr', 'h-row-compact border-t border-border-subtle');
    const name = el('td', 'pl-4 pr-2');
    const label = el('span', 'inline-flex items-center gap-2 min-w-0');
    label.append(engineMark(entry.engine), el('span', 'truncate text-foreground', entry.engine));
    name.append(label);
    const tracked = cell(entry.tracked);
    tracked.classList.add('pr-4');
    tr.append(name, cell(entry.sample), cell(entry.gsc), cell(entry.bing), tracked);
    return tr;
  });
  const table = miniTable(
    [{ label: 'Platform', className: 'w-28' }, { label: 'Site sample' }, { label: 'Search Console' }, { label: 'Bing' }, { label: 'Tracked prompts', className: 'w-40' }],
    rows,
  );
  return cardFrame({ key: 'fp.coverage', title: 'What each source covers', meta: 'no single source sees every platform', body: table, flush: true });
}

function demandCard() {
  const prompts = promptsOf(state.platform).slice().sort((a, b) => b.v - a.v).slice(0, 6);
  const rows = prompts.map((prompt) => {
    const answer = answerOf(prompt);
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover cursor-pointer');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', prompt.q);
    button.type = 'button';
    button.dataset.tip = `${prompt.q}. Open the answer`;
    name.append(button);
    const pages = el('td', 'px-2 min-w-0 truncate text-foreground-secondary', answer.own.map((source) => pathOf(source.url)).slice(0, 1).join(''));
    const volume = el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(prompt.v));
    tr.append(name, pages, volume);
    tr.addEventListener('click', () => openRow('fp-prompt', prompt.id, tr));
    return tr;
  });
  const table = miniTable([{ label: 'Prompt' }, { label: 'Your page cited', className: 'w-52' }, { label: 'AI search volume', className: 'w-40 text-right' }], rows);
  return cardFrame({ key: 'fp.demand', title: 'Prompts with the most demand that cite you', meta: 'modeled AI search volume', body: table, flush: true });
}

function renderOverview(data) {
  const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-12 gap-4');
  const wrap = el('div', '@container');
  const place = (card, span) => {
    card.classList.add(span);
    grid.append(card);
  };
  place(trendCard(), '@2xl:col-span-7');
  place(pagesCard(data), '@2xl:col-span-5');
  place(domainsCard(data), '@2xl:col-span-5');
  place(demandCard(), '@2xl:col-span-7');
  place(coverageCard(), '@2xl:col-span-12');
  wrap.append(grid);
  body.replaceChildren(wrap);
  mounts.splice(0).forEach((mount) => mount());
}

// -------------------------------------------------------------------------------------------------
// Pages

let pageOrder = [];

function pageColumns(showOwner, total, top) {
  return [
    {
      key: 'page',
      label: 'Page',
      width: 340,
      sortable: true,
      cell: (row) => {
        const node = el('span', 'min-w-0 truncate text-foreground');
        // Your pages show their path; a page of another site, or of a subdomain of yours, shows its host first
        if (row.owner || hostOf(row.url) !== SITE) node.append(el('span', 'text-foreground-tertiary', hostOf(row.url)), row.path);
        else node.append(row.path);
        node.dataset.tip = row.title ? `${row.title} (${row.url})` : row.url;
        return node;
      },
    },
    ...(showOwner ? [{ key: 'owner', label: 'Domain type', width: 140, cell: (row) => ownerLabel(row.owner) }] : []),
    { key: 'answers', label: 'Answers', width: 104, sortable: true, tip: 'Answers in the sample that cite this page', cell: (row) => el('span', 'num text-foreground', formatInteger(row.answers)) },
    {
      key: 'share',
      label: 'Share',
      width: 188,
      sortable: true,
      tip: showOwner ? 'The share of the answers that cite you that also cite this page' : 'The share of the answers that cite you that cite this page',
      cell: (row) => {
        const wrap = el('span', 'flex items-center gap-2');
        const bar = el('span', 'bar-cylinder w-24 shrink-0');
        bar.style.width = `${Math.max(14, Math.round((row.answers / top) * 96))}px`;
        bar.style.setProperty('--bar-color', `var(--${showOwner ? 'chart-bar-neutral' : 'chart-1'})`);
        bar.setAttribute('aria-hidden', 'true');
        wrap.append(bar, el('span', 'num text-foreground-secondary', pct0(row.answers / total)));
        return wrap;
      },
    },
    { key: 'volume', label: 'AI search volume', width: 148, sortable: true, tip: 'Modeled demand, summed over the prompts of those answers', cell: (row) => el('span', 'num text-foreground', formatInteger(row.volume)) },
    { key: 'last', label: 'Last seen', width: 124, sortable: true, tip: 'The latest day the sample recorded an answer that cites this page', cell: (row) => el('span', 'text-foreground-secondary whitespace-nowrap', dateText(row.last)) },
  ];
}

function renderPages(data) {
  const own = ownPages(state.platform);
  const other = otherPages(state.platform);
  const owner = state.owner;
  const all = (owner === 'own' ? own : other).map((page) => ({ ...page, owner: owner === 'own' ? undefined : page.owner }));
  const sort = state.pageSort;
  const value = (row, key) => (key === 'page' ? row.url : key === 'share' ? row.answers : key === 'last' ? row.last : row[key] ?? 0);
  const visible = sorted(all.filter((row) => matches(`${row.url} ${row.title}`)), sort, value);
  pageOrder = visible.map((row) => row.id);
  const group = el('div', 'inline-flex max-w-full overflow-x-auto rounded-md border border-border bg-surface p-0.5');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Whose pages');
  OWNERS.forEach((entry) => {
    const pressed = owner === entry.id;
    const button = el('button', `h-6 px-2 shrink-0 rounded-sm flex items-center gap-1.5 whitespace-nowrap focus-visible:focus-ring ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.append(el('span', '', entry.label), el('span', 'num type-meta', formatInteger(entry.id === 'own' ? own.length : other.length)));
    button.addEventListener('click', () => set({ owner: entry.id, pageSort: { key: 'answers', dir: 'desc' } }));
    group.append(button);
  });
  const table = buildTable({
    columns: pageColumns(owner === 'other', data.answers, Math.max(...all.map((row) => row.answers), 1)),
    rows: visible,
    sort,
    onSort: (next) => set({ pageSort: next }),
    open: (row, opener) => openRow('fp-page', row.id, opener),
    openLabel: (row) => row.path,
  });
  const empty = visible.length === 0 ? (state.search !== '' ? { title: 'No page matches', text: `No page contains "${state.search}".`, action: { label: 'Clear search', run: () => set({ search: '' }) } } : { title: 'No pages yet', text: 'No answer in the sample cites a page in this market.' }) : null;
  body.replaceChildren(tablePanel({ barLeft: group, searchLabel: 'Search pages', table, empty, footer: `${plural(visible.length, 'page')}${owner === 'own' ? ` of ${SITE}` : ' cited in the same answers'}` }));
}

// -------------------------------------------------------------------------------------------------
// Prompts

let promptOrder = [];

function renderPrompts(data) {
  const sort = state.promptSort;
  const rows = promptsOf(state.platform).map((prompt) => ({ ...answerOf(prompt), id: prompt.id }));
  const value = (row, key) => (key === 'prompt' ? row.q : key === 'pages' ? row.own.length : key === 'sources' ? row.sources.length : key === 'last' ? row.l : row.v);
  const visible = sorted(rows.filter((row) => matches(row.q)), sort, value);
  promptOrder = visible.map((row) => row.id);
  const chatGpt = state.platform === 'chat_gpt';
  const columns = [
    { key: 'prompt', label: 'Prompt', width: 300, sortable: true, cell: (row) => el('span', 'min-w-0 truncate text-foreground', row.q) },
    { key: 'volume', label: 'AI search volume', width: 148, sortable: true, tip: 'Modeled demand for the prompt', cell: (row) => el('span', 'num text-foreground', formatInteger(row.v)) },
    {
      key: 'pages',
      label: 'Your pages cited',
      width: null,
      sortable: true,
      tip: 'The pages of your site in the answer’s sources',
      cell: (row) => {
        const line = el('span', 'flex min-w-0 items-center gap-2');
        const first = el('span', 'min-w-0 truncate text-foreground-secondary', pathOf(row.own[0].url));
        line.append(first);
        if (row.own.length > 1) line.append(el('span', 'h-badge inline-flex shrink-0 items-center px-2 rounded-sm type-micro num border border-border text-foreground-secondary', `+${row.own.length - 1}`));
        return line;
      },
    },
    { key: 'sources', label: 'Sources', width: 96, sortable: true, tip: 'How many pages the answer cites in all', cell: (row) => el('span', 'num text-foreground-secondary', formatInteger(row.sources.length)) },
    ...(chatGpt ? [{ key: 'fanout', label: 'Fan-out', width: 96, tip: 'Searches ChatGPT ran to build the answer', cell: (row) => el('span', row.fo.length === 0 ? 'text-foreground-tertiary' : 'num text-foreground-secondary', row.fo.length === 0 ? 'None' : formatInteger(row.fo.length)) }] : []),
    { key: 'last', label: 'Last seen', width: 124, sortable: true, tip: 'The latest day the sample recorded this answer', cell: (row) => el('span', 'text-foreground-secondary whitespace-nowrap', dateText(row.l)) },
  ];
  const table = buildTable({ columns, rows: visible, sort, onSort: (next) => set({ promptSort: next }), open: (row, opener) => openRow('fp-prompt', row.id, opener), openLabel: (row) => row.q });
  const empty = visible.length === 0 ? { title: 'No prompt matches', text: `No prompt contains "${state.search}".`, action: { label: 'Clear search', run: () => set({ search: '' }) } } : null;
  const note = el('p', 'type-meta num md:whitespace-nowrap');
  note.append(el('span', 'type-body-strong text-foreground', formatInteger(data.answers)), ' prompts whose answer cites you, whether or not you track them');
  body.replaceChildren(tablePanel({ barLeft: note, searchLabel: 'Search prompts', table, empty, footer: plural(visible.length, 'prompt') }));
}

// -------------------------------------------------------------------------------------------------
// Competition

function renderCompetition(data) {
  const rivals = competitors();
  const grid = el('div', 'flex flex-col gap-4');

  // The tracked competitors, read in the Google AI Overview sample only
  let rivalBody;
  if (state.platform !== 'google') {
    rivalBody = emptyBody('Not read for ChatGPT', 'Competitor counts were read for Google AI Overview in India. Choose that platform to compare.');
  } else {
    const top = Math.max(...rivals.map((row) => row.answers), 1);
    const rows = rivals.map((row) => {
      const tr = el('tr', 'h-row-compact border-t border-border-subtle');
      const name = el('td', 'pl-4 pr-2 min-w-0');
      const label = el('span', 'inline-flex items-center gap-2 min-w-0');
      label.append(dot(row.owner === 'own' ? 'chart-1' : 'chart-2'), el('span', `truncate ${row.owner === 'own' ? 'type-body-strong text-foreground' : 'text-foreground'}`, row.owner === 'own' ? `${row.domain} (you)` : row.domain));
      name.append(label);
      const answers = el('td', 'px-2 num text-foreground', formatInteger(row.answers));
      const bar = el('td', 'px-2 hidden md:table-cell');
      const fill = el('div', 'bar-cylinder');
      fill.style.width = `${Math.max(1, Math.round((row.answers / top) * 100))}%`;
      fill.style.minWidth = '14px';
      fill.style.setProperty('--bar-color', `var(--${row.owner === 'own' ? 'chart-1' : 'chart-2'})`);
      fill.setAttribute('aria-hidden', 'true');
      bar.append(fill);
      const volume = el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(row.volume));
      tr.append(name, answers, bar, volume);
      return tr;
    });
    rivalBody = miniTable([{ label: 'Domain' }, { label: 'Answers citing', className: 'w-36' }, { label: '', className: 'hidden md:table-cell w-64' }, { label: 'AI search volume', className: 'w-40 text-right' }], rows);
  }
  grid.append(cardFrame({ key: 'fp.rivals', title: 'Tracked competitors', meta: `answers that cite each domain in ${market().label}, ${market().location}`, body: rivalBody, flush: state.platform === 'google' }));

  // The domains cited with you
  const domains = coDomains(state.platform).filter((entry) => entry.owner !== 'own');
  const sort = state.domainSort;
  const value = (row, key) => (key === 'domain' ? row.domain : key === 'type' ? row.owner : key === 'share' ? row.answers : row[key]);
  const visible = sorted(domains.filter((row) => matches(row.domain)), sort, value);
  const columns = [
    { key: 'domain', label: 'Domain', width: 280, sortable: true, cell: (row) => el('span', 'min-w-0 truncate text-foreground', row.domain) },
    { key: 'type', label: 'Domain type', width: 148, sortable: true, cell: (row) => ownerLabel(row.owner) },
    { key: 'answers', label: 'Answers', width: 104, sortable: true, tip: 'Answers that cite you and this domain', cell: (row) => el('span', 'num text-foreground', formatInteger(row.answers)) },
    { key: 'share', label: 'Share', width: 120, sortable: true, tip: 'The share of the answers that cite you that also cite this domain', cell: (row) => el('span', 'num text-foreground-secondary', pct0(row.answers / data.answers)) },
    { key: 'volume', label: 'AI search volume', width: 148, sortable: true, tip: 'Modeled demand, summed over those answers', cell: (row) => el('span', 'num text-foreground', formatInteger(row.volume)) },
  ];
  const table = buildTable({ columns, rows: visible, sort, onSort: (next) => set({ domainSort: next }) });
  const empty = visible.length === 0 ? { title: 'No domain matches', text: `No domain contains "${state.search}".`, action: { label: 'Clear search', run: () => set({ search: '' }) } } : null;
  grid.append(tablePanel({ barLeft: el('h2', 'type-section-title', 'Cited in the same answers'), searchLabel: 'Search domains', table, empty, footer: `${plural(visible.length, 'domain')} cited in the same answers` }));
  body.replaceChildren(grid);
}

// -------------------------------------------------------------------------------------------------
// First-party reports

function kv(label, value, extra) {
  const item = el('div', 'flex min-w-0 flex-col');
  item.append(el('dt', 'type-label text-foreground-tertiary', label));
  const dd = el('dd', 'flex items-baseline gap-1.5 num type-metric-sm text-foreground', value);
  if (extra) dd.append(extra);
  item.append(dd);
  return item;
}

function renderFirstParty() {
  const grid = el('div', 'grid grid-cols-1 @2xl:grid-cols-2 gap-4');
  const wrap = el('div', '@container');
  const change = (SEARCH_CONSOLE.impressions - SEARCH_CONSOLE.previous) / SEARCH_CONSOLE.previous;
  const summaryList = el('dl', 'grid grid-cols-2 gap-3 pb-3');
  summaryList.append(
    kv('Impressions', formatInteger(SEARCH_CONSOLE.impressions), el('span', 'type-meta num', formatRelativeChange(change))),
    kv('Previous 28 days', formatInteger(SEARCH_CONSOLE.previous)),
  );
  const split = (title, entries) => {
    const section = el('div', 'flex flex-col');
    section.append(el('h3', 'type-subsection-title pt-1', title), barList(entries.map(([label, share]) => ({ label, value: share, barToken: 'chart-1' })), { max: 1, valueText: pct0, always: true, cylinder: true }));
    return section;
  };
  const note = el('p', 'pt-3 type-meta', `AI Overviews and AI Mode together, by page, country, device and day. No queries and no split between the two. Data starts ${SEARCH_CONSOLE.since}; Google does not backfill.`);
  grid.append(
    cardFrame({
      key: 'fp.gsc',
      title: 'Search Console',
      meta: 'impressions in AI Overviews and AI Mode, last 28 days',
      tools: [sampleBadge('Sample data')],
      body: [summaryList, split('Countries', SEARCH_CONSOLE.countries), split('Devices', SEARCH_CONSOLE.devices), note],
    }),
  );
  const connect = el('button', SMALL_BUTTON, 'Connect Bing Webmaster Tools');
  connect.type = 'button';
  connect.dataset.previewNote = 'Connecting Bing Webmaster Tools';
  const bing = emptyBody('Bing Webmaster Tools is not connected', 'Shows citations of your pages in Copilot and Bing AI answers, with a sample of the queries the AI used and the pages cited, for about 3 months. It has no clicks.');
  bing.append(connect);
  grid.append(cardFrame({ key: 'fp.bing', title: 'Bing AI Performance', meta: 'citations in Copilot and Bing AI answers', body: bing }));
  wrap.append(grid);
  body.replaceChildren(wrap);
}

// -------------------------------------------------------------------------------------------------
// Drawers: a page, and a prompt with its answer

const platformBadge = () => {
  const badge = el('span', `${NEUTRAL_BADGE} gap-1.5`);
  badge.append(engineMark(market().engine), `${market().label}, ${market().location}`);
  return badge;
};

function header({ title: text, context }) {
  ui.$('#inspector-title').textContent = text;
  ui.$('[data-inspector-badges]', inspector).replaceChildren(platformBadge());
  ui.$('[data-inspector-context]', inspector).textContent = context;
}

function addressRow(url) {
  const address = el('div', 'flex items-center gap-2 min-w-0 rounded-md border border-border-subtle bg-surface-subtle px-2 h-control-sm');
  address.append(icon('link', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 flex-1 truncate type-body text-foreground', url.replace(/^https?:\/\//, '')));
  const copy = el('button', 'size-6 shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  copy.type = 'button';
  copy.dataset.tip = 'Copy address';
  copy.setAttribute('aria-label', 'Copy address');
  copy.append(icon('copy', 'size-icon-sm'));
  copy.addEventListener('click', () => {
    navigator.clipboard?.writeText(url).then(
      () => ui.toast({ title: 'Address copied', tone: 'success' }),
      () => ui.toast({ title: 'Could not copy the address', description: 'Copy it from the field instead.', tone: 'error' }),
    );
  });
  const open = el('button', 'size-6 shrink-0 rounded-md flex items-center justify-center text-foreground-tertiary hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
  open.type = 'button';
  open.dataset.tip = 'Open the page';
  open.dataset.previewNote = 'Opening the cited page';
  open.setAttribute('aria-label', 'Open the page in a new tab');
  open.append(icon('external-link', 'size-icon-sm'));
  address.append(copy, open);
  return address;
}

function fillPage(url) {
  const page = [...ownPages(state.platform), ...otherPages(state.platform)].find((entry) => entry.id === url);
  const order = state.tab === 'pages' ? pageOrder : [];
  const at = order.indexOf(url);
  header({ title: page.path, context: `${page.owner ? 'Cited page' : 'Your page'}${at >= 0 ? ` · ${at + 1} of ${order.length}` : ''} · ${plural(page.answers, 'answer')}` });
  const ids = page.ids;
  const rows = ids.map((id) => {
    const prompt = promptsOf(state.platform).find((entry) => entry.id === id);
    const tr = el('tr', 'h-row-compact border-t border-border-subtle hover:bg-surface-hover');
    const name = el('td', 'pl-4 pr-2 min-w-0');
    const button = el('button', 'w-full min-w-0 text-left truncate text-foreground rounded-sm hover:underline focus-visible:focus-ring', prompt.q);
    button.type = 'button';
    button.dataset.tip = `${prompt.q}. Open its answer`;
    button.addEventListener('click', () => openRow('fp-prompt', id, button));
    name.append(button);
    tr.append(name, el('td', 'px-2 pr-4 num text-right text-foreground', formatInteger(prompt.v)));
    return tr;
  });
  panelOf('fp-page-prompts').replaceChildren(
    cardFrame({
      key: 'fp.page.prompts',
      title: 'Prompts whose answer cites this page',
      meta: plural(rows.length, 'prompt'),
      body: miniTable([{ label: 'Prompt' }, { label: 'AI search volume', className: 'w-40 text-right' }], rows),
      flush: true,
    }),
  );
  const summaryList = el('dl', 'grid grid-cols-3 gap-3');
  summaryList.append(kv('Answers', formatInteger(page.answers)), kv('AI search volume', formatInteger(page.volume)), kv('Last seen', dateText(page.last)));
  const together = new Map();
  ids.forEach((id) => {
    const answer = answerOf(promptsOf(state.platform).find((entry) => entry.id === id));
    new Set(answer.sources.map((source) => source.domain)).forEach((domain) => together.set(domain, (together.get(domain) ?? 0) + 1));
  });
  const pageDomain = page.domain ?? SITE;
  const list = [...together.entries()]
    .filter(([domain]) => domain !== pageDomain)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([domain, count]) => ({ label: domain, value: count, barToken: 'chart-bar-neutral' }));
  panelOf('fp-page-about').replaceChildren(
    cardFrame({ key: 'fp.page.about', title: 'This page', body: [summaryList, el('div', 'pt-3', ''), addressRow(url)] }),
    cardFrame({ key: 'fp.page.with', title: 'Cited beside it', meta: 'answers', body: list.length === 0 ? emptyBody('Cited alone', 'No other domain appears in these answers.') : rankList(list) }),
  );
}

function fillPrompt(id) {
  const prompt = promptsOf(state.platform).find((entry) => entry.id === id);
  const answer = answerOf(prompt);
  const order = state.tab === 'prompts' ? promptOrder : [];
  const at = order.indexOf(id);
  header({ title: prompt.q, context: `Prompt${at >= 0 ? ` · ${at + 1} of ${order.length}` : ''} · ${formatInteger(prompt.v)} modeled searches` });
  const summaryList = el('dl', 'grid grid-cols-3 gap-3');
  summaryList.append(kv('First seen', dateText(prompt.f)), kv('Last seen', dateText(prompt.l)), kv('Your pages', formatInteger(answer.own.length)));
  const text = el('p', 'type-prose text-foreground pt-3', prompt.a);
  const parts = [summaryList, text];
  if (prompt.fo.length > 0) {
    const queries = el('ul', 'flex flex-col gap-1 pt-3');
    prompt.fo.forEach((query) => {
      const item = el('li', 'flex items-start gap-2 type-body text-foreground-secondary');
      item.append(icon('search', 'size-icon-sm mt-0.5 shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 wrap-anywhere', query));
      queries.append(item);
    });
    parts.push(el('h3', 'type-subsection-title pt-4', 'Searches ChatGPT ran'), queries);
  }
  panelOf('fp-prompt-answer').replaceChildren(cardFrame({ key: 'fp.prompt.answer', title: 'Answer', meta: 'first lines, as recorded', body: parts }));
  const rows = answer.sources.map((source, index) => {
    const tr = el('tr', `h-row-compact border-t border-border-subtle ${source.owner === 'own' ? 'bg-primary-subtle' : ''}`);
    const rank = el('td', 'pl-4 pr-2 num text-foreground-tertiary', String(index + 1));
    const page = el('td', 'px-2 min-w-0');
    const link = el('span', 'block min-w-0 truncate text-foreground');
    link.append(el('span', 'text-foreground-tertiary', source.domain), pathOf(source.url));
    link.dataset.tip = source.title ? `${source.title} (${source.url})` : source.url;
    page.append(link);
    const owner = el('td', 'px-2 pr-4');
    owner.append(source.owner === 'own' ? el('span', 'type-body-strong text-primary-text', 'You') : ownerLabel(source.owner));
    tr.append(rank, page, owner);
    return tr;
  });
  panelOf('fp-prompt-sources').replaceChildren(
    cardFrame({ key: 'fp.prompt.sources', title: 'Sources in the answer', meta: plural(rows.length, 'page'), body: miniTable([{ label: '#', className: 'w-10' }, { label: 'Page' }, { label: 'Type', className: 'w-28' }], rows), flush: true }),
  );
}

ui.registerInspectorType('fp-page', {
  noun: 'page',
  back: 'Site footprint',
  width: 440,
  defaultTab: 'fp-page-prompts',
  has: (id) => [...ownPages(state.platform), ...otherPages(state.platform)].some((page) => page.id === id),
  fill: fillPage,
  order: () => pageOrder,
});
ui.registerInspectorType('fp-prompt', {
  noun: 'prompt',
  back: 'Site footprint',
  width: 440,
  defaultTab: 'fp-prompt-answer',
  has: (id) => promptsOf(state.platform).some((prompt) => prompt.id === id),
  fill: fillPrompt,
  order: () => promptOrder,
});

/** Fills an open drawer again after the page drew, or closes it when its record is not in this platform. */
function refreshInspector() {
  const open = ui.inspectorState();
  if (!open.open || (open.type !== 'fp-page' && open.type !== 'fp-prompt')) return;
  const present = open.type === 'fp-page' ? [...ownPages(state.platform), ...otherPages(state.platform)].some((page) => page.id === open.id) : promptsOf(state.platform).some((prompt) => prompt.id === open.id);
  if (present) (open.type === 'fp-page' ? fillPage : fillPrompt)(open.id);
  else ui.closeInspector(true);
}

// -------------------------------------------------------------------------------------------------
// Drawing

function renderTab(keepFocus = false) {
  const data = summary(state.platform);
  if (!keepFocus) disposeCharts();
  if (state.tab === 'overview') renderOverview(data);
  else if (state.tab === 'pages') renderPages(data);
  else if (state.tab === 'prompts') renderPrompts(data);
  else if (state.tab === 'competition') renderCompetition(data);
  else renderFirstParty();
  ui.syncActiveRow();
}

function render() {
  if (ui.currentRoute().view !== 'footprint') return;
  platformSelect.refresh();
  renderMarket();
  renderStrip(summary(state.platform));
  // The reports of Google and Bing are not part of the sample, so the sample's scope and measures step aside
  const firstParty = state.tab === 'first-party';
  scopeBar.hidden = firstParty;
  stripGroup.hidden = firstParty;
  sourceText.textContent = firstParty ? 'Reports from Google and Bing' : `Sample from DataForSEO, read ${FETCHED}`;
  renderTabs();
  renderTab();
  refreshInspector();
}

const tabFromRoute = (section) => (TABS.some((tab) => tab.id === section) ? section : 'overview');

window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'footprint') return;
  state.tab = tabFromRoute(event.detail.section);
  readUrl();
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'footprint') return;
  // This page's query must not follow the person to the next page
  disposeCharts();
  history.replaceState(null, '', location.pathname + location.hash);
});

if (ui.currentRoute().view === 'footprint') {
  state.tab = tabFromRoute(ui.currentRoute().section);
  readUrl();
  render();
  // Another page's script clears the shared chart registry while the modules load, so the page draws once more after them
  if (document.readyState !== 'complete') window.addEventListener('load', () => render(), { once: true });
  // A shared link restores the drawer (?inspect=fp-page:<url>, ?inspect=fp-prompt:<id>)
  const shared = new URLSearchParams(location.search).get('inspect') ?? '';
  if (shared.startsWith('fp-page:')) ui.openInspector(shared.slice('fp-page:'.length), undefined, 'fp-page');
  if (shared.startsWith('fp-prompt:')) ui.openInspector(shared.slice('fp-prompt:'.length), undefined, 'fp-prompt');
}
