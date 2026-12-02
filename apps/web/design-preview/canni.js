/* global document, window, location, history, URLSearchParams */
/**
 * The Cannibalization page of the static preview (route #/cannibalization, tab #/cannibalization/switching). One page for
 * the two ways a keyword can lose to its own site: more than one of your pages competing for it (Cannibalization), and
 * Google changing which page ranks over time (Switching). Only keywords you already track appear, so the page costs no
 * extra provider call: every daily check already keeps each of your pages in the top 100 (docs/33).
 *
 * Layout (template T2, as Citations): the scope toolbar, the MetricStrip, then one panel with the tabs, a view switch,
 * the filters and a table that scrolls inside. A row opens the right inspector (canni-inspector.js). The Switching tab
 * adds one chart, switches per week, above its table; the chart that explains a single keyword (rank by page) is in the drawer.
 *
 * Numbers come from canni-data.js. Every control writes the address, so a link reopens the same view.
 */
import { formatInteger, formatPercent, formatSignedInteger } from './vendor/format/number.js';
import { DEVICES, MIN_CHECKS, OWN_DOMAIN, PERIODS, VERDICTS, colorsOf, conflictHeadline, dateOf, isConflict, keywordRows, pageKeys, pageOf, pairRows, switchEvents, switchHeadline, weeklySwitches } from './canni-data.js';
import { GROUPS } from './kw-grouped-data.js';
import { createSelect } from './aiov-controls.js';
import { NEUTRAL_BADGE, el, icon } from './aiov-parts.js';
import { chartHost, mountChart } from './aiov-charts.js';
import { checkbox, trendIcon } from './prompts-parts.js';
import { initCannibalizationInspector, openCannibalizationKeyword, refreshCannibalizationInspector } from './canni-inspector.js';

const ui = window.PreviewUI;
const charts = window.PreviewCharts;
const view = ui.$('[data-view="cannibalization"]');

// -------------------------------------------------------------------------------------------------
// State, kept in the address

const SHOW = [
  { id: 'conflicts', label: 'Conflicts' },
  { id: 'likely', label: 'Likely' },
  { id: 'co_ranking', label: 'Co-ranking' },
  { id: 'unstable', label: 'Unstable' },
  { id: 'all', label: 'All keywords' },
];
const SWITCH_SHOW = [
  { id: 'all', label: 'All switches' },
  { id: 'revert', label: 'Flip-flops' },
  { id: 'improved', label: 'Rank improved' },
  { id: 'dropped', label: 'Rank dropped' },
  { id: 'away', label: 'Left the target' },
];
const DEFAULTS = { device: 'desktop', group: 'all', days: 30, view: 'keywords', show: 'conflicts', sw: 'all', switched: true, search: '', pair: '', sort: { key: 'status', dir: 'desc' }, pairSort: { key: 'volume', dir: 'desc' }, eventSort: { key: 'when', dir: 'desc' }, stableSort: { key: 'switches', dir: 'desc' } };
export const state = { ...DEFAULTS, tab: 'cannibalization' };
/** The scope the data module and the drawer read. */
export const scope = () => ({ device: state.device, group: state.group, days: state.days });

const GROUP_IDS = new Set(['all', ...GROUPS.map((group) => group.name)]);

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.device = DEVICES.some((device) => device.id === params.get('device')) ? params.get('device') : DEFAULTS.device;
  state.group = GROUP_IDS.has(params.get('group')) ? params.get('group') : DEFAULTS.group;
  state.days = PERIODS.some((period) => String(period.id) === params.get('days')) ? Number(params.get('days')) : DEFAULTS.days;
  state.view = ['keywords', 'pairs', 'changes'].includes(params.get('view')) ? params.get('view') : state.tab === 'switching' ? 'changes' : 'keywords';
  state.show = SHOW.some((show) => show.id === params.get('show')) ? params.get('show') : DEFAULTS.show;
  state.sw = SWITCH_SHOW.some((show) => show.id === params.get('sw')) ? params.get('sw') : DEFAULTS.sw;
  state.switched = params.get('switched') !== 'all';
  state.search = (params.get('q') ?? '').slice(0, 200);
  state.pair = params.get('pair') ?? '';
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.device !== DEFAULTS.device) params.set('device', state.device);
  if (state.group !== DEFAULTS.group) params.set('group', state.group);
  if (state.days !== DEFAULTS.days) params.set('days', String(state.days));
  if (state.tab === 'cannibalization' && state.view !== DEFAULTS.view) params.set('view', state.view);
  if (state.tab === 'switching' && state.view !== 'changes') params.set('view', state.view);
  if (state.show !== DEFAULTS.show) params.set('show', state.show);
  if (state.sw !== DEFAULTS.sw) params.set('sw', state.sw);
  if (!state.switched) params.set('switched', 'all');
  if (state.search !== '') params.set('q', state.search);
  if (state.pair !== '') params.set('pair', state.pair);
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
const plural = (n, one, many = `${one}s`) => `${formatInteger(n)} ${n === 1 ? one : many}`;
const BUTTON = 'h-control px-3 rounded-md border border-border bg-surface flex items-center gap-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const HEADER = 'sticky top-0 h-row-header border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';
const PIN = 'sticky left-0 z-(--z-pinned-cell) bg-surface group-hover:bg-surface-hover group-data-[active=true]:bg-surface-selected';
const WARNING_BADGE = 'h-badge inline-flex items-center gap-1 px-2 rounded-sm bg-warning-subtle text-warning-text type-micro whitespace-nowrap';
const SEVERITY = { likely: 4, co_ranking: 3, unstable: 2, none: 1, insufficient: 0, unranked: 0 };

/** A change of a count: neutral, because counts are not tested for detectability. Nothing when unchanged or unknown. */
function countDelta(now, before) {
  if (before === null || now === before) return null;
  const node = el('span', 'num text-foreground-secondary', formatSignedInteger(now - before));
  node.dataset.tip = `${formatInteger(before)} in the ${state.days} days before. Counts are not tested for detectability`;
  return node;
}

/**
 * A page's identity without relying on color: a letter in a box whose border has the page's color. The same letter and
 * color name the page in the history strip, the chart and the drawer.
 */
export function pageMark(letter, token) {
  const mark = el('span', 'inline-flex size-5 shrink-0 items-center justify-center rounded-sm border-2 type-label text-foreground', letter);
  mark.style.borderColor = `var(--${token})`;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

/** One page of the site: its letter mark and its short name; the path is in the tooltip and in the list the cell opens. */
export function pageChip(id, key, { strong = false, className = '' } = {}) {
  const page = pageOf(id);
  const chip = el('span', `inline-flex min-w-0 items-center gap-1.5 ${className}`);
  chip.append(pageMark(key.letter, key.token), el('span', 'sr-only', `Page ${key.letter}: `), el('span', `truncate ${strong ? 'type-body-strong text-foreground' : 'text-foreground-secondary'}`, page.short));
  chip.dataset.tip = `${page.title} (${OWN_DOMAIN}${page.path})`;
  return chip;
}

/**
 * The status of a keyword as a badge: the warning tone only for likely cannibalization. `compact` is the short word for a
 * table cell ("Likely"); the full name stays in the tooltip and is what a screen reader says.
 */
export function verdictBadge(verdict, { compact = false } = {}) {
  const info = VERDICTS[verdict];
  const badge = el('span', verdict === 'likely' ? WARNING_BADGE : `${NEUTRAL_BADGE} ${verdict === 'insufficient' || verdict === 'unranked' ? 'text-foreground-tertiary' : ''}`);
  if (verdict === 'likely') badge.append(icon('triangle-alert', 'size-icon-sm'));
  if (compact) {
    const visible = el('span', '', info.short);
    visible.setAttribute('aria-hidden', 'true');
    badge.append(visible, el('span', 'sr-only', info.label));
  } else badge.append(el('span', '', info.label));
  badge.dataset.tip = compact ? `${info.label}. ${info.what}` : info.what;
  return badge;
}

/**
 * The page that ranked on each check of the period, one cell per check in the color of that page: switches are the color
 * changes. A hollow cell is a check whose result address was hidden, a faint one a check with no rank.
 */
export function historyStrip(now, { height = 16, label } = {}) {
  const colors = colorsOf(now);
  const keys = pageKeys(now);
  const counts = new Map();
  now.strip.forEach((cell) => cell.kind === 'page' && counts.set(cell.page, (counts.get(cell.page) ?? 0) + 1));
  const summary = [...keys.keys()].filter((id) => counts.has(id)).map((id) => `${keys.get(id).letter} ${pageOf(id).short} ${counts.get(id)}`).join(', ');
  const text = label ?? `Ranking page on each of the last ${now.strip.length} checks: ${summary}. ${plural(now.events.length, 'switch', 'switches')}`;
  const strip = el('span', 'flex w-full items-stretch gap-px');
  strip.style.height = `${height}px`;
  strip.setAttribute('role', 'img');
  strip.setAttribute('aria-label', text);
  strip.dataset.tip = text;
  now.strip.forEach((cell) => {
    const part = el('span', 'min-w-px flex-1 rounded-[1px]');
    if (cell.kind === 'page') part.style.background = `var(--${colors.get(cell.page)})`;
    else if (cell.kind === 'unreadable') part.classList.add('border', 'border-border-strong');
    else part.classList.add('bg-surface-subtle');
    strip.append(part);
  });
  return strip;
}

// -------------------------------------------------------------------------------------------------
// Toolbar: the scope on the left, Export on the right

const title = el('h1', 'sr-only', 'Cannibalization');
const deviceSelect = createSelect({ name: 'Device', options: DEVICES.map((device) => ({ id: device.id, label: device.label })), get: () => state.device, set: (id) => set({ device: id }), width: 'min-w-44', triggerWidth: 'sm:w-44' });
const groupSelect = createSelect({ name: 'Group', options: [{ id: 'all', label: 'All groups' }, ...GROUPS.map((group) => ({ id: group.name, label: group.name }))], get: () => state.group, set: (id) => set({ group: id }), width: 'min-w-60', triggerWidth: 'sm:w-56' });
const periodSelect = createSelect({ name: 'Period', options: PERIODS.map((period) => ({ id: String(period.id), label: period.label, note: `${dateOf(90 - period.id)} to ${dateOf(89)}` })), get: () => String(state.days), set: (id) => set({ days: Number(id) }), width: 'min-w-56', triggerWidth: 'sm:w-48' });

const reset = el('button', 'size-control shrink-0 rounded-md flex items-center justify-center text-foreground-secondary hover:bg-surface-hover hover:text-foreground');
reset.type = 'button';
reset.dataset.tip = 'Reset scope';
reset.setAttribute('aria-label', 'Reset scope');
reset.append(icon('undo-2', 'size-icon'));
reset.addEventListener('click', () => set({ device: DEFAULTS.device, group: DEFAULTS.group, days: DEFAULTS.days }));
const isDefaultScope = () => state.device === DEFAULTS.device && state.group === DEFAULTS.group && state.days === DEFAULTS.days;

const scopeBar = el('div', 'grid grid-cols-2 gap-2 w-full lg:w-auto lg:flex lg:flex-wrap lg:items-center');
scopeBar.setAttribute('role', 'group');
scopeBar.setAttribute('aria-label', 'Scope');
scopeBar.append(deviceSelect.trigger, groupSelect.trigger, periodSelect.trigger, reset);

const exportButton = el('button', BUTTON);
exportButton.type = 'button';
exportButton.dataset.previewNote = 'Exporting this table';
exportButton.append(icon('download', 'size-icon-sm'), el('span', '', 'Export'));
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Scope and actions');
const right = el('div', 'flex items-center gap-x-4 min-w-0 xl:ml-auto');
right.append(exportButton);
toolbar.append(title, scopeBar, right);

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures on one line each, the figure at the right, the definition in the tooltip

const strip = el('dl', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
const stripGroup = el('div', '@container');
stripGroup.setAttribute('role', 'group');
stripGroup.setAttribute('aria-label', 'Measures');
stripGroup.append(strip);

function stripItem({ label, value, delta, what, how }) {
  const item = el('div', 'flex h-control min-w-0 items-center gap-2 bg-surface px-3');
  const dt = el('dt', 'min-w-0 flex-1 truncate type-meta text-foreground-secondary', label);
  const dd = el('dd', 'flex shrink-0 items-center gap-1.5 rounded-sm outline-none focus-visible:focus-ring-inset');
  dd.append(el('span', `num type-body-strong ${value === 'n/a' ? 'text-foreground-tertiary' : 'text-foreground'}`, value));
  if (delta) {
    delta.classList.add('shrink-0', 'type-body-strong');
    dd.append(delta);
  }
  const hint = `${what} ${how}`;
  dd.tabIndex = 0;
  dd.dataset.tip = hint;
  dd.setAttribute('aria-label', `${label}: ${value}. ${hint}`);
  item.dataset.tip = hint;
  item.append(dt, dd);
  return item;
}

const ofRanked = (n, ranked) => `${formatInteger(n)} of ${formatInteger(ranked)}`;

function renderCannibalizationStrip(headline) {
  const { ranked } = headline;
  const days = state.days;
  strip.replaceChildren(
    stripItem({ label: 'Keywords with a conflict', value: formatInteger(headline.conflicts.value), delta: countDelta(headline.conflicts.value, headline.conflicts.before), what: `${ofRanked(headline.conflicts.value, ranked)} ranked keywords have a conflict.`, how: 'Likely cannibalization, co-ranking and unstable page together. A keyword with fewer than 10 ranked checks in the period is not judged.' }),
    stripItem({ label: 'Likely cannibalization', value: formatInteger(headline.likely.value), delta: countDelta(headline.likely.value, headline.likely.before), what: VERDICTS.likely.what, how: 'Evidence of competition, not proof of cause. The rules and their thresholds are in the detector (cannibalization_v1).' }),
    stripItem({ label: 'Co-ranking', value: formatInteger(headline.co.value), delta: countDelta(headline.co.value, headline.co.before), what: VERDICTS.co_ranking.what, how: 'Two pages in the top 20 on the same check. A page nested under another result does not count.' }),
    stripItem({ label: 'Unstable page', value: formatInteger(headline.unstable.value), delta: countDelta(headline.unstable.value, headline.unstable.before), what: VERDICTS.unstable.what, how: 'The ranking page changed on at least 2 of every 10 checks, and the rank did not get worse.' }),
    stripItem({ label: 'Search volume at risk', value: formatInteger(headline.volume.value), what: `Monthly searches of the ${plural(headline.volume.keywords, 'keyword')} with likely cannibalization.`, how: 'The sum of the keyword volumes (provider values). It sizes the problem and does not estimate lost clicks.' }),
    stripItem({ label: 'Typical rank gap', value: headline.penalty.value === null ? 'n/a' : `${formatInteger(headline.penalty.value)} places`, what: 'How many places lower a keyword ranks, in the middle of the likely cases, when another page is the ranking page.', how: `Median over ${plural(headline.penalty.keywords, 'keyword')} with likely cannibalization, in the last ${days} days.` }),
  );
}

function renderSwitchingStrip(headline) {
  const days = state.days;
  strip.replaceChildren(
    stripItem({ label: 'Confirmed switches', value: formatInteger(headline.switches.value), delta: countDelta(headline.switches.value, headline.switches.before), what: 'Times the ranking page changed and stayed changed.', how: `A switch counts when the new page is the ranking page on the next readable check too. ${plural(headline.flickers, 'one-check change')} in the last ${days} days ${headline.flickers === 1 ? 'was' : 'were'} not counted.` }),
    stripItem({ label: 'Keywords that switched', value: formatInteger(headline.keywords), what: `${ofRanked(headline.keywords, headline.ranked)} ranked keywords switched page at least once.`, how: 'Ranked keywords have at least 10 ranked checks in the period.' }),
    stripItem({ label: 'Flip-flop keywords', value: formatInteger(headline.flopKeywords), what: 'Keywords where a page took over and the page it replaced came back.', how: 'The page returns within 14 days. The first move shows as Moved until the page returns.' }),
    stripItem({ label: 'Left the target page', value: formatInteger(headline.away), what: 'Switches away from the page you set as the keyword’s target.', how: 'Only keywords with a target page count.' }),
    stripItem({ label: 'Rank improved after', value: formatInteger(headline.improved), what: 'Switches after which the keyword ranked better than before.', how: 'Compares the rank on the last check before the switch with the first check after.' }),
    stripItem({ label: 'Rank dropped after', value: formatInteger(headline.dropped), what: 'Switches after which the keyword ranked worse than before.', how: 'Compares the rank on the last check before the switch with the first check after.' }),
  );
}

// -------------------------------------------------------------------------------------------------
// Tabs, in the route; they sit at the start of the panel's toolbar

const tabs = el('div', 'inline-flex shrink-0');
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Cannibalization views');
const tabLinks = {
  cannibalization: Object.assign(el('a', ''), { href: '#/cannibalization' }),
  switching: Object.assign(el('a', ''), { href: '#/cannibalization/switching' }),
};
tabs.append(tabLinks.cannibalization, tabLinks.switching);

function renderTabs(counts) {
  Object.entries(tabLinks).forEach(([key, link], index) => {
    const on = state.tab === key;
    link.className = `inline-flex h-control-sm shrink-0 items-center justify-center gap-1.5 border px-2.5 select-none focus-visible:relative focus-visible:focus-ring-inset ${index === 0 ? 'rounded-l-md' : '-ml-px rounded-r-md'} ${on ? 'border-primary bg-primary-subtle text-primary-text type-body-strong' : 'border-border bg-surface text-foreground-secondary type-body hover:bg-surface-hover hover:text-foreground'}`;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    link.replaceChildren(el('span', '', key === 'cannibalization' ? 'Cannibalization' : 'Switching'));
    const badge = el('span', 'inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-neutral-subtle px-1 type-label num text-neutral-text', formatInteger(counts[key]));
    badge.setAttribute('aria-hidden', 'true');
    link.append(badge, el('span', 'sr-only', `, ${plural(counts[key], key === 'cannibalization' ? 'keyword' : 'switch', key === 'cannibalization' ? 'keywords' : 'switches')}`));
  });
}

// -------------------------------------------------------------------------------------------------
// The panel: toolbar, optional chart, table, empty state, footer

const panel = el('section', 'flex min-h-96 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface');
const panelBar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
search.type = 'search';
search.maxLength = 200;
search.setAttribute('aria-label', 'Search in table');
search.setAttribute('aria-keyshortcuts', '/');
searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
search.addEventListener('input', () => set({ search: search.value.trim() }));
const clearSearch = () => {
  search.value = '';
  set({ search: '' });
};
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || search.offsetParent === null) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  event.preventDefault();
  search.focus();
});
const barControls = el('div', 'flex flex-wrap items-center gap-3');
const barRight = el('div', 'ml-auto flex items-center gap-3');
const barDivider = el('span', 'hidden h-5 border-l border-border md:block');
barDivider.setAttribute('aria-hidden', 'true');
panelBar.append(tabs, barDivider, searchWrap, barControls, barRight);

const chartSlot = el('div', 'hidden shrink-0 border-b border-border-subtle');
const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
const table = el('table', 'table-fixed border-separate border-spacing-0 type-table');
table.dataset.selectable = '';
const colgroup = el('colgroup');
const thead = el('thead');
const tbody = el('tbody');
table.append(colgroup, thead, tbody);
const empty = el('div', 'hidden flex-col items-center gap-2 px-4 py-12 text-center');
scroller.append(table, empty);
const footer = el('div', 'flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3');
const footText = el('span', 'type-meta num');
const updated = el('span', 'ml-auto type-meta whitespace-nowrap', `Updated ${dateOf(89)} · daily checks`);
footer.append(footText, updated);
panel.append(panelBar, chartSlot, scroller, footer);
view.replaceChildren(toolbar, stripGroup, panel);

const headerLayer = (className) => (className.includes('left-0') ? 'z-(--z-sticky)' : 'z-(--z-table-header)');

function sortHeader(label, key, sort, onSort, { tip, className = '' } = {}) {
  const th = el('th', `${HEADER} ${headerLayer(className)} ${className}`);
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
  const th = el('th', `${HEADER} ${headerLayer(className)} ${className}`);
  th.scope = 'col';
  if (tip) th.dataset.tip = tip;
  th.append(el('span', 'truncate type-table-header', label));
  return th;
}

// Column widths. Each table has one flexible column that takes what the others leave; the rest have a default, a
// least width and a widest, and are set by dragging the right edge of the header, by the arrow keys on that edge (16 px,
// 48 with Shift), or back to the default by double click or Enter (12-tables section 9). Widths are kept per table.
const WIDTHS_KEY = 'preview.canni.widths';
const STEP = 16;
let saved = new Map();
try {
  saved = new Map(Object.entries(JSON.parse(window.localStorage.getItem(WIDTHS_KEY) ?? '{}')));
} catch {
  saved = new Map();
}
let activeColumns = [];
const widthOf = (spec) => saved.get(spec.id) ?? spec.width;
const maxOf = (spec) => spec.max ?? Math.min(Math.max(spec.width * 2, 360), 560);

function persist() {
  try {
    window.localStorage.setItem(WIDTHS_KEY, JSON.stringify(Object.fromEntries(saved)));
  } catch {
    // a full or blocked store only loses the saved widths
  }
}

function fitTable() {
  table.style.minWidth = `${activeColumns.reduce((total, spec) => total + (spec.flex ? spec.min : widthOf(spec)), 0)}px`;
}

function setColumns(tableId, specs) {
  activeColumns = specs.map((spec) => ({ ...spec, id: `${tableId}:${spec.key}` }));
  colgroup.replaceChildren(
    ...activeColumns.map((spec) => {
      const col = el('col');
      spec.col = col;
      if (!spec.flex) col.style.width = `${widthOf(spec)}px`;
      return col;
    }),
  );
  table.style.width = '100%';
  fitTable();
}

/** The drag and keyboard handle on the right edge of one header cell: a vertical separator, as the table rules say. */
function resizer(spec) {
  const handle = el('div', 'absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-border active:bg-primary focus-visible:bg-primary');
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', `Resize ${spec.label} column`);
  handle.tabIndex = 0;
  const sync = () => {
    handle.setAttribute('aria-valuemin', String(spec.min));
    handle.setAttribute('aria-valuemax', String(maxOf(spec)));
    handle.setAttribute('aria-valuenow', String(widthOf(spec)));
    handle.setAttribute('aria-valuetext', `${widthOf(spec)} pixels wide`);
  };
  const apply = (width) => {
    const next = Math.min(Math.max(spec.min, Math.round(width)), maxOf(spec));
    if (next === spec.width) saved.delete(spec.id);
    else saved.set(spec.id, next);
    spec.col.style.width = `${next}px`;
    fitTable();
    persist();
    sync();
  };
  let drag = null;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, width: widthOf(spec) };
  });
  handle.addEventListener('pointermove', (event) => {
    if (drag) apply(drag.width + event.clientX - drag.x);
  });
  const end = () => {
    drag = null;
    renderWidthsReset();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('click', (event) => event.stopPropagation());
  handle.addEventListener('dblclick', () => {
    apply(spec.width);
    renderWidthsReset();
  });
  handle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? STEP * 3 : STEP;
    const next = { ArrowLeft: widthOf(spec) - step, ArrowRight: widthOf(spec) + step, Home: spec.min, End: maxOf(spec) }[event.key];
    if (event.key === 'Enter') apply(spec.width);
    else if (next !== undefined) apply(next);
    else return;
    event.preventDefault();
    event.stopPropagation();
    renderWidthsReset();
  });
  sync();
  return handle;
}

/** Adds a handle to every header cell that has a width of its own, and names each cell by its label alone. */
function addResizers(headRow) {
  [...headRow.children].forEach((th, index) => {
    const spec = activeColumns[index];
    th.setAttribute('aria-label', spec.label);
    if (!spec.flex) th.append(resizer(spec));
  });
}

const widthsReset = el('button', 'h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body text-foreground hover:bg-surface-hover focus-visible:focus-ring');
widthsReset.type = 'button';
widthsReset.append(icon('undo-2', 'size-icon-sm'), el('span', '', 'Reset column widths'));
widthsReset.addEventListener('click', () => {
  activeColumns.forEach((spec) => {
    saved.delete(spec.id);
    if (!spec.flex) spec.col.style.width = `${spec.width}px`;
  });
  fitTable();
  persist();
  render();
});

/** Shown only while a column of the table in view has a width other than its default. */
function renderWidthsReset() {
  widthsReset.remove();
  if (activeColumns.some((spec) => !spec.flex && saved.has(spec.id))) barRight.append(widthsReset);
}

function showEmpty(heading, text, action) {
  table.classList.toggle('hidden', heading !== null);
  empty.classList.toggle('hidden', heading === null);
  empty.classList.toggle('flex', heading !== null);
  if (heading === null) return;
  const children = [el('p', 'type-subsection-title', heading), el('p', 'max-w-reading type-meta', text)];
  if (action) {
    const button = el('button', 'mt-2 h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring', action.label);
    button.type = 'button';
    button.addEventListener('click', action.run);
    children.push(button);
  }
  empty.replaceChildren(...children);
}

function rowShell(id, open, label) {
  const row = el('tr', 'group h-row cursor-pointer bg-surface hover:bg-surface-hover data-[active=true]:bg-surface-selected');
  row.dataset.id = id;
  row.addEventListener('click', (event) => {
    if (event.target.closest('[data-cell-action]')) return;
    open(row);
  });
  const button = el('button', 'min-w-0 max-w-full text-left rounded-sm outline-none focus-visible:focus-ring flex items-center gap-2');
  button.type = 'button';
  button.setAttribute('aria-label', `Open ${label}`);
  return { row, button };
}

/** A keyword cell: the text, and a target mark when the ranking page is not the page set for it. */
function keywordCell(row, button) {
  const text = el('span', 'truncate text-foreground', row.keyword);
  button.append(text);
  button.dataset.tip = row.keyword;
  if (row.onTarget === false) {
    const mark = el('span', 'inline-flex shrink-0 text-warning-text');
    mark.append(icon('target', 'size-icon-sm'), el('span', 'sr-only', 'Not the target page'));
    mark.dataset.tip = `Ranks with ${pageOf(row.now.current).path}. The target page is ${pageOf(row.target).path}`;
    button.append(mark);
  }
  const first = el('td', `${CELL} ${PIN}`);
  first.append(button);
  return first;
}

function sorted(list, sort, value, tie) {
  return list.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (sort.dir === 'asc' ? order : -order) || tie(a, b);
  });
}

/** A group of toggle buttons (one pressed), each with its count, as the Citations filters. */
function pills(label, options, current, onPick, counts) {
  const group = el('div', 'inline-flex max-w-full overflow-x-auto rounded-md border border-border bg-surface p-0.5');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  options.forEach((option) => {
    const pressed = current === option.id;
    const button = el('button', `h-6 px-2 shrink-0 rounded-sm flex items-center gap-1.5 whitespace-nowrap ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'} focus-visible:focus-ring`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.append(el('span', '', option.label));
    if (counts) button.append(el('span', 'num type-meta', formatInteger(counts[option.id] ?? 0)));
    button.addEventListener('click', () => onPick(option.id));
    group.append(button);
  });
  return group;
}

// -------------------------------------------------------------------------------------------------
// Cannibalization: by keyword

let order = [];

const pagesPopover = el('div', 'hidden fixed z-(--z-dropdown) w-96 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-surface-elevated shadow-popover');
pagesPopover.setAttribute('role', 'dialog');
document.body.append(pagesPopover);

/** Every page that ranked for the keyword, as a list a keyboard and a screen reader reach: name, address, and the numbers. */
function openPagesPopover(row, trigger) {
  if (!pagesPopover.classList.contains('hidden') && pagesPopover.dataset.for === row.id) return ui.closePopup();
  pagesPopover.dataset.for = row.id;
  pagesPopover.setAttribute('aria-label', `Pages for ${row.keyword}`);
  const keys = pageKeys(row.now);
  const head = el('div', 'px-3 pt-3 pb-2 border-b border-border-subtle');
  head.append(el('p', 'type-subsection-title', 'Pages that rank for this keyword'), el('p', 'type-meta', `${row.keyword} · ${row.device === 'desktop' ? 'Desktop' : 'Mobile'} · last ${state.days} days`));
  const list = el('ul', 'max-h-80 overflow-y-auto py-1');
  [...keys.keys()].forEach((id) => {
    const entry = row.now.pages.find((item) => item.page === id);
    const page = pageOf(id);
    const item = el('li', 'grid grid-cols-[20px_minmax(0,1fr)] gap-x-2 px-3 py-2');
    const body = el('div', 'flex min-w-0 flex-col gap-0.5');
    const name = el('span', 'flex flex-wrap items-center gap-x-2 gap-y-1');
    name.append(el('span', 'type-body-strong text-foreground', page.short));
    if (id === row.now.primary) name.append(el('span', NEUTRAL_BADGE, 'Best page'));
    if (id === row.target) {
      const target = el('span', `${NEUTRAL_BADGE} gap-1`);
      target.append(icon('target', 'size-icon-sm'), el('span', '', 'Target page'));
      name.append(target);
    }
    if (row.now.groupedPages.includes(id)) name.append(el('span', NEUTRAL_BADGE, 'Sub-result'));
    const link = el('a', 'inline-flex items-start gap-1 type-meta text-link hover:underline break-all focus-visible:focus-ring rounded-sm');
    link.href = `https://${OWN_DOMAIN}${page.path}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${page.path}, opens the page in a new tab`);
    link.append(el('span', '', page.path), icon('external-link', 'size-icon-xs mt-0.5 shrink-0'));
    const numbers = `Ranked on ${pct0(entry.share)} of checks · ranking page on ${formatInteger(entry.best)} · median rank ${entry.median === null ? 'n/a' : formatInteger(entry.median)}`;
    body.append(name, link, el('span', 'type-meta num', numbers));
    item.append(pageMark(keys.get(id).letter, keys.get(id).token), body);
    list.append(item);
  });
  const foot = el('div', 'px-3 py-2 border-t border-border-subtle');
  const open = el('button', 'type-body text-link hover:underline rounded-sm focus-visible:focus-ring', 'Open the evidence for this keyword');
  open.type = 'button';
  open.addEventListener('click', () => {
    ui.closePopup();
    openCannibalizationKeyword(row.id, trigger.closest('tr'), 'canni-pages');
  });
  foot.append(open);
  pagesPopover.replaceChildren(head, list, foot);
  ui.openPopup(pagesPopover, trigger, { align: 'start', focus: list.querySelector('a') ?? open });
}

const measureContext = document.createElement('canvas').getContext('2d');
/** The width of a text in the table's type, for sizing a column to its content. */
function textWidth(text, weight = 400) {
  measureContext.font = `${weight} 13px Geist, system-ui, sans-serif`;
  return measureContext.measureText(text).width;
}

/** The room the Pages cell needs for its two chips and the "+N", over every keyword in scope, so it does not move with the filters. */
function pagesAutoWidth(rows) {
  const need = rows.map((row) => {
    const shown = [...pageKeys(row.now).keys()].filter((id) => row.now.pages.find((entry) => entry.page === id).ranked >= 3);
    return shown.slice(0, 2).reduce((total, id, index) => total + 26 + textWidth(pageOf(id).short, index === 0 ? 600 : 400), 0) + (shown.length > 1 ? 12 : 0) + (shown.length > 2 ? 34 : 0);
  });
  // 24 px of cell padding, 4 for the button, 26 for the chevron
  return Math.min(380, Math.max(176, Math.ceil(Math.max(0, ...need) + 54)));
}

function pagesCell(row) {
  const td = el('td', CELL);
  const keys = pageKeys(row.now);
  const shown = [...keys.keys()].filter((id) => row.now.pages.find((entry) => entry.page === id).ranked >= 3);
  if (shown.length === 0) {
    td.append(el('span', 'text-foreground-tertiary', 'n/a'));
    return td;
  }
  const button = el('button', 'flex w-full min-w-0 items-center gap-2 rounded-sm px-1 -mx-1 py-1 text-left hover:bg-surface-hover focus-visible:focus-ring');
  button.type = 'button';
  button.dataset.cellAction = '';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', `Pages for ${row.keyword}: ${shown.map((id) => `page ${keys.get(id).letter}, ${pageOf(id).short}`).join('; ')}. Show the list with addresses and numbers`);
  const line = el('span', 'flex min-w-0 items-center gap-3');
  line.append(pageChip(shown[0], keys.get(shown[0]), { strong: true, className: 'shrink min-w-0' }));
  if (shown[1]) line.append(pageChip(shown[1], keys.get(shown[1]), { className: 'shrink min-w-0' }));
  if (shown.length > 2) line.append(el('span', `${NEUTRAL_BADGE} shrink-0`, `+${shown.length - 2}`));
  button.append(line, icon('chevron-down', 'size-icon-sm ml-auto shrink-0 text-foreground-tertiary'));
  button.addEventListener('click', () => openPagesPopover(row, button));
  td.append(button);
  return td;
}

function renderKeywords(rows) {
  const needle = state.search.toLowerCase();
  const pair = state.pair === '' ? null : state.pair.split('|');
  const visible = rows.filter((row) => {
    if (needle !== '' && !row.keyword.toLowerCase().includes(needle)) return false;
    if (pair && !pair.every((id) => row.now.pages.some((entry) => entry.page === id && entry.ranked >= 3))) return false;
    if (state.show === 'all') return row.now.verdict !== 'unranked';
    if (state.show === 'conflicts') return isConflict(row);
    return row.now.verdict === state.show;
  });
  const sort = state.sort;
  const value = {
    keyword: (row) => row.keyword,
    status: (row) => SEVERITY[row.now.verdict] * 1e7 + row.volume,
    rank: (row) => row.now.currentRank ?? 1000,
    gap: (row) => row.now.penalty,
    switches: (row) => row.now.events.length,
    together: (row) => row.now.coRate,
    volume: (row) => row.volume,
  }[sort.key];
  sorted(visible, sort, value, (a, b) => b.volume - a.volume || a.keyword.localeCompare(b.keyword));
  order = visible.map((row) => row.id);

  setColumns('keywords', [
    { key: 'keyword', label: 'Keyword', width: 216, min: 140 },
    { key: 'status', label: 'Status', width: 112, min: 88 },
    { key: 'pages', label: 'Pages', width: pagesAutoWidth(rows), min: 176 },
    { key: 'rank', label: 'Rank', width: 64, min: 56 },
    { key: 'gap', label: 'Rank gap', width: 84, min: 72 },
    { key: 'switches', label: 'Switches', width: 84, min: 76 },
    { key: 'together', label: 'Together', width: 84, min: 76 },
    { key: 'volume', label: 'Volume', width: 76, min: 68 },
    { key: 'history', label: 'Ranking page', flex: true, min: 132 },
  ]);
  const onSort = (next) => set({ sort: next });
  const headRow = el('tr');
  headRow.append(
    sortHeader('Keyword', 'keyword', sort, onSort, { className: 'left-0' }),
    sortHeader('Status', 'status', sort, onSort, { tip: 'The class of the detector: likely cannibalization, co-ranking, unstable page, or none' }),
    plainHeader('Pages', { tip: 'Your pages that rank for the keyword, the page to compare with first. Colors match the history and the drawer' }),
    sortHeader('Rank', 'rank', sort, onSort, { tip: `Best rank of your pages on the last check, ${state.device}` }),
    sortHeader('Rank gap', 'gap', sort, onSort, { tip: 'Places lower the keyword ranks when another page, not the page to compare with, is the ranking page' }),
    sortHeader('Switches', 'switches', sort, onSort, { tip: 'Times the ranking page changed and stayed changed in the period' }),
    sortHeader('Together', 'together', sort, onSort, { tip: 'Share of checks with two of your pages in the top 20' }),
    sortHeader('Volume', 'volume', sort, onSort, { tip: 'Monthly searches, provider value' }),
    plainHeader('Ranking page', { tip: `Which page ranked on each check of the last ${state.days} days, one cell per check. A color change is a switch` }),
  );
  thead.replaceChildren(headRow);
  addResizers(headRow);

  tbody.replaceChildren(
    ...visible.map((row) => {
      const { row: tr, button } = rowShell(row.id, (opener) => openCannibalizationKeyword(row.id, opener), row.keyword);
      const first = keywordCell(row, button);
      const status = el('td', CELL);
      status.append(verdictBadge(row.now.verdict, { compact: true }));
      const rank = el('td', `${CELL} num text-foreground`, row.now.currentRank === null ? 'n/a' : formatInteger(row.now.currentRank));
      const gap = el('td', `${CELL} num ${row.now.penalty >= 3 ? 'text-warning-text' : 'text-foreground-tertiary'}`, row.now.penalty > 0 ? `+${formatInteger(row.now.penalty)}` : 'n/a');
      if (row.now.penalty > 0) gap.dataset.tip = `${formatInteger(row.now.penalty)} places lower when another page ranks`;
      const switches = el('td', `${CELL} num text-foreground`, formatInteger(row.now.events.length));
      const together = el('td', `${CELL} num ${row.now.coRate > 0 ? 'text-foreground' : 'text-foreground-tertiary'}`, row.now.coRate > 0 ? pct0(row.now.coRate) : 'n/a');
      const volume = el('td', `${CELL} num text-foreground-secondary`, formatInteger(row.volume));
      const history = el('td', CELL);
      history.append(historyStrip(row.now));
      tr.append(first, status, pagesCell(row), rank, gap, switches, together, volume, history);
      return tr;
    }),
  );

  const counts = { conflicts: rows.filter(isConflict).length, all: rows.filter((row) => row.now.verdict !== 'unranked').length };
  ['likely', 'co_ranking', 'unstable'].forEach((id) => (counts[id] = rows.filter((row) => row.now.verdict === id).length));
  barControls.replaceChildren(viewSwitch(), pills('Show', SHOW, state.show, (id) => set({ show: id }), counts));
  const pairChip = pair ? pairFilterChip(pair) : null;
  barRight.replaceChildren(...(pairChip ? [pairChip] : []));
  search.placeholder = 'Search keywords';
  const early = rows.filter((row) => row.now.verdict === 'insufficient').length;
  footText.textContent = `${plural(visible.length, 'keyword')}${early > 0 ? ` · ${plural(early, 'keyword')} too early to judge (fewer than ${MIN_CHECKS} ranked checks)` : ''}`;

  if (visible.length === 0 && state.search === '' && !pair && state.show !== 'all') showEmpty('No conflicts in this scope', `No keyword in the last ${state.days} days has two of your pages competing. Choose a longer period, or look at all keywords.`, { label: 'Show all keywords', run: () => set({ show: 'all' }) });
  else if (visible.length === 0) showEmpty('No keywords match', pair ? 'No keyword has both pages of this pair in the top 100.' : `No keyword contains "${state.search}".`, { label: pair ? 'Clear the page filter' : 'Clear search', run: () => (pair ? set({ pair: '' }) : clearSearch()) });
  else showEmpty(null);
}

function viewSwitch() {
  const options = [
    { id: 'keywords', label: 'By keyword' },
    { id: 'pairs', label: 'By page pair' },
  ];
  return pills('Table', options, state.view, (id) => set({ view: id, pair: '' }));
}

function pairFilterChip(pair) {
  const chip = el('span', `${NEUTRAL_BADGE} gap-1.5 pr-1`);
  chip.append(el('span', '', `${pageOf(pair[0]).path} and ${pageOf(pair[1]).path}`));
  const clear = el('button', 'size-4 rounded-sm flex items-center justify-center text-foreground-secondary hover:bg-surface-hover focus-visible:focus-ring');
  clear.type = 'button';
  clear.setAttribute('aria-label', 'Clear the page filter');
  clear.append(icon('x', 'size-icon-sm'));
  clear.addEventListener('click', () => set({ pair: '' }));
  chip.append(clear);
  return chip;
}

// -------------------------------------------------------------------------------------------------
// Cannibalization: by page pair

function renderPairs(rows) {
  const needle = state.search.toLowerCase();
  const all = pairRows(rows);
  const visible = all.filter((pair) => needle === '' || [pair.a, pair.b].some((id) => pageOf(id).path.toLowerCase().includes(needle) || pageOf(id).title.toLowerCase().includes(needle)));
  const sort = state.pairSort;
  const value = { pages: (pair) => pageOf(pair.a).path, keywords: (pair) => pair.keywords.length, volume: (pair) => pair.volume, likely: (pair) => pair.likely, overlap: (pair) => pair.overlap }[sort.key];
  sorted(visible, sort, value, (a, b) => b.volume - a.volume || a.id.localeCompare(b.id));
  order = [];

  setColumns('pairs', [
    { key: 'pages', label: 'Pages', width: 300, min: 200 },
    { key: 'keywords', label: 'Keywords', width: 92, min: 76 },
    { key: 'volume', label: 'Volume', width: 92, min: 68 },
    { key: 'likely', label: 'Likely', width: 84, min: 64 },
    { key: 'lead', label: 'Which page ranks better', flex: true, min: 200 },
    { key: 'overlap', label: 'Title overlap', width: 112, min: 96 },
  ]);
  const onSort = (next) => set({ pairSort: next });
  const headRow = el('tr');
  headRow.append(
    sortHeader('Pages', 'pages', sort, onSort, { className: 'left-0' }),
    sortHeader('Keywords', 'keywords', sort, onSort, { tip: 'Keywords with a conflict where both pages rank in the top 100' }),
    sortHeader('Volume', 'volume', sort, onSort, { tip: 'Monthly searches of those keywords' }),
    sortHeader('Likely', 'likely', sort, onSort, { tip: 'How many of the keywords are likely cannibalization' }),
    plainHeader('Which page ranks better', { tip: 'On how many of the keywords each page has the better median rank' }),
    sortHeader('Title overlap', 'overlap', sort, onSort, { tip: 'Share of title words the two pages have in common. A hint that the pages answer the same question, not a verdict' }),
  );
  thead.replaceChildren(headRow);
  addResizers(headRow);

  tbody.replaceChildren(
    ...visible.map((pair) => {
      const { row: tr, button } = rowShell(pair.id, () => set({ view: 'keywords', show: 'all', pair: pair.id }), `${pageOf(pair.a).path} and ${pageOf(pair.b).path}`);
      const stack = el('span', 'flex min-w-0 flex-col gap-0.5 py-1');
      stack.append(pageChip(pair.a, { letter: 'A', token: 'chart-1' }, { strong: true }), pageChip(pair.b, { letter: 'B', token: 'chart-2' }));
      button.append(stack);
      const first = el('td', `${CELL} ${PIN}`);
      first.append(button);
      const likely = el('td', `${CELL} num ${pair.likely > 0 ? 'text-warning-text' : 'text-foreground-tertiary'}`, formatInteger(pair.likely));
      const lead = el('td', CELL);
      const bar = el('span', 'flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle');
      const total = pair.aLeads + pair.bLeads;
      [[pair.aLeads, 'chart-1'], [pair.bLeads, 'chart-2']].forEach(([count, token]) => {
        const part = el('span', 'h-full');
        part.style.width = `${(count / total) * 100}%`;
        part.style.background = `var(--${token})`;
        bar.append(part);
      });
      const text = el('span', 'mt-1 flex type-meta num');
      [[pair.aLeads, 'chart-1', 'A'], [pair.bLeads, 'chart-2', 'B']].forEach(([count, token, letter], index) => {
        const side = el('span', `inline-flex items-center gap-1 ${index === 1 ? 'ml-auto' : ''}`);
        side.append(pageMark(letter, token), el('span', '', formatInteger(count)), el('span', 'sr-only', ` keywords where page ${letter} ranks better`));
        text.append(side);
      });
      lead.append(bar, text);
      lead.dataset.tip = `${pageOf(pair.a).path} ranks better on ${plural(pair.aLeads, 'keyword')}, ${pageOf(pair.b).path} on ${pair.bLeads}`;
      tr.append(first, el('td', `${CELL} num text-foreground`, formatInteger(pair.keywords.length)), el('td', `${CELL} num text-foreground-secondary`, formatInteger(pair.volume)), likely, lead, el('td', `${CELL} num text-foreground-secondary`, pct0(pair.overlap)));
      tr.style.height = '52px';
      return tr;
    }),
  );
  barControls.replaceChildren(viewSwitch());
  barRight.replaceChildren(el('p', 'type-meta md:whitespace-nowrap', 'Fix at page level: merge, redirect or differentiate one of the two.'));
  search.placeholder = 'Search pages';
  footText.textContent = `${plural(visible.length, 'page pair')} · ${plural(new Set(visible.flatMap((pair) => [pair.a, pair.b])).size, 'page')}`;
  if (all.length === 0) showEmpty('No page pairs in this scope', 'No two pages compete on three or more checks of any keyword.', null);
  else if (visible.length === 0) showEmpty('No pairs match', `No pair has a page containing "${state.search}".`, { label: 'Clear search', run: clearSearch });
  else showEmpty(null);
}

// -------------------------------------------------------------------------------------------------
// Switching: the chart, then the changes or the keywords

let disposeChart = null;
let chartAsTable = false;

function switchChart(events) {
  const weeks = weeklySwitches(events, state.days);
  const head = el('div', 'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2');
  head.append(el('h2', 'type-section-title', 'Switches per week'), el('span', 'type-meta', 'by what the new page did to the rank'));
  const toggle = pills('Chart or table', [{ id: 'chart', label: 'Chart' }, { id: 'table', label: 'Table' }], chartAsTable ? 'table' : 'chart', (id) => {
    chartAsTable = id === 'table';
    render();
  });
  toggle.classList.add('ml-auto');
  head.append(toggle);
  const body = el('div', 'px-4 pb-3');
  if (chartAsTable) {
    const grid = el('table', 'w-full table-fixed type-table');
    const thead2 = el('thead');
    const headTr = el('tr', 'h-row-compact border-t border-border-subtle bg-surface-subtle');
    ['Week of', 'Rank improved', 'No change', 'Rank dropped', 'Total'].forEach((label, index) => headTr.append(el('th', `px-2 font-normal type-label text-left ${index > 0 ? 'text-right' : ''}`, label)));
    thead2.append(headTr);
    const bodyRows = weeks.map((week) => {
      const tr = el('tr', 'h-row-compact border-t border-border-subtle');
      [week.label, week.improved, week.same, week.dropped, week.improved + week.same + week.dropped].forEach((cell, index) => tr.append(el('td', `px-2 ${index > 0 ? 'num text-right' : ''}`, typeof cell === 'number' ? formatInteger(cell) : cell)));
      return tr;
    });
    const tb = el('tbody');
    tb.append(...bodyRows);
    grid.append(thead2, tb);
    body.append(grid);
    chartSlot.replaceChildren(head, body);
    return;
  }
  const host = chartHost(132, `Confirmed switches per week of the last ${state.days} days: ${weeks.map((week) => `${week.label}: ${week.improved} improved, ${week.same} no change, ${week.dropped} dropped`).join('; ')}`);
  body.append(host);
  chartSlot.replaceChildren(head, body);
  disposeChart = mountChart(
    host,
    () => {
      const axes = charts.axisTheme();
      const bar = (name, key, token) => ({ id: `bar-${key}`, name, type: 'bar', stack: 'switches', barMaxWidth: 36, data: weeks.map((week) => week[key]), itemStyle: { color: charts.token(token), borderRadius: 0 }, emphasis: { focus: 'none' } });
      return {
        animation: false,
        grid: { left: 36, right: 12, top: 18, bottom: 24, outerBoundsMode: 'none' },
        legend: { show: true, top: -4, right: 0, itemWidth: 10, itemHeight: 10, icon: 'rect', textStyle: { color: charts.token('chart-label'), fontSize: 12 } },
        xAxis: { type: 'category', data: weeks.map((week) => week.label), ...axes.x },
        yAxis: { type: 'value', minInterval: 1, ...axes.y },
        tooltip: charts.tooltipTheme((list) => list.filter((param) => param.seriesId?.startsWith('bar-')).map((param) => ({ color: param.color, name: param.seriesName, value: formatInteger(param.value) }))),
        series: [bar('Rank improved', 'improved', 'positive-solid'), bar('No change', 'same', 'chart-other'), bar('Rank dropped', 'dropped', 'negative-solid')],
      };
    },
    { redrawOnResize: true },
  );
}

function renderChanges(rows) {
  const all = switchEvents(rows);
  const needle = state.search.toLowerCase();
  const filters = {
    all: () => true,
    revert: (entry) => entry.event.revert,
    improved: (entry) => entry.change > 0,
    dropped: (entry) => entry.change < 0,
    away: (entry) => entry.awayFromTarget,
  };
  const visible = all.filter((entry) => filters[state.sw](entry) && (needle === '' || entry.row.keyword.toLowerCase().includes(needle)));
  const sort = state.eventSort;
  const value = {
    keyword: (entry) => entry.row.keyword,
    when: (entry) => entry.event.d,
    change: (entry) => entry.change,
    held: (entry) => entry.event.held,
    type: (entry) => (entry.event.revert ? 1 : 0),
  }[sort.key];
  sorted(visible, sort, value, (a, b) => b.event.d - a.event.d || a.row.keyword.localeCompare(b.row.keyword));
  order = [...new Set(visible.map((entry) => entry.row.id))];

  setColumns('changes', [
    { key: 'keyword', label: 'Keyword', width: 216, min: 140 },
    { key: 'when', label: 'When', width: 88, min: 72 },
    { key: 'switch', label: 'Switch', width: 300, min: 200 },
    { key: 'rank', label: 'Rank', width: 124, min: 96 },
    { key: 'held', label: 'Held', width: 104, min: 80 },
    { key: 'type', label: 'Type', width: 112, min: 88 },
    { key: 'target', label: 'Target page', flex: true, min: 132 },
  ]);
  const onSort = (next) => set({ eventSort: next });
  const headRow = el('tr');
  headRow.append(
    sortHeader('Keyword', 'keyword', sort, onSort, { className: 'left-0' }),
    sortHeader('When', 'when', sort, onSort, { tip: 'The first check on which the new page ranked' }),
    plainHeader('Switch', { tip: 'The page that ranked, then the page that ranks now' }),
    sortHeader('Rank', 'change', sort, onSort, { tip: 'Rank on the last check before the switch, then on the first check after' }),
    sortHeader('Held', 'held', sort, onSort, { tip: 'Days the old page was the ranking page before the switch' }),
    sortHeader('Type', 'type', sort, onSort, { tip: 'Flip-flop: the page that took over returned the page it replaced within 14 days. Moved: any other confirmed switch' }),
    plainHeader('Target page', { tip: 'Whether the switch left or came back to the page set as the keyword’s target' }),
  );
  thead.replaceChildren(headRow);
  addResizers(headRow);

  tbody.replaceChildren(
    ...visible.map((entry) => {
      const { row, event } = entry;
      const { row: tr, button } = rowShell(entry.id, (opener) => openCannibalizationKeyword(row.id, opener, 'canni-timeline'), row.keyword);
      const first = keywordCell(row, button);
      const keys = pageKeys(row.now);
      const change = el('td', CELL);
      const line = el('span', 'flex min-w-0 items-center gap-2');
      line.append(pageChip(event.from, keys.get(event.from), { className: 'shrink min-w-0' }), icon('chevron-right', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'sr-only', 'changed to'), pageChip(event.to, keys.get(event.to), { strong: true, className: 'shrink min-w-0' }));
      change.append(line);
      const rank = el('td', CELL);
      const ranks = el('span', 'flex items-center gap-2 num');
      ranks.append(el('span', 'text-foreground-secondary', `${event.before} to ${event.after}`));
      const delta = entry.change === 0 ? null : trendIcon({ value: entry.change, detectable: true }, { say: entry.change > 0 ? `Improved by ${entry.change} places` : `Dropped by ${-entry.change} places` });
      if (delta) ranks.append(delta);
      rank.append(ranks);
      const type = el('td', CELL);
      type.append(el('span', event.revert ? WARNING_BADGE : NEUTRAL_BADGE, event.revert ? 'Flip-flop' : 'Moved'));
      const target = el('td', CELL);
      if (entry.awayFromTarget) target.append(el('span', WARNING_BADGE, 'Left the target'));
      else if (row.target !== null && event.to === row.target) target.append(el('span', NEUTRAL_BADGE, 'Back on target'));
      else target.append(el('span', 'text-foreground-tertiary', row.target === null ? 'No target' : 'n/a'));
      tr.append(first, el('td', `${CELL} text-foreground-secondary whitespace-nowrap`, dateOf(event.d)), change, rank, el('td', `${CELL} num text-foreground-secondary`, `${plural(event.held, 'day')}`), type, target);
      return tr;
    }),
  );
  const counts = Object.fromEntries(Object.entries(filters).map(([id, test]) => [id, all.filter(test).length]));
  barControls.replaceChildren(switchViewSwitch(), pills('Show', SWITCH_SHOW, state.sw, (id) => set({ sw: id }), counts));
  barRight.replaceChildren();
  search.placeholder = 'Search keywords';
  footText.textContent = `${plural(visible.length, 'switch', 'switches')}${all.length === 0 ? '' : ` · the first move of a flip-flop shows as Moved until the page returns`}`;
  if (all.length === 0) showEmpty('No switches in this scope', `The ranking page did not change on any keyword in the last ${state.days} days.`, null);
  else if (visible.length === 0) showEmpty('No switches match', state.search !== '' ? `No keyword contains "${state.search}".` : 'Nothing matches this filter.', { label: 'Show all switches', run: () => set({ sw: 'all', search: '' }) });
  else showEmpty(null);
}

function switchViewSwitch() {
  return pills('Table', [{ id: 'changes', label: 'Changes' }, { id: 'keywords', label: 'By keyword' }], state.view, (id) => set({ view: id }));
}

function renderStability(rows) {
  const needle = state.search.toLowerCase();
  const ranked = rows.filter((row) => row.now.rankedChecks >= MIN_CHECKS);
  const visible = ranked.filter((row) => (!state.switched || row.now.events.length > 0) && (needle === '' || row.keyword.toLowerCase().includes(needle)));
  const sort = state.stableSort;
  const value = {
    keyword: (row) => row.keyword,
    switches: (row) => row.now.events.length,
    reverts: (row) => row.now.reverts,
    pages: (row) => row.now.pages.filter((entry) => entry.best > 0).length,
    held: (row) => row.now.heldNow,
    longest: (row) => row.now.longestHold,
  }[sort.key];
  sorted(visible, sort, value, (a, b) => b.volume - a.volume || a.keyword.localeCompare(b.keyword));
  order = visible.map((row) => row.id);

  setColumns('stability', [
    { key: 'keyword', label: 'Keyword', width: 216, min: 140 },
    { key: 'now', label: 'Ranking page now', width: 208, min: 140 },
    { key: 'switches', label: 'Switches', width: 84, min: 68 },
    { key: 'flops', label: 'Flip-flops', width: 92, min: 76 },
    { key: 'pages', label: 'Pages', width: 76, min: 60 },
    { key: 'held', label: 'Held now', width: 108, min: 84 },
    { key: 'longest', label: 'Longest hold', width: 112, min: 92 },
    { key: 'history', label: 'Ranking page', flex: true, min: 140 },
  ]);
  const onSort = (next) => set({ stableSort: next });
  const headRow = el('tr');
  headRow.append(
    sortHeader('Keyword', 'keyword', sort, onSort, { className: 'left-0' }),
    plainHeader('Ranking page now', { tip: 'The page that ranked on the last check' }),
    sortHeader('Switches', 'switches', sort, onSort, { tip: 'Confirmed switches in the period' }),
    sortHeader('Flip-flops', 'reverts', sort, onSort, { tip: 'Switches that returned the page they replaced within 14 days' }),
    sortHeader('Pages', 'pages', sort, onSort, { tip: 'Different pages that were the ranking page' }),
    sortHeader('Held now', 'held', sort, onSort, { tip: 'Days the current page has been the ranking page' }),
    sortHeader('Longest hold', 'longest', sort, onSort, { tip: 'The longest run of days one page was the ranking page' }),
    plainHeader('Ranking page', { tip: `Which page ranked on each check of the last ${state.days} days. A color change is a switch` }),
  );
  thead.replaceChildren(headRow);
  addResizers(headRow);

  tbody.replaceChildren(
    ...visible.map((row) => {
      const { row: tr, button } = rowShell(row.id, (opener) => openCannibalizationKeyword(row.id, opener, 'canni-timeline'), row.keyword);
      const first = keywordCell(row, button);
      const keys = pageKeys(row.now);
      const now = el('td', CELL);
      now.append(row.now.current ? pageChip(row.now.current, keys.get(row.now.current), { strong: true }) : el('span', 'text-foreground-tertiary', 'n/a'));
      const history = el('td', CELL);
      history.append(historyStrip(row.now));
      const num = (n, className = 'text-foreground') => el('td', `${CELL} num ${className}`, formatInteger(n));
      tr.append(first, now, num(row.now.events.length), num(row.now.reverts, row.now.reverts > 0 ? 'text-warning-text' : 'text-foreground-tertiary'), num(row.now.pages.filter((entry) => entry.best > 0).length), el('td', `${CELL} num text-foreground-secondary`, plural(row.now.heldNow, 'day')), el('td', `${CELL} num text-foreground-secondary`, plural(row.now.longestHold, 'day')), history);
      return tr;
    }),
  );
  const only = el('label', 'flex items-center gap-2 type-body text-foreground cursor-pointer select-none');
  const box = checkbox('Only keywords that switched');
  box.input.checked = state.switched;
  box.input.addEventListener('change', () => set({ switched: box.input.checked }));
  only.append(box.wrap, el('span', '', 'Only keywords that switched'));
  barControls.replaceChildren(switchViewSwitch(), only);
  barRight.replaceChildren();
  search.placeholder = 'Search keywords';
  footText.textContent = `${plural(visible.length, 'keyword')} of ${formatInteger(ranked.length)} ranked`;
  if (ranked.length === 0) showEmpty('Not enough checks yet', `A keyword needs ${MIN_CHECKS} ranked checks in the period before its switches are read. Daily checks fill this in over the next days.`, null);
  else if (visible.length === 0) showEmpty('No keywords match', state.search !== '' ? `No keyword contains "${state.search}".` : 'No ranked keyword switched page in this period.', { label: state.search !== '' ? 'Clear search' : 'Show all ranked keywords', run: () => (state.search !== '' ? clearSearch() : set({ switched: false })) });
  else showEmpty(null);
}

// -------------------------------------------------------------------------------------------------
// Drawing

export const rowsOf = () => keywordRows({ device: state.device, group: state.group, days: state.days });

function render() {
  if (ui.currentRoute().view !== 'cannibalization') return;
  disposeChart?.();
  disposeChart = null;
  [deviceSelect, groupSelect, periodSelect].forEach((select) => select.refresh());
  reset.classList.toggle('invisible', isDefaultScope());
  reset.classList.toggle('max-lg:hidden', isDefaultScope());
  if (search.value !== state.search) search.value = state.search;

  const rows = rowsOf();
  const switches = switchEvents(rows);
  renderTabs({ cannibalization: rows.filter(isConflict).length, switching: switches.length });
  chartSlot.classList.toggle('hidden', state.tab !== 'switching');
  if (state.tab === 'cannibalization') {
    renderCannibalizationStrip(conflictHeadline(rows));
    if (state.view === 'pairs') renderPairs(rows);
    else renderKeywords(rows);
  } else {
    renderSwitchingStrip(switchHeadline(rows));
    switchChart(switches);
    if (state.view === 'keywords') renderStability(rows);
    else renderChanges(rows);
  }
  renderWidthsReset();
  ui.syncActiveRow();
  refreshCannibalizationInspector();
}

initCannibalizationInspector({ scope, rows: rowsOf, order: () => order, pageMark, verdictBadge });

window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'cannibalization') return;
  state.tab = event.detail.section === 'switching' ? 'switching' : 'cannibalization';
  readUrl();
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'cannibalization') return;
  history.replaceState(null, '', location.pathname + location.hash);
});

// Drawn once the page has loaded: comp.js draws while the scripts run and clears every chart of the page, ours included
function start() {
  if (ui.currentRoute().view !== 'cannibalization') return;
  state.tab = ui.currentRoute().section === 'switching' ? 'switching' : 'cannibalization';
  readUrl();
  render();
  const shared = new URLSearchParams(location.search).get('inspect') ?? '';
  if (shared.startsWith('cann-keyword:')) openCannibalizationKeyword(shared.slice('cann-keyword:'.length));
}
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
