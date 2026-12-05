/* global document, window, location, history, URLSearchParams */
/**
 * The Issues page of the static preview (route #/issues, tab #/issues/on-page): every problem the site crawl found, in
 * two tabs. Technical is what stops a page being reached, crawled or indexed; On-page is what the page itself says
 * (titles, descriptions, headings, content, images). A check opens the pages it found, and a page opens the same
 * inspector as Internal links.
 *
 * Layout (template T2, as Cannibalization): the crawl line and actions, the MetricStrip, then one panel with the tabs,
 * the filters and a table that scrolls inside. The checks and their texts are in issues-data.js; the crawl is the one
 * Internal links shows (il-model.js), so both pages count the same pages. Every control writes the address.
 *
 * The page takes its checks from everything the project collects, and each check says where it was found: the crawl,
 * the daily rank checks, Search Console, Google Analytics and AI answers. Clicks (Search Console) put the checks and the
 * pages inside a check in the order to fix them.
 *
 * The stored crawl holds no clicks, visits, ranks or citations, so those checks and every Clicks figure are drawn from sample
 * numbers. The live project has all of them connected, so they show as plain checks and count in the strip and the tab counts.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { SEVERITIES, SOURCES, TABS } from './issues-data.js';
import { audit } from './issues-audit.js';
import { GHOST, SECONDARY, button } from './kw-grouped-cells.js';
import { popover } from './perf-ui.js';
import { clearTopBarActions, setTopBarActions, topBarButton, topBarMenuButton } from './topbar-actions.js';
import { HOST } from './il-data-source.js';
import { currentCrawl, flagBadge, statusBadge, tierBadge, tierIdOf } from './il-model.js';
import { closeInspector, openInspector } from './il-drawer.js';
import { isConflict, keywordRows } from './canni-data.js';
import { el, icon } from './aiov-parts.js';
import { createMdStrip } from './md-strip.js';
import { checkbox } from './prompts-parts.js';
import { APP_TAB_BAR, appTabClass } from './page-tabs.js';

const ui = window.PreviewUI;
const view = ui.$('[data-view="issues"]');

// -------------------------------------------------------------------------------------------------
// State, kept in the address

const SHOW = [{ id: 'all', label: 'All' }, ...SEVERITIES.map((severity) => ({ id: severity.id, label: severity.many }))];
const FOUND_BY = [{ id: 'all', label: 'All data' }, ...SOURCES.map((source) => ({ id: source.id, label: source.label }))];
const DEFAULTS = { severity: 'all', source: 'all', search: '', passed: true, issue: '' };
const state = { ...DEFAULTS, tab: 'technical' };
const knownTab = (section) => (TABS.some((tab) => tab.id === section) ? section : 'technical');

function readUrl() {
  const params = new URLSearchParams(location.search);
  state.severity = SHOW.some((show) => show.id === params.get('severity')) ? params.get('severity') : DEFAULTS.severity;
  state.source = FOUND_BY.some((source) => source.id === params.get('by')) ? params.get('by') : DEFAULTS.source;
  state.search = (params.get('q') ?? '').slice(0, 200);
  state.passed = params.get('passed') !== 'hide';
  state.issue = params.get('issue') ?? '';
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.severity !== DEFAULTS.severity) params.set('severity', state.severity);
  if (state.source !== DEFAULTS.source) params.set('by', state.source);
  if (state.search.trim() !== '') params.set('q', state.search.trim());
  if (!state.passed) params.set('passed', 'hide');
  if (state.issue !== '') params.set('issue', state.issue);
  const query = params.toString();
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

function set(patch) {
  Object.assign(state, patch);
  writeUrl();
  render();
}

// -------------------------------------------------------------------------------------------------
// The audit of the crawl in view, run once per crawl

/** Keywords with a conflict on the Cannibalization page at its default scope: the number its first tab opens with. */
const conflictCount = () => keywordRows({ device: 'desktop', group: 'all', days: 30 }).filter(isConflict).length;
const countOf = (result) => (result.kind === 'link' ? conflictCount() : result.findings.length);

// -------------------------------------------------------------------------------------------------
// Small pieces

const plural = (n, one, many = `${one}s`) => `${formatInteger(n)} ${n === 1 ? one : many}`;
const BUTTON_SM = 'h-control-sm px-2 rounded-md border border-border bg-surface inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const severityOf = (id) => SEVERITIES.find((severity) => severity.id === id);
function severityBadge(id) {
  const severity = severityOf(id);
  const badge = flagBadge({ label: severity.label, tone: severity.tone });
  badge.dataset.tip = severity.what;
  return badge;
}
const sourceOf = (id) => SOURCES.find((source) => source.id === id);
const CLICKS_WHAT = 'Google Search clicks on the pages with this issue in the last 28 days, from Search Console';

// -------------------------------------------------------------------------------------------------
// Toolbar: the Filter on the left, the crawl on the right. Crawl now and Export are buttons of the top bar

const title = el('h1', 'sr-only outline-none', 'Issues');
// "Found by" narrows the rows, so it is a filter of the "+ Filter" bar, as on Keywords: pick the field, then the data
const filterLine = el('div', 'flex min-w-0 flex-wrap items-center gap-2');
const filterButton = button(GHOST, 'h-control px-3', [icon('plus', 'shrink-0 size-icon'), document.createTextNode('Filter')], 'Add a filter');
filterButton.classList.add('h-control-sm', 'px-2');
popover(filterButton, (panel, api) => {
  panel.classList.add('p-1', 'flex', 'flex-col');
  const fields = () => {
    panel.replaceChildren();
    const row = menuItem('Found by', () => values());
    row.append(icon('chevron-right', 'size-icon-sm text-foreground-tertiary'));
    panel.append(row);
  };
  const values = () => {
    panel.replaceChildren();
    const back = el('button', `${MENU_ITEM} text-foreground-secondary`);
    back.type = 'button';
    back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', 'Found by'));
    back.addEventListener('click', fields);
    panel.append(back);
    FOUND_BY.filter((source) => source.id !== 'all').forEach((source) => panel.append(menuItem(source.label, () => { api.close(); set({ source: source.id }); }, state.source === source.id)));
  };
  fields();
}, { label: 'Add a filter' });

const MENU_ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';
function menuItem(label, run, checked) {
  const node = el('button', MENU_ITEM);
  node.type = 'button';
  node.setAttribute('role', 'menuitem');
  node.append(el('span', 'flex-1 truncate', label));
  if (checked) node.append(icon('check', 'size-icon-sm text-primary-text'));
  node.addEventListener('click', run);
  return node;
}

function renderFilters() {
  const chosen = FOUND_BY.find((source) => source.id === state.source);
  if (!chosen || chosen.id === 'all') return filterLine.replaceChildren(filterButton);
  const chip = button(SECONDARY, 'h-control-sm pl-2 pr-1', [el('span', '', `Found by: ${chosen.label}`), icon('x', 'shrink-0 size-icon-sm text-foreground-tertiary')], `Remove filter Found by: ${chosen.label}`);
  chip.addEventListener('click', () => set({ source: 'all' }));
  const clear = el('button', 'type-body text-link hover:underline', 'Clear filters');
  clear.type = 'button';
  clear.addEventListener('click', () => set({ source: 'all' }));
  filterLine.replaceChildren(chip, clear);
}
const crawlLine = el('p', 'min-w-0 truncate type-meta text-foreground-secondary');
const toolbar = el('div', '@container flex min-w-0 flex-col gap-2');
const toolbarRow = el('div', 'flex w-full max-w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-2');
const actions = el('div', 'ml-auto flex min-h-control-sm max-w-full flex-wrap items-center gap-3');
actions.append(crawlLine);
toolbarRow.append(filterLine, actions);
toolbar.append(title, toolbarRow);

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures on one line each, the figure at the right, the definition in the tooltip

const mdStrip = createMdStrip('Measures');
const stripGroup = mdStrip.root;

function renderStrip(totals) {
  const share = (n) => (totals.pages > 0 ? formatPercent(n / totals.pages, { decimals: 0 }) : 'Not known');
  const once = 'A page with several issues counts once.';
  mdStrip.set([
    { label: 'Pages crawled', value: formatInteger(totals.pages), hint: 'Every address the crawl in view found: pages, redirects and errors.' },
    { label: 'Pages with an issue', value: formatInteger(totals.withIssue), hint: `${share(totals.withIssue)} of the pages crawled have at least one issue of any severity. ${once}` },
    { label: 'Pages with an error', value: formatInteger(totals.error), hint: `${severityOf('error').what} ${once}` },
    { label: 'Pages with a warning', value: formatInteger(totals.warning), hint: `${severityOf('warning').what} ${once}` },
    { label: 'Pages with a notice', value: formatInteger(totals.notice), hint: `${severityOf('notice').what} ${once}` },
    { label: 'Checks passed', value: `${formatInteger(totals.passed)} of ${formatInteger(totals.checks)}`, hint: 'Checks that ran on this crawl and found no page.' },
  ]);
}

// -------------------------------------------------------------------------------------------------
// Tabs, in the route; they sit at the start of the panel's toolbar

const tabs = el('div', APP_TAB_BAR);
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Issue types');
const tabLinks = Object.fromEntries(TABS.map((tab, index) => [tab.id, Object.assign(el('a', ''), { href: index === 0 ? '#/issues' : `#/issues/${tab.id}` })]));
tabs.append(...Object.values(tabLinks));

function renderTabs(found) {
  TABS.forEach((tab) => {
    const link = tabLinks[tab.id];
    const on = state.tab === tab.id;
    link.className = appTabClass(on);
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    const badge = el('span', 'inline-flex h-badge min-w-5 items-center justify-center rounded-sm bg-surface-subtle px-1 num type-label text-foreground-secondary', formatInteger(found[tab.id]));
    badge.setAttribute('aria-hidden', 'true');
    link.replaceChildren(el('span', '', tab.label), badge, el('span', 'sr-only', `, ${plural(found[tab.id], 'issue')} found`));
  });
}

// -------------------------------------------------------------------------------------------------
// The panel: toolbar, the text of an open check, table, empty state, footer

const panel = el('div', 'overflow-hidden rounded-lg border border-border bg-surface');
const panelBar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
const barLead = el('div', 'flex min-w-0 items-center gap-3');
const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
search.type = 'search';
search.maxLength = 200;
search.setAttribute('aria-label', 'Search in table');
searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
// The text is kept as typed (a trimmed copy would be written back over the box and eat the space between two words)
search.addEventListener('input', () => set({ search: search.value }));
const barControls = el('div', 'flex flex-wrap items-center gap-3');
panelBar.append(barLead, searchWrap, barControls);

const about = el('div', 'hidden shrink-0 border-b border-border-subtle px-3 py-2');
const scroller = el('div', 'relative overflow-x-auto');
const empty = el('div', 'hidden flex-col items-center gap-2 px-4 py-12 text-center');
scroller.append(empty);
const footer = el('div', 'min-h-12 border-t border-border-subtle px-3 py-2');
const footText = el('span', 'block type-meta num');
const footNote = el('span', 'ml-3 type-meta');
footer.append(footText, footNote);
panel.append(panelBar, about, scroller, footer);
// The page title is outside the toolbar: the toolbar and the strip are hidden while one check is open
view.replaceChildren(title, toolbar, stripGroup, tabs, panel);

/** The table the scroller shows: the list of checks (the app's ChecksTable) or the detail table of one check. */
let shown = null;
function showEmpty(heading, text, action) {
  shown?.classList.toggle('hidden', heading !== null);
  empty.classList.toggle('hidden', heading === null);
  empty.classList.toggle('flex', heading !== null);
  if (heading === null) return;
  const children = [el('p', 'type-subsection-title', heading), el('p', 'max-w-reading type-meta', text)];
  if (action) {
    const button = el('button', `mt-2 ${BUTTON_SM}`, action.label);
    button.type = 'button';
    button.addEventListener('click', action.run);
    children.push(button);
  }
  empty.replaceChildren(...children);
}

/** A group of toggle buttons (one pressed), as the Cannibalization filters. */
function pills(label, options, current, onPick) {
  const group = el('div', 'inline-flex max-w-full overflow-x-auto rounded-md border border-border bg-surface p-0.5');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  options.forEach((option) => {
    const pressed = current === option.id;
    const button = el('button', `h-6 px-2 shrink-0 rounded-sm flex items-center gap-1.5 whitespace-nowrap ${pressed ? 'bg-primary-subtle text-primary-text type-body-strong' : 'type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'} focus-visible:focus-ring`, option.label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', () => onPick(option.id));
    group.append(button);
  });
  return group;
}

// -------------------------------------------------------------------------------------------------
// The list of checks, one block per category


function renderList({ results, totals }) {
  const needle = state.search.trim().toLowerCase();
  const inTab = results.filter((result) => result.tab === state.tab);
  const visible = inTab.filter((result) => (state.severity === 'all' || result.severity === state.severity) && (state.source === 'all' || result.source === state.source) && (state.passed || countOf(result) > 0) && (needle === '' || `${result.name} ${result.category}`.toLowerCase().includes(needle)));

  tabs.hidden = false;
  barLead.hidden = true;
  const passed = el('label', 'flex items-center gap-2 type-body text-foreground cursor-pointer select-none');
  const box = checkbox('Show passed checks');
  box.input.checked = state.passed;
  box.input.addEventListener('change', () => set({ passed: box.input.checked }));
  passed.append(box.wrap, el('span', '', 'Show passed checks'));
  barControls.classList.remove('ml-auto');
  barControls.replaceChildren(pills('Severity', SHOW, state.severity, (id) => set({ severity: id })), passed);
  search.placeholder = 'Search issues';
  about.classList.add('hidden');
  about.replaceChildren();

  shown = checksTable(visible, totals);
  scroller.replaceChildren(shown, empty);
  footer.className = 'min-h-12 border-t border-border-subtle px-3 py-2';
  footText.className = 'block type-meta num';
  footNote.textContent = '';
  footer.replaceChildren(footText, footNote);
  panelBar.className = 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2';
  showEmpty(visible.length === 0 ? 'No checks match' : null, 'Change the search, the severity or where the check is found, or show the passed checks.', {
    label: 'Clear filters',
    run: () => set({ severity: DEFAULTS.severity, source: DEFAULTS.source, search: '', passed: true }),
  });

  footText.textContent = `${plural(visible.length, 'check')} of ${formatInteger(inTab.length)} on this tab`;
  footNote.textContent = '';
}

const NA = (reason) => {
  const text = el('span', 'num type-table text-foreground-tertiary', 'Not known');
  if (reason) {
    text.dataset.tip = reason;
    text.tabIndex = 0;
    text.className += ' rounded-sm outline-none focus-visible:focus-ring-inset';
  }
  return text;
};
const LIST_CELL = 'border-t border-border-subtle px-3 first:px-4 last:px-4';
const LIST_HEAD = 'h-row-header px-3 text-left type-table-header whitespace-nowrap first:px-4 last:px-4';

/** The checks of one tab, one block per category under a header row (the app's ChecksTable). */
function checksTable(visible, totals) {
  const wrap = el('table', 'w-full min-w-max');
  wrap.setAttribute('aria-label', `${TABS.find((tab) => tab.id === state.tab).label} checks`);
  wrap.append(el('caption', 'sr-only', `${TABS.find((tab) => tab.id === state.tab).label} checks`));
  const head = el('tr');
  [['Issue', 'min-w-72'], ['Severity', ''], ['Found by', '', 'The data the check comes from'], ['Pages', '', 'Pages with this issue'], ['Clicks', '', CLICKS_WHAT], ['Example', ''], ['Open', '']].forEach(([label, className, tip]) => {
    const th = el('th', `${LIST_HEAD} ${className}`);
    th.scope = 'col';
    if (label === 'Open') th.append(el('span', 'sr-only', label));
    else th.append(label);
    if (tip) th.dataset.tip = tip;
    head.append(th);
  });
  const thead = el('thead', 'bg-surface-subtle');
  thead.append(head);
  wrap.append(thead);
  const groups = [];
  visible.forEach((result) => {
    if (groups.at(-1)?.category !== result.category) groups.push({ category: result.category, results: [] });
    groups.at(-1).results.push(result);
  });
  groups.forEach((group) => {
    const body = el('tbody');
    const row = el('tr', 'h-row-compact');
    const th = el('th', 'border-t border-border-subtle bg-surface-subtle px-4 text-left align-middle type-subsection-title text-foreground', group.category);
    th.scope = 'rowgroup';
    th.colSpan = 7;
    row.append(th);
    body.append(row, ...group.results.map((result) => checkRow(result, totals)));
    wrap.append(body);
  });
  return wrap;
}

function checkRow(result, totals) {
  const count = countOf(result);
  const link = result.kind === 'link';
  const open = () => (link ? (location.hash = result.link.href) : set({ issue: result.id, search: '' }));
  const row = el('tr', 'h-row-compact cursor-pointer bg-surface hover:bg-surface-hover');
  row.addEventListener('click', (event) => {
    if (!event.target.closest('button, a')) open();
  });
  const name = el('th', `${LIST_CELL} text-left font-normal`);
  name.scope = 'row';
  const button = el('button', 'flex max-w-full min-w-0 items-center rounded-sm text-left outline-none focus-visible:focus-ring');
  button.type = 'button';
  button.setAttribute('aria-label', `Open ${result.name}`);
  button.addEventListener('click', open);
  button.append(el('span', 'block truncate type-subsection-title text-foreground', result.name));
  // The name comes first in the tooltip: a long one is cut off in the cell
  button.dataset.tip = `${result.name}. ${result.why}`;
  name.append(button);

  const severity = el('td', LIST_CELL);
  severity.append(severityBadge(result.severity));

  const source = sourceOf(result.source);
  const found = el('td', `${LIST_CELL} type-table text-foreground-secondary`);
  const where = el('span', 'block truncate', source.label);
  where.dataset.tip = source.what;
  found.append(where);

  const pages = el('td', LIST_CELL);
  if (count === 0) {
    const passed = el('span', 'inline-flex items-center gap-1.5 type-table text-foreground-secondary');
    passed.append(icon('circle-check', 'size-icon-sm text-positive-text'), 'Passed');
    pages.append(passed);
  } else {
    const number = el('span', 'num type-table-strong text-foreground', link ? plural(count, 'keyword') : formatInteger(count));
    if (!link && totals.pages > 0) number.dataset.tip = `${formatPercent(count / totals.pages, { decimals: count / totals.pages < 0.005 ? 1 : 0 })} of the ${formatInteger(totals.pages)} pages crawled`;
    pages.append(number);
  }

  const clicks = el('td', LIST_CELL);
  if (link) clicks.append(NA('Counted in keywords from the rank checks, not in pages'));
  else clicks.append(el('span', `num type-table ${result.clicks > 0 ? 'text-foreground' : 'text-foreground-tertiary'}`, formatInteger(result.clicks)));

  const example = el('td', `${LIST_CELL} type-table text-foreground-secondary`);
  if (count > 0 && !link) {
    const path = el('span', 'block max-w-xs truncate font-mono', result.findings[0].page.path);
    path.dataset.tip = result.findings[0].page.path;
    example.append(path);
  } else example.append(NA(link ? '' : 'No page to show'));

  const go = el('td', `${LIST_CELL} text-foreground-tertiary`);
  go.append(icon(link ? 'arrow-up-right' : 'chevron-right', 'size-icon-sm'));
  row.append(name, severity, found, pages, clicks, example, go);
  return row;
}

// -------------------------------------------------------------------------------------------------
// One check: what it is, how to fix it, and the pages it found

const PAGE_SIZE = 50;
let pageIndex = 0;
let pagedIssue = '';

function renderDetail({ site }, result) {
  const needle = state.search.trim().toLowerCase();
  const visible = result.findings.filter(({ page }) => needle === '' || `${page.path} ${page.title}`.toLowerCase().includes(needle));

  const back = el('button', BUTTON_SM);
  back.type = 'button';
  back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', 'All issues'));
  back.addEventListener('click', () => set({ issue: '', search: '' }));
  const name = el('h2', 'min-w-0 truncate type-subsection-title text-foreground outline-none', result.name);
  name.dataset.tip = result.name;
  const source = sourceOf(result.source);
  const where = flagBadge({ label: `Found by: ${source.label}`, tone: 'neutral' });
  where.dataset.tip = source.what;
  tabs.hidden = true;
  barLead.hidden = false;
  barLead.className = 'contents';
  panelBar.className = 'flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-1.5';
  barLead.replaceChildren(back, name, severityBadge(result.severity), where);
  // The page's own toolbar is hidden here, so the export of this check's pages sits at the end of the bar
  const exportPages = el('button', BUTTON_SM);
  exportPages.type = 'button';
  exportPages.dataset.previewNote = 'Exporting these pages';
  exportPages.append(icon('download', 'size-icon-sm'), el('span', '', 'Export'));
  barControls.classList.add('ml-auto');
  barControls.replaceChildren(exportPages);
  search.placeholder = 'Search pages';

  // Two short lines side by side, the label in the line itself: the pages are the work, so the text stays out of their way.
  // Where the check was found and the sample note are badges in the bar above, each with its tooltip.
  const text = (heading, body) => {
    const line = el('p', 'min-w-0 type-body text-foreground');
    line.append(el('span', 'type-body-strong', `${heading}: `), body);
    return line;
  };
  const grid = el('div', 'grid gap-x-8 gap-y-1 md:grid-cols-2');
  grid.append(text('Why it matters', result.note ? `${result.why} ${result.note}` : result.why), text('How to fix it', result.fix));
  about.replaceChildren(grid);
  about.classList.remove('hidden');

  // A new check starts on its first page, and so does a new search
  const key = `${result.id}:${needle}`;
  if (pagedIssue !== key) {
    pagedIssue = key;
    pageIndex = 0;
  }
  const from = pageIndex * PAGE_SIZE;
  const rows = visible.slice(from, from + PAGE_SIZE);
  shown = detailTable(site, result, rows, visible);
  scroller.replaceChildren(shown, empty);
  showEmpty(visible.length === 0 ? (result.findings.length === 0 ? 'No pages have this issue' : 'No pages match') : null, result.findings.length === 0 ? 'The check ran on this crawl and passed.' : 'Change the search.', result.findings.length === 0 ? { label: 'All issues', run: () => set({ issue: '', search: '' }) } : { label: 'Clear search', run: () => set({ search: '' }) });

  footer.className = `${visible.length === 0 ? 'hidden ' : ''}flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle px-3 py-2`;
  footText.className = 'type-meta num';
  footText.textContent = `Showing ${formatInteger(from + 1)} to ${formatInteger(from + rows.length)} of ${plural(visible.length, 'page')}`;
  footNote.className = 'type-meta';
  footNote.textContent = `Crawl of ${currentCrawl().when.replace(/^(\d+) (\w+) \d{4}$/, '$2 $1')}`;
  const pager = el('div', 'ml-auto flex items-center gap-2');
  [['chevron-left', 'Previous page', pageIndex === 0, -1], ['chevron-right', 'Next page', from + PAGE_SIZE >= visible.length, 1]].forEach(([name, label, off, step]) => {
    const button = el('button', `size-control-sm shrink-0 rounded-md border border-border bg-surface inline-flex items-center justify-center text-foreground ${off ? 'text-foreground-disabled' : 'hover:bg-surface-hover'} focus-visible:focus-ring`);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.dataset.tip = label;
    if (off) button.setAttribute('aria-disabled', 'true');
    button.append(icon(name, 'size-icon-sm'));
    button.addEventListener('click', () => {
      if (off) return;
      pageIndex += step;
      render();
    });
    pager.append(button);
  });
  footer.replaceChildren(footText, footNote, pager);
}

/** The pages of one check (the app's CheckView table). */
function detailTable(site, result, rows) {
  const wrap = el('table', 'w-full min-w-max');
  wrap.setAttribute('aria-label', `Pages: ${result.name}`);
  wrap.append(el('caption', 'sr-only', `Pages of ${result.name}`));
  const head = el('tr');
  [['Page', 'min-w-64'], ['What was found', 'min-w-64'], ['Clicks', '', 'Google Search clicks on the page in the last 28 days, from Search Console'], ['Status', ''], ['Tier', ''], ['Links in', '', 'Pages of the site that link to this page, any placement']].forEach(([label, className, tip]) => {
    const th = el('th', `${LIST_HEAD} ${className}`, label);
    th.scope = 'col';
    if (tip) th.dataset.tip = tip;
    head.append(th);
  });
  const thead = el('thead', 'bg-surface-subtle');
  thead.append(head);
  const body = el('tbody');
  body.append(...rows.map(({ page, detail, clicks }) => {
    // From a check, the drawer opens on its Issues tab and steps through the pages of this check
    const open = () => openInspector(page.id, 'issues', () => rows.map((entry) => entry.page.id));
    const row = el('tr', 'h-row-compact cursor-pointer bg-surface hover:bg-surface-hover');
    row.addEventListener('click', (event) => {
      if (!event.target.closest('button, a')) open();
    });
    const first = el('th', `${LIST_CELL} text-left font-normal`);
    first.scope = 'row';
    const button = el('button', 'flex max-w-full min-w-0 items-center rounded-sm text-left outline-none focus-visible:focus-ring');
    button.type = 'button';
    button.setAttribute('aria-label', `Open ${page.path}`);
    button.addEventListener('click', open);
    button.append(el('span', 'block max-w-sm truncate font-mono type-table text-foreground', page.path));
    button.dataset.tip = page.title ? `${page.title} (${HOST}${page.path})` : `${HOST}${page.path}`;
    first.append(button);
    const found = el('td', `${LIST_CELL} type-table text-foreground-secondary`);
    if (detail) found.append(el('span', 'block max-w-lg truncate', detail));
    else found.append(NA('No detail for this page'));
    const clickCell = el('td', LIST_CELL);
    clickCell.append(el('span', `num type-table ${clicks > 0 ? 'text-foreground' : 'text-foreground-tertiary'}`, formatInteger(clicks)));
    const status = el('td', LIST_CELL);
    if (page.status === 200) status.append(el('span', 'num type-table text-foreground-secondary', '200'));
    else status.append(statusBadge(page));
    const tier = el('td', LIST_CELL);
    tier.append(tierBadge(tierIdOf(page)));
    row.append(first, found, clickCell, status, tier, el('td', `${LIST_CELL} num type-table text-foreground`, formatInteger(site.ins(page.id, 'all').length)));
    return row;
  }));
  wrap.append(thead, body);
  return wrap;
}

// -------------------------------------------------------------------------------------------------
// Drawing

/** Crawl now in the Sync slot of the top bar and the Export menu after it. The crawl is the page's own, so its date is in the tooltip. */
function renderTopBar() {
  const crawl = currentCrawl();
  const now = topBarButton('refresh-cw', 'Crawl now', { tip: `Crawl now. Last crawl ${crawl.when.replace(/^(\d+) (\w+) \d{4}$/, '$2 $1')}` });
  now.dataset.previewNote = 'Crawl now';
  const exportMenu = topBarMenuButton('download', 'Export', [{ iconName: 'file-chart-column', label: 'Excel workbook', run: () => ui.toast({ title: 'The Excel workbook is not in this preview', description: 'The export is built in the app.', tone: 'info' }) }, { iconName: 'download', label: 'Export this table (CSV)', run: () => ui.toast({ title: 'Exporting this table', tone: 'info' }) }]);
  setTopBarActions('issues', [now, exportMenu]);
}

function render() {
  if (ui.currentRoute().view !== 'issues') return;
  const data = audit();
  const crawl = currentCrawl();
  crawlLine.textContent = `${HOST.replace(/^https?:\/\//, '')}, crawl of ${crawl.when.replace(/^(\d+) (\w+) \d{4}$/, '$2 $1')}, ${plural(crawl.pages, 'page')}`;
  if (search.value !== state.search) search.value = state.search;
  renderStrip(data.totals);
  renderTabs(data.totals.found);
  const open = data.results.find((result) => result.id === state.issue && result.kind !== 'link');
  renderFilters();
  renderTopBar();
  // The toolbar and the strip are about the whole site: with one check open they only push its pages down the screen.
  // The check's bar carries what is still needed (where it was found, Export), and the footer names the crawl.
  [toolbar, stripGroup].forEach((node) => node.classList.toggle('hidden', Boolean(open)));
  if (open) renderDetail(data, open);
  else renderList(data);
  scroller.scrollTop = 0;
}

function show(section) {
  state.tab = knownTab(section);
  readUrl();
  // A check belongs to one tab: an address that names a check of the other tab shows this tab's list
  const named = audit().results.find((result) => result.id === state.issue);
  if (named && named.tab !== state.tab) {
    state.issue = '';
    writeUrl();
  }
  render();
}

window.addEventListener('preview-route', (event) => {
  if (event.detail.view === 'issues') show(event.detail.section);
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from !== 'issues') return;
  clearTopBarActions('issues');
  closeInspector();
  history.replaceState(null, '', location.pathname + location.hash);
});

function start() {
  if (ui.currentRoute().view === 'issues') show(ui.currentRoute().section);
}
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
