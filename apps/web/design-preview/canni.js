/* global document, window, location, history, URLSearchParams */
/**
 * The Cannibalization page of the static preview (route #/cannibalization): the keywords where more than one of your
 * pages competes. Only keywords you already track appear, so the page costs no extra provider call: every daily check
 * already keeps each of your pages in the top 100 (docs/33).
 *
 * Layout (template T2, as Citations): the device toggle and Filter bar, then one panel with the filters and a table
 * that scrolls inside. A row opens the right inspector (canni-inspector.js), whose Timeline lists the switches of the
 * ranking page; the chart that explains a single keyword (rank by page) is in the drawer too.
 *
 * Numbers come from canni-data.js. Every control writes the address, so a link reopens the same view.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { DEVICES, OWN_DOMAIN, PERIODS, VERDICTS, colorsOf, dateOf, isConflict, keywordRows, pageKeys, pageOf } from './canni-data.js';
import { GROUPS } from './kw-grouped-data.js';
import { GHOST, SECONDARY, button, segmented } from './kw-grouped-cells.js';
import { popover } from './perf-ui.js';
import { NEUTRAL_BADGE, el, icon } from './aiov-parts.js';
import { initCannibalizationInspector, openCannibalizationKeyword, refreshCannibalizationInspector } from './canni-inspector.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="cannibalization"]');

// -------------------------------------------------------------------------------------------------
// State, kept in the address

// All keywords first, the default. Co-ranking and unstable keywords are among the conflicts and the Remark column names them
const SHOW = [
  { id: 'all', label: 'All keywords' },
  { id: 'conflicts', label: 'Conflicts' },
  { id: 'likely', label: 'Likely' },
  { id: 'early', label: 'Early signs' },
];
const DEFAULTS = { device: 'desktop', group: 'all', days: 30, show: 'all', search: '', sort: { key: 'urls', dir: 'desc' } };
export const state = { ...DEFAULTS };
/** The scope the data module and the drawer read. */
export const scope = () => ({ device: state.device, group: state.group, days: state.days });

const GROUP_IDS = new Set(['all', ...GROUPS.map((group) => group.name)]);

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.device = DEVICES.some((device) => device.id === params.get('device')) ? params.get('device') : DEFAULTS.device;
  state.group = GROUP_IDS.has(params.get('group')) ? params.get('group') : DEFAULTS.group;
  state.days = PERIODS.some((period) => String(period.id) === params.get('days')) ? Number(params.get('days')) : DEFAULTS.days;
  state.show = SHOW.some((show) => show.id === params.get('show')) ? params.get('show') : DEFAULTS.show;
  state.search = (params.get('q') ?? '').slice(0, 200);
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.device !== DEFAULTS.device) params.set('device', state.device);
  if (state.group !== DEFAULTS.group) params.set('group', state.group);
  if (state.days !== DEFAULTS.days) params.set('days', String(state.days));
  if (state.show !== DEFAULTS.show) params.set('show', state.show);
  if (state.search !== '') params.set('q', state.search);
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
const HEADER = 'sticky top-0 h-row-header border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';
const PIN = 'sticky left-0 z-(--z-pinned-cell) bg-surface group-hover:bg-surface-hover group-data-[active=true]:bg-surface-selected';
const WARNING_BADGE = 'h-badge inline-flex items-center gap-1 px-2 rounded-sm bg-warning-subtle text-warning-text type-micro whitespace-nowrap';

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
 * The page that ranked on each day of the period, one slot per day in the color of that page: a change of color is a
 * switch (features/cannibalization/cann-parts.tsx, HistoryStrip). A day with no check is a faint baseline, so a week of
 * checks does not look like a month. A hollow slot is a check whose result address Google hid, a faint block one with
 * no rank. The strip is one image with the text alternative above.
 */
export function historyStrip(now, { days = state.days, label } = {}) {
  const colors = colorsOf(now);
  const keys = pageKeys(now);
  const byDay = new Map(now.strip.map((cell) => [cell.d, cell]));
  const last = now.strip.reduce((max, cell) => Math.max(max, cell.d), 0);
  const slots = Array.from({ length: days }, (_, index) => byDay.get(last - days + 1 + index) ?? null);
  // The slots on which the ranking page differs from the one on the last earlier check that named a page
  const switches = new Set();
  let before = null;
  slots.forEach((cell, index) => {
    if (cell === null || cell.kind !== 'page') return;
    if (before !== null && before !== cell.page) switches.add(index);
    before = cell.page;
  });
  const counts = new Map();
  now.strip.forEach((cell) => cell.kind === 'page' && counts.set(cell.page, (counts.get(cell.page) ?? 0) + 1));
  const pageText = [...keys.keys()].filter((id) => counts.has(id)).map((id) => `${keys.get(id).letter} ${pageOf(id).path} ${counts.get(id)}`).join(', ');
  const text = label ?? (now.strip.length === 0 ? 'No checks in this period' : `${plural(now.strip.length, 'check')} in the last ${days} days: ${pageText}. ${plural(now.events.length, 'switch', 'switches')}`);
  const strip = el('span', 'flex h-4 w-full items-stretch gap-px');
  strip.setAttribute('role', 'img');
  strip.setAttribute('aria-label', text);
  strip.dataset.tip = text;
  slots.forEach((cell, index) => {
    const part = el('span', 'min-w-px flex-1');
    if (cell === null) part.classList.add('h-px', 'self-end', 'bg-border');
    else {
      part.classList.add('rounded-xs');
      if (switches.has(index)) part.classList.add('border-l', 'border-foreground');
      if (cell.kind === 'page') part.style.background = `var(--${colors.get(cell.page)})`;
      else if (cell.kind === 'unreadable') part.classList.add('border', 'border-border-strong');
      else part.classList.add('bg-surface-subtle');
    }
    strip.append(part);
  });
  return strip;
}

// -------------------------------------------------------------------------------------------------
// Header, as Keywords: the device toggle and the Filter bar on the page; the period and Export in the top bar

const title = el('h1', 'sr-only', 'Cannibalization');
const DEVICE_OPTIONS = DEVICES.map((device) => [device.id, device.label, device.id === 'desktop' ? 'monitor' : 'smartphone']);
const deviceHost = el('div', 'flex shrink-0');
const filterLine = el('div', 'flex min-w-0 flex-1 basis-24 flex-wrap items-center gap-2');
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Scope');
toolbar.append(title, deviceHost, filterLine);

const MENU_ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';

/** A menu row; `checked` shows a check, `detail` is a short fact at its end. */
function menuItem(panel, api, label, { iconName, detail, checked, run }) {
  const node = el('button', MENU_ITEM);
  node.type = 'button';
  node.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemcheckbox');
  if (checked !== undefined) node.setAttribute('aria-checked', String(checked));
  node.append(iconName ? icon(iconName, 'size-icon-sm text-foreground-tertiary') : el('span', 'size-4'), el('span', 'flex-1 truncate', label));
  if (detail) node.append(el('span', 'type-label text-foreground-tertiary whitespace-nowrap', detail));
  if (checked) node.append(icon('check', 'size-icon-sm text-primary-text'));
  node.addEventListener('click', () => {
    api.close();
    run();
  });
  panel.append(node);
  return node;
}

/** The Filter button of Keywords: pick a field, then a value. Group is the only field here, so it is the one chip. */
const filterButton = button(GHOST, 'h-control px-3', [icon('plus', 'shrink-0 size-icon'), document.createTextNode('Filter')], 'Add a filter');
popover(filterButton, (panel, api) => {
  const fields = () => {
    panel.replaceChildren();
    panel.classList.add('p-1', 'flex', 'flex-col');
    const row = menuItem(panel, { close: () => {} }, 'Group', { run: values });
    row.append(icon('chevron-right', 'size-icon-sm text-foreground-tertiary'));
  };
  const values = () => {
    panel.replaceChildren();
    const back = el('button', `${MENU_ITEM} text-foreground-secondary`);
    back.type = 'button';
    back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', 'Group'));
    back.addEventListener('click', fields);
    panel.append(back);
    GROUPS.forEach((group) => menuItem(panel, api, group.name, { checked: state.group === group.name, run: () => set({ group: state.group === group.name ? 'all' : group.name }) }));
  };
  fields();
}, { label: 'Add a filter' });

function renderScope() {
  deviceHost.replaceChildren(segmented(DEVICE_OPTIONS, state.device, 'Device', (id) => set({ device: id })));
  const chips = state.group === 'all' ? [] : [button(SECONDARY, 'h-control-sm pl-2 pr-1', [el('span', '', state.group), icon('x', 'shrink-0 size-icon-sm text-foreground-tertiary')], `Remove filter ${state.group}`)];
  chips.forEach((chip) => chip.addEventListener('click', () => set({ group: 'all' })));
  // As the app's bar (hideAddWhenFull): the Group filter is the only field, so "+ Filter" leaves while its chip shows
  filterLine.replaceChildren(...(chips.length === 0 ? [filterButton] : []), ...chips);
  if (chips.length > 0) {
    const clear = el('button', 'type-body text-link hover:underline', 'Clear filters');
    clear.type = 'button';
    clear.addEventListener('click', () => set({ group: 'all' }));
    filterLine.append(clear);
  }
}

// The top bar, after the period and before the notifications: the period button of the other pages and Export as an icon button
const PERIOD_BUTTON = 'relative hidden md:inline-flex h-control shrink-0 whitespace-nowrap px-3 rounded-md border border-border bg-surface items-center justify-center gap-2 type-body-strong text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected';
const periodLabel = el('span', '');
const periodButton = el('button', PERIOD_BUTTON);
periodButton.type = 'button';
periodButton.append(icon('calendar', 'size-icon text-foreground-tertiary'), periodLabel, icon('chevron-down', 'size-icon-sm text-foreground-tertiary'));
popover(periodButton, (panel, api) => {
  panel.classList.add('p-1', 'flex', 'flex-col');
  PERIODS.forEach((period) => menuItem(panel, api, period.label, { detail: `${dateOf(90 - period.id)} to ${dateOf(89)}`, checked: state.days === period.id, run: () => set({ days: period.id }) }));
}, { label: 'Period' });

const exportButton = button(GHOST, 'size-control', [icon('download', 'shrink-0 size-icon-md')], 'Export');
exportButton.dataset.tip = 'Export';
popover(exportButton, (panel, api) => {
  panel.classList.add('p-1', 'flex', 'flex-col');
  const note = (name) => () => ui.toast({ title: `${name} is not in this preview`, description: 'The export is built in the app.', tone: 'info' });
  menuItem(panel, api, 'Excel workbook', { run: note('The Excel workbook') });
  menuItem(panel, api, 'CSV, table only', { run: note('The CSV export') });
}, { label: 'Export' });

const barActions = el('span', 'flex items-center gap-1 sm:gap-3');
barActions.append(periodButton, exportButton);

function renderBar() {
  const label = PERIODS.find((period) => period.id === state.days)?.label ?? '';
  periodLabel.textContent = label;
  periodButton.setAttribute('aria-label', `Period: ${label}`);
  periodButton.dataset.tip = `${dateOf(90 - state.days)} to ${dateOf(89)}`;
  if (!barActions.isConnected) ui.$('[data-popup="pop-notifications"]')?.before(barActions);
}

// -------------------------------------------------------------------------------------------------
// The panel: toolbar, table, empty state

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
panelBar.append(searchWrap, barControls, barRight);

const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
const table = el('table', 'table-fixed border-separate border-spacing-0 type-table');
table.dataset.selectable = '';
const colgroup = el('colgroup');
const thead = el('thead');
const tbody = el('tbody');
table.append(colgroup, thead, tbody);
const empty = el('div', 'hidden flex-col items-center gap-2 px-4 py-12 text-center');
scroller.append(table, empty);
panel.append(panelBar, scroller);
view.replaceChildren(toolbar, panel);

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
    const numbers = `Ranked on ${pct0(entry.share)} of checks · ranking page on ${formatInteger(entry.best)} · median rank ${entry.median === null ? 'Not known' : formatInteger(entry.median)}`;
    body.append(name, link, el('span', 'type-meta num', numbers));
    item.append(pageMark(keys.get(id).letter, keys.get(id).token), body);
    list.append(item);
  });
  const foot = el('div', 'px-3 py-2 border-t border-border-subtle');
  const open = el('button', 'type-body text-link hover:underline rounded-sm focus-visible:focus-ring', 'Open the evidence for this keyword');
  open.type = 'button';
  open.addEventListener('click', () => {
    ui.closePopup();
    openCannibalizationKeyword(row.id, trigger.closest('tr'), 'canni-evidence');
  });
  foot.append(open);
  pagesPopover.replaceChildren(head, list, foot);
  ui.openPopup(pagesPopover, trigger, { align: 'start', focus: list.querySelector('a') ?? open });
}

/** The pages a keyword's URLs cell counts: those that ranked on at least 3 checks. */
const urlsOf = (row) => [...pageKeys(row.now).keys()].filter((id) => row.now.pages.find((entry) => entry.page === id).ranked >= 3);

/** How many of the site's pages rank for the keyword; the button opens the list of them. */
function urlsCell(row) {
  const td = el('td', CELL);
  const keys = pageKeys(row.now);
  const shown = urlsOf(row);
  if (shown.length === 0) {
    td.append(el('span', 'text-foreground-tertiary', 'Not known'));
    return td;
  }
  const button = el('button', 'inline-flex min-w-0 items-center gap-1.5 rounded-sm px-1 -mx-1 py-1 text-left hover:bg-surface-hover focus-visible:focus-ring');
  button.type = 'button';
  button.dataset.cellAction = '';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', `${plural(shown.length, 'page')} for ${row.keyword}: ${shown.map((id) => `page ${keys.get(id).letter}, ${pageOf(id).short}`).join('; ')}. Show the list with addresses and numbers`);
  button.append(el('span', 'num text-foreground', formatInteger(shown.length)), icon('link', 'size-icon-xs shrink-0 text-link'));
  button.addEventListener('click', () => openPagesPopover(row, button));
  td.append(button);
  return td;
}

/** The keyword's location: the preview project tracks one market. */
const LOCATION = 'India';

/**
 * Sample Search Console totals of a keyword over all pages, drawn from its volume, the period and its rank. The real
 * table reads them from the stored Search Console rows (final days, the keyword's country and device).
 */
function searchTotals(row) {
  const rank = row.now.currentRank;
  if (rank === null) return { impressions: 0, clicks: 0, position: null };
  const impressions = Math.round(row.volume * 4 * (state.days / 30) * (state.device === 'mobile' ? 1.1 : 0.9));
  return { impressions, clicks: Math.round(impressions * Math.min(0.32, 0.31 / rank ** 0.85)), position: rank + 0.4 };
}

/** Too early for a verdict, yet a second page ranked beside the first or the ranking page changed (the app's early_sign). */
const isEarlySign = (row) => row.now.verdict === 'insufficient' && (row.now.pages.length > 1 || row.now.events.length > 0);

function renderKeywords(rows) {
  const needle = state.search.toLowerCase();
  const visible = rows.filter((row) => {
    if (needle !== '' && !row.keyword.toLowerCase().includes(needle)) return false;
    if (state.show === 'all') return row.now.verdict !== 'unranked';
    if (state.show === 'conflicts') return isConflict(row);
    if (state.show === 'early') return isEarlySign(row);
    return row.now.verdict === state.show;
  });
  const sort = state.sort;
  const value = {
    keyword: (row) => row.keyword,
    urls: (row) => urlsOf(row).length,
    impressions: (row) => searchTotals(row).impressions,
    clicks: (row) => searchTotals(row).clicks,
    location: () => LOCATION,
    position: (row) => searchTotals(row).position ?? Number.MAX_SAFE_INTEGER,
  }[sort.key] ?? ((row) => urlsOf(row).length);
  sorted(visible, sort, value, (a, b) => a.keyword.localeCompare(b.keyword));
  order = visible.map((row) => row.id);

  setColumns('keywords', [
    { key: 'keyword', label: 'Keyword', flex: true, min: 200 },
    { key: 'location', label: 'Location', width: 120, min: 80 },
    { key: 'urls', label: 'URLs', width: 76, min: 64 },
    { key: 'impressions', label: 'Impressions', width: 116, min: 88 },
    { key: 'clicks', label: 'Clicks', width: 84, min: 64 },
    { key: 'position', label: 'Avg position', width: 116, min: 88 },
    { key: 'history', label: 'Ranking page', width: 208, min: 132 },
  ]);
  const onSort = (next) => set({ sort: next });
  const headRow = el('tr');
  headRow.append(
    sortHeader('Keyword', 'keyword', sort, onSort, { className: 'left-0' }),
    sortHeader('Location', 'location', sort, onSort, { tip: 'Where the keyword is checked. The Search Console numbers are for the country of this location' }),
    sortHeader('URLs', 'urls', sort, onSort, { tip: 'How many of your pages ranked for the keyword in the period. Open it for the list with addresses and numbers' }),
    sortHeader('Impressions', 'impressions', sort, onSort, { tip: 'Times your site showed in Google for this keyword, from Search Console, over all your pages' }),
    sortHeader('Clicks', 'clicks', sort, onSort, { tip: 'Clicks to your site from Google for this keyword, from Search Console' }),
    sortHeader('Avg position', 'position', sort, onSort, { tip: 'Average position of your site for this keyword, as Search Console reports it. It is not the rank from a rank check' }),
    plainHeader('Ranking page', { tip: `Which page ranked on each check of the last ${state.days} days, one cell per check. A color change is a switch` }),
  );
  thead.replaceChildren(headRow);
  addResizers(headRow);

  tbody.replaceChildren(
    ...visible.map((row) => {
      const { row: tr, button } = rowShell(row.id, (opener) => openCannibalizationKeyword(row.id, opener), row.keyword);
      const first = keywordCell(row, button);
      const totals = searchTotals(row);
      const number = (text) => el('td', `${CELL} num text-foreground`, text);
      const history = el('td', CELL);
      history.append(historyStrip(row.now));
      tr.append(
        first,
        el('td', `${CELL} truncate text-foreground-secondary`, LOCATION),
        urlsCell(row),
        number(formatInteger(totals.impressions)),
        number(formatInteger(totals.clicks)),
        number(totals.position === null ? 'Not known' : totals.position.toFixed(1)),
        history,
      );
      return tr;
    }),
  );

  const counts = { conflicts: rows.filter(isConflict).length, all: rows.filter((row) => row.now.verdict !== 'unranked').length };
  counts.likely = rows.filter((row) => row.now.verdict === 'likely').length;
  counts.early = rows.filter(isEarlySign).length;
  barControls.replaceChildren(pills('Show', SHOW, state.show, (id) => set({ show: id }), counts));
  barRight.replaceChildren();
  search.placeholder = 'Search keywords';

  if (visible.length === 0 && state.search === '' && state.show !== 'all') showEmpty('No conflicts in this scope', `No keyword in the last ${state.days} days has two of your pages competing. Choose a longer period, or look at all keywords.`, { label: 'Show all keywords', run: () => set({ show: 'all' }) });
  else if (visible.length === 0) showEmpty('No keywords match', `No keyword contains "${state.search}".`, { label: 'Clear search', run: clearSearch });
  else showEmpty(null);
}

// -------------------------------------------------------------------------------------------------
// Drawing

export const rowsOf = () => keywordRows({ device: state.device, group: state.group, days: state.days });

function render() {
  if (ui.currentRoute().view !== 'cannibalization') return;
  renderScope();
  renderBar();
  if (search.value !== state.search) search.value = state.search;

  const rows = rowsOf();
  renderKeywords(rows);
  renderWidthsReset();
  ui.syncActiveRow();
  refreshCannibalizationInspector();
}

initCannibalizationInspector({ scope, rows: rowsOf, order: () => order, pageMark, verdictBadge });

window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'cannibalization') return;
  readUrl();
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'cannibalization') return;
  barActions.remove();
  history.replaceState(null, '', location.pathname + location.hash);
});

// Drawn once the page has loaded: comp.js draws while the scripts run and clears every chart of the page, ours included
function start() {
  if (ui.currentRoute().view !== 'cannibalization') return;
  readUrl();
  render();
  const shared = new URLSearchParams(location.search).get('inspect') ?? '';
  if (shared.startsWith('cann-keyword:')) openCannibalizationKeyword(shared.slice('cann-keyword:'.length));
}
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
