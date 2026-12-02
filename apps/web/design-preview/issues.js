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
 * The stored crawl holds no clicks, visits, ranks or citations, so those checks and every Clicks figure are sample data
 * here: they show a "Sample data" badge and stay out of the strip and the tab counts.
 */
import { formatInteger, formatPercent } from './vendor/format/number.js';
import { SEVERITIES, SOURCES, TABS } from './issues-data.js';
import { audit } from './issues-audit.js';
import { createSelect } from './aiov-controls.js';
import { HOST } from './il-data-source.js';
import { currentCrawl, flagBadge, statusBadge, tierBadge, tierIdOf } from './il-model.js';
import { closeInspector, openInspector } from './il-drawer.js';
import { isConflict, keywordRows } from './canni-data.js';
import { el, icon } from './aiov-parts.js';
import { checkbox } from './prompts-parts.js';
import { na } from './tables.js';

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
const BUTTON = 'h-control px-3 rounded-md border border-border bg-surface flex items-center gap-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const BUTTON_SM = 'h-control-sm px-2 rounded-md border border-border bg-surface flex items-center gap-1.5 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover focus-visible:focus-ring';
const HEADER = 'sticky top-0 z-(--z-table-header) h-row-header border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left type-label text-foreground-secondary not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';
const SAMPLE_BADGE = 'h-badge inline-flex shrink-0 items-center px-1.5 rounded-sm border border-dashed border-border-strong type-label text-foreground-secondary whitespace-nowrap';
const SAMPLE_WHY = 'The stored crawl did not keep this field, so the pages are picked for the preview and stay out of the totals';

const severityOf = (id) => SEVERITIES.find((severity) => severity.id === id);
function severityBadge(id) {
  const severity = severityOf(id);
  const badge = flagBadge({ label: severity.label, tone: severity.tone });
  badge.dataset.tip = severity.what;
  return badge;
}
function sampleBadge(why = SAMPLE_WHY) {
  const badge = el('span', SAMPLE_BADGE, 'Sample data');
  badge.dataset.tip = why;
  return badge;
}
const sourceOf = (id) => SOURCES.find((source) => source.id === id);
const CLICKS_WHAT = 'Google Search clicks on the pages with this issue in the last 28 days, from Search Console';
const CLICKS_SAMPLE = 'The sample crawl has no Search Console numbers, so every Clicks figure on this page is illustrative';

// -------------------------------------------------------------------------------------------------
// Toolbar: the crawl on the left, Crawl now and Export on the right

const title = el('h1', 'sr-only', 'Issues');
const foundBy = createSelect({ name: 'Found by', options: FOUND_BY, get: () => state.source, set: (id) => set({ source: id }), width: 'min-w-56', triggerWidth: 'sm:w-52' });
const foundByWrap = el('div', 'w-full shrink-0 sm:w-auto');
foundByWrap.append(foundBy.trigger);
const crawlLine = el('p', 'min-w-0 flex-1 truncate type-meta');
const crawlNow = el('button', BUTTON);
crawlNow.type = 'button';
crawlNow.dataset.previewNote = 'Crawl now';
crawlNow.append(icon('refresh-cw', 'size-icon-sm'), el('span', '', 'Crawl now'));
const exportButton = el('button', BUTTON);
exportButton.type = 'button';
exportButton.dataset.previewNote = 'Exporting this table';
exportButton.append(icon('download', 'size-icon-sm'), el('span', '', 'Export'));
const toolbar = el('section', 'flex flex-wrap items-center gap-x-4 gap-y-2');
toolbar.setAttribute('aria-label', 'Crawl and actions');
const actions = el('div', 'flex items-center gap-3');
actions.append(crawlNow, exportButton);
toolbar.append(foundByWrap, crawlLine, actions);

// -------------------------------------------------------------------------------------------------
// MetricStrip: six measures on one line each, the figure at the right, the definition in the tooltip

const strip = el('dl', 'grid grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6 gap-px overflow-hidden rounded-lg border border-border bg-border-subtle');
const stripGroup = el('div', '@container');
stripGroup.setAttribute('role', 'group');
stripGroup.setAttribute('aria-label', 'Measures');
stripGroup.append(strip);

function stripItem({ label, value, hint }) {
  const item = el('div', 'flex h-control min-w-0 items-center gap-2 bg-surface px-3');
  const dt = el('dt', 'min-w-0 flex-1 truncate type-meta text-foreground-secondary', label);
  const dd = el('dd', 'flex shrink-0 items-center gap-1.5 rounded-sm outline-none focus-visible:focus-ring-inset');
  dd.append(el('span', 'num type-body-strong text-foreground', value));
  dd.tabIndex = 0;
  dd.dataset.tip = hint;
  dd.setAttribute('aria-label', `${label}: ${value}. ${hint}`);
  item.dataset.tip = hint;
  item.append(dt, dd);
  return item;
}

function renderStrip(totals) {
  const share = (n) => (totals.pages > 0 ? formatPercent(n / totals.pages, { decimals: 0 }) : 'n/a');
  const once = 'A page with several issues counts once.';
  strip.replaceChildren(
    stripItem({ label: 'Pages crawled', value: formatInteger(totals.pages), hint: 'Every address the crawl in view found: pages, redirects and errors.' }),
    stripItem({ label: 'Pages with an issue', value: formatInteger(totals.withIssue), hint: `${share(totals.withIssue)} of the pages crawled have at least one issue of any severity. ${once}` }),
    stripItem({ label: 'Pages with an error', value: formatInteger(totals.error), hint: `${severityOf('error').what} ${once}` }),
    stripItem({ label: 'Pages with a warning', value: formatInteger(totals.warning), hint: `${severityOf('warning').what} ${once}` }),
    stripItem({ label: 'Pages with a notice', value: formatInteger(totals.notice), hint: `${severityOf('notice').what} ${once}` }),
    stripItem({ label: 'Checks passed', value: `${formatInteger(totals.passed)} of ${formatInteger(totals.checks)}`, hint: 'Checks that ran on this crawl and found no page. Checks marked Sample data are not counted.' }),
  );
}

// -------------------------------------------------------------------------------------------------
// Tabs, in the route; they sit at the start of the panel's toolbar

const tabs = el('div', 'inline-flex shrink-0');
tabs.setAttribute('role', 'tablist');
tabs.setAttribute('aria-label', 'Issue types');
const tabLinks = Object.fromEntries(TABS.map((tab, index) => [tab.id, Object.assign(el('a', ''), { href: index === 0 ? '#/issues' : `#/issues/${tab.id}` })]));
tabs.append(...Object.values(tabLinks));

function renderTabs(found) {
  TABS.forEach((tab, index) => {
    const link = tabLinks[tab.id];
    const on = state.tab === tab.id;
    link.className = `inline-flex h-control-sm shrink-0 items-center justify-center gap-1.5 border px-2.5 select-none focus-visible:relative focus-visible:focus-ring-inset ${index === 0 ? 'rounded-l-md' : '-ml-px rounded-r-md'} ${on ? 'relative border-primary bg-primary-subtle text-primary-text type-body-strong' : 'border-border bg-surface text-foreground-secondary type-body hover:bg-surface-hover hover:text-foreground'}`;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-selected', String(on));
    const badge = el('span', 'inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-neutral-subtle px-1 type-label num text-neutral-text', formatInteger(found[tab.id]));
    badge.setAttribute('aria-hidden', 'true');
    link.replaceChildren(el('span', '', tab.label), badge, el('span', 'sr-only', `, ${plural(found[tab.id], 'issue')} found`));
  });
}

// -------------------------------------------------------------------------------------------------
// The panel: toolbar, the text of an open check, table, empty state, footer

const panel = el('section', 'flex min-h-96 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface');
const panelBar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
const barLead = el('div', 'flex min-w-0 items-center gap-3');
const barDivider = el('span', 'hidden h-5 border-l border-border md:block');
barDivider.setAttribute('aria-hidden', 'true');
const searchWrap = el('div', 'flex h-control-sm w-64 max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
const search = el('input', 'h-full min-w-0 flex-1 bg-transparent type-input-touch text-foreground outline-none placeholder:text-foreground-tertiary md:type-body');
search.type = 'search';
search.maxLength = 200;
search.setAttribute('aria-label', 'Search in table');
searchWrap.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), search);
// The text is kept as typed (a trimmed copy would be written back over the box and eat the space between two words)
search.addEventListener('input', () => set({ search: search.value }));
const barControls = el('div', 'flex flex-wrap items-center gap-3');
panelBar.append(barLead, barDivider, searchWrap, barControls);

const about = el('div', 'hidden shrink-0 border-b border-border-subtle px-3 py-2');
const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
const table = el('table', 'w-full table-fixed border-separate border-spacing-0 type-table');
const colgroup = el('colgroup');
const thead = el('thead');
const tbody = el('tbody');
table.append(colgroup, thead, tbody);
const empty = el('div', 'hidden flex-col items-center gap-2 px-4 py-12 text-center');
scroller.append(table, empty);
const footer = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle px-3 py-2');
const footText = el('span', 'type-meta num');
const footNote = el('span', 'ml-auto type-meta');
footer.append(footText, footNote);
panel.append(panelBar, about, scroller, footer);
// The page title is outside the toolbar: the toolbar and the strip are hidden while one check is open
view.replaceChildren(title, toolbar, stripGroup, panel);

function setColumns(specs) {
  colgroup.replaceChildren(...specs.map((spec) => {
    const col = el('col');
    if (spec.width) col.style.width = `${spec.width}px`;
    return col;
  }));
  table.style.minWidth = `${specs.reduce((total, spec) => total + (spec.width ?? spec.min), 0)}px`;
  const row = el('tr');
  specs.forEach((spec) => {
    const th = el('th', `${HEADER} ${spec.right ? 'text-right' : ''}`);
    th.scope = 'col';
    if (spec.label) th.append(el('span', '', spec.label));
    else th.append(el('span', 'sr-only', spec.hidden));
    if (spec.sample) {
      const badge = sampleBadge(spec.sample);
      badge.classList.add('ml-2');
      badge.dataset.keepCase = '';
      th.append(badge);
    }
    if (spec.tip) th.dataset.tip = spec.tip;
    row.append(th);
  });
  thead.replaceChildren(row);
}

function showEmpty(heading, text, action) {
  table.classList.toggle('hidden', heading !== null);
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

/** A row that opens something: the whole row takes the click, the button in its first cell takes the keyboard. */
function rowShell(label, open) {
  const row = el('tr', 'group h-row cursor-pointer bg-surface hover:bg-surface-hover');
  row.addEventListener('click', (event) => {
    if (!event.target.closest('button')) open();
  });
  const button = el('button', 'flex min-w-0 max-w-full items-center gap-2 rounded-sm text-left outline-none focus-visible:focus-ring');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.addEventListener('click', open);
  return { row, button };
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

const LIST_COLUMNS = [
  { label: 'Issue', min: 340 },
  { label: 'Severity', width: 104 },
  { label: 'Found by', width: 144, tip: 'The data the check comes from' },
  { label: 'Pages', width: 152, right: true, tip: 'Pages with this issue' },
  { label: 'Clicks', width: 176, right: true, tip: CLICKS_WHAT, sample: CLICKS_SAMPLE },
  { label: 'Example', width: 200 },
  { hidden: 'Open', width: 44 },
];

function renderList({ results, totals }) {
  const needle = state.search.trim().toLowerCase();
  const inTab = results.filter((result) => result.tab === state.tab);
  const visible = inTab.filter((result) => (state.severity === 'all' || result.severity === state.severity) && (state.source === 'all' || result.source === state.source) && (state.passed || countOf(result) > 0) && (needle === '' || `${result.name} ${result.category}`.toLowerCase().includes(needle)));

  barLead.replaceChildren(tabs);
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

  setColumns(LIST_COLUMNS);
  const rows = [];
  visible.forEach((result, index) => {
    if (result.category !== visible[index - 1]?.category) {
      const group = el('tr');
      const th = el('th', 'h-7 border-b border-border-subtle bg-surface-subtle px-3 text-left align-middle font-normal type-label text-foreground-secondary', result.category);
      th.colSpan = LIST_COLUMNS.length;
      group.append(th);
      rows.push(group);
    }
    rows.push(checkRow(result, totals));
  });
  tbody.replaceChildren(...rows);
  table.setAttribute('aria-label', `${TABS.find((tab) => tab.id === state.tab).label} checks`);
  showEmpty(visible.length === 0 ? 'No checks match' : null, 'Change the search, the severity or where the check is found, or show the passed checks.', {
    label: 'Clear filters',
    run: () => set({ severity: DEFAULTS.severity, source: DEFAULTS.source, search: '', passed: true }),
  });

  footText.textContent = `${plural(visible.length, 'check')} of ${formatInteger(inTab.length)} on this tab`;
  footNote.textContent = 'Rows and columns marked Sample data are illustrative and stay out of the totals.';
}

function checkRow(result, totals) {
  const count = countOf(result);
  const link = result.kind === 'link';
  const open = () => (link ? (location.hash = result.link.href) : set({ issue: result.id, search: '' }));
  const { row, button } = rowShell(`Open ${result.name}`, open);
  button.append(el('span', `truncate ${count > 0 ? 'text-foreground' : 'text-foreground-secondary'}`, result.name));
  // The name comes first in the tooltip: a long one is cut off in the cell
  button.dataset.tip = `${result.name}. ${result.why}`;
  const first = el('td', CELL);
  first.append(button);

  const severity = el('td', CELL);
  severity.append(severityBadge(result.severity));

  const source = sourceOf(result.source);
  const found = el('td', `${CELL} text-foreground-secondary`);
  const where = el('span', 'block truncate', source.label);
  where.dataset.tip = source.what;
  found.append(where);

  const pages = el('td', `${CELL} text-right`);
  const figure = el('span', 'inline-flex items-center justify-end gap-2');
  if (result.kind === 'sample') figure.append(sampleBadge());
  const number = el('span', `num ${count > 0 ? 'type-body-strong text-foreground' : 'text-foreground-tertiary'}`, link ? plural(count, 'keyword') : formatInteger(count));
  if (!link && totals.pages > 0) number.dataset.tip = `${formatPercent(count / totals.pages, { decimals: count > 0 && count / totals.pages < 0.005 ? 1 : 0 })} of the ${formatInteger(totals.pages)} pages crawled`;
  figure.append(number);
  pages.append(figure);

  const clicks = el('td', `${CELL} text-right num ${result.clicks > 0 ? 'text-foreground' : 'text-foreground-tertiary'}`);
  if (link) clicks.append(na('Counted in keywords from the daily rank checks, not in pages'));
  else clicks.textContent = formatInteger(result.clicks);

  const example = el('td', `${CELL} text-foreground-secondary`);
  if (link) example.append(el('span', 'truncate', 'Found by the rank checks, on its own page'));
  else if (count === 0) {
    const ok = el('span', 'inline-flex items-center gap-1.5');
    ok.append(icon('circle-check', 'size-icon-sm text-positive-text'), el('span', '', 'Passed'));
    example.append(ok);
  } else {
    const path = el('span', 'block truncate', result.findings[0].page.path);
    path.dataset.tip = result.findings[0].page.path;
    example.append(path);
  }

  const go = el('td', `${CELL} text-foreground-tertiary`);
  go.append(icon(link ? 'arrow-up-right' : 'chevron-right', 'size-icon-sm'));
  row.append(first, severity, found, pages, clicks, example, go);
  return row;
}

// -------------------------------------------------------------------------------------------------
// One check: what it is, how to fix it, and the pages it found

const DETAIL_COLUMNS = [
  { label: 'Page', min: 264 },
  { label: 'What was found', width: 264 },
  { label: 'Clicks', width: 168, right: true, tip: 'Google Search clicks on the page in the last 28 days, from Search Console. The pages with the most clicks come first', sample: CLICKS_SAMPLE },
  { label: 'Status', width: 96 },
  { label: 'Tier', width: 112 },
  { label: 'Links in', width: 96, right: true, tip: 'Pages of the site that link to this page, any placement' },
];

function renderDetail({ site }, result) {
  const needle = state.search.trim().toLowerCase();
  const visible = result.findings.filter(({ page }) => needle === '' || `${page.path} ${page.title}`.toLowerCase().includes(needle));

  const back = el('button', BUTTON_SM);
  back.type = 'button';
  back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', 'All issues'));
  back.addEventListener('click', () => set({ issue: '', search: '' }));
  const name = el('h2', 'min-w-0 truncate type-body-strong text-foreground', result.name);
  name.dataset.tip = result.name;
  const source = sourceOf(result.source);
  const where = flagBadge({ label: `Found by: ${source.label}`, tone: 'neutral' });
  where.dataset.tip = source.what;
  barLead.replaceChildren(back, name, severityBadge(result.severity), where);
  if (result.kind === 'sample') barLead.append(sampleBadge());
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

  setColumns(DETAIL_COLUMNS);
  table.setAttribute('aria-label', `Pages: ${result.name}`);
  tbody.replaceChildren(...visible.map(({ page, detail, clicks }) => {
    // From a check, the drawer opens on its Issues tab and steps through the pages of this check
    const { row, button } = rowShell(`Open ${page.path}`, () => openInspector(page.id, 'issues', () => visible.map((entry) => entry.page.id)));
    button.append(el('span', 'truncate text-foreground', page.path));
    button.dataset.tip = page.title ? `${page.title} (${HOST}${page.path})` : `${HOST}${page.path}`;
    const first = el('td', CELL);
    first.append(button);
    const found = el('td', `${CELL} text-foreground-secondary`);
    if (detail) {
      const line = el('span', 'block truncate', detail);
      line.dataset.tip = detail;
      found.append(line);
    } else found.append(na('Not kept in the stored crawl'));
    const status = el('td', CELL);
    status.append(statusBadge(page));
    const tier = el('td', CELL);
    tier.append(tierBadge(tierIdOf(page)));
    row.append(first, found, el('td', `${CELL} text-right num ${clicks > 0 ? 'text-foreground' : 'text-foreground-tertiary'}`, formatInteger(clicks)), status, tier, el('td', `${CELL} text-right num text-foreground`, formatInteger(site.ins(page.id, 'all').length)));
    return row;
  }));
  if (result.findings.length === 0) showEmpty('No pages have this issue', 'The check ran on this crawl and passed.', { label: 'All issues', run: () => set({ issue: '', search: '' }) });
  else showEmpty(visible.length === 0 ? 'No pages match' : null, 'Change the search.', { label: 'Clear search', run: () => set({ search: '' }) });

  footText.textContent = `${plural(visible.length, 'page')} of ${formatInteger(result.findings.length)}`;
  footNote.textContent = `${result.kind === 'sample' ? 'Sample data: not counted in the totals. ' : ''}Crawl of ${currentCrawl().when}.`;
}

// -------------------------------------------------------------------------------------------------
// Drawing

function render() {
  if (ui.currentRoute().view !== 'issues') return;
  const data = audit();
  const crawl = currentCrawl();
  crawlLine.textContent = `${HOST} · crawl of ${crawl.when} · ${plural(crawl.pages, 'page')}`;
  if (search.value !== state.search) search.value = state.search;
  renderStrip(data.totals);
  renderTabs(data.totals.found);
  const open = data.results.find((result) => result.id === state.issue && result.kind !== 'link');
  foundBy.refresh();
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
  closeInspector();
  history.replaceState(null, '', location.pathname + location.hash);
});

function start() {
  if (ui.currentRoute().view === 'issues') show(ui.currentRoute().section);
}
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
