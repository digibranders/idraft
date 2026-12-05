/* global document, window, location, CSS, setTimeout */
/**
 * Rankings, grouped (a mock for the owner's review): the Eventus Security keywords in the table of the Rankings
 * page, laid out as the app's Keywords page is (features/rankings, components/app/data-table): the columns and widths of
 * the app, and a view switch in the table toolbar between "By group" (a group is a row with its own numbers, the
 * chevron opens its keywords in place) and "All keywords". Everything on the page works: country, filter, columns,
 * export, More, Add keywords and Import, selection with bulk actions, the menus of rows and groups, and the drawers.
 * A reload starts from the fixtures again. Reached at #/keywords, the page the sidebar's Keywords links to.
 */
import { UNGROUPED, archiveKeywords, deleteKeywords, store, usedCountries } from './kw-grouped-data.js';
import { icon } from './perf-ui.js';
import { confirmDialog } from './kw-dialog.js';
import { el } from './prompts-parts.js';
import { intentBadges } from './intent-badges.js';
import { ALL_COUNTRIES, FIRST_COMPETITOR, addScope, best, buckets, columnsFor, clicks, impressions, derived, groupOf, intentsOf, isRank, measures, monthly, plural, refresh, setRenderer, shown, state, competitorRank } from './kw-grouped-model.js';
import { DANGER, GHOST, ICON_SM, LINK as LINK_SM, PRIMARY, SECONDARY, SIZE_SM, aioCell, brandsCell, button, checkbox, featuresCell, gscCell, iconButton, rankCell, segmented, sparkline } from './kw-grouped-cells.js';
import { openAdd, openMove } from './kw-grouped-dialogs.js';
import { openGroup, openKeyword, redrawDrawer } from './kw-grouped-drawer.js';
import { bindPages, closePages, pagesOf } from './kw-grouped-pages.js';
import { addMenu, checkNow, columnOptionsMenu, columnsMenu, countryMenu, densityMenu, exportItems, exportMenu, filterMenu, groupMenu, keywordMenu, moreMenu, sortMenu } from './kw-grouped-menus.js';

const view = document.querySelector('[data-view="keywords"]');

/** How many keywords open under a group before "Show more": the rest are one click away. */
const CHILD_LIMIT = 8;
const DEVICES = [
  ['desktop', 'Desktop', 'monitor'],
  ['mobile', 'Mobile', 'smartphone'],
];
const KEYWORD_COLUMN = 340;
const CELL = 'border-b border-border-subtle px-3 align-middle bg-inherit';
/** A cell that has no padding of its own: the checkbox and the actions. */
const BARE = 'border-b border-border-subtle align-middle bg-inherit';
const rowHeight = () => (state.density === 'compact' ? 'h-row-compact' : 'h-row');

// -------------------------------------------------------------------------------------------------
// Cells

/** "Nov 3, 06:40" as "Nov 3": the table says the day, not the time. */
const dateOnly = (text) => text.replace(/,\s*\d{1,2}:\d{2}.*$/, '');
const muted = (text) => el('span', 'text-foreground-tertiary', text);
const num = (text) => el('span', 'num', text);
const clip = (text, className = '') => el('span', `block truncate ${className}`, text);
const money = (value) => `$${value.toFixed(2)}`;
const count = (value) => value.toLocaleString('en-US');

function td(content, className = '') {
  const cell = el('td', `${className.includes('px-0') ? BARE : CELL} ${className}`);
  if (content !== null && content !== undefined) cell.append(content);
  return cell;
}

const pending = (keyword) => keyword.ranks[state.device] === 'p';
const unknown = (keyword) => pending(keyword) || keyword.volume === 0;
const waiting = (keyword) => muted(pending(keyword) ? 'Pending' : 'No data');

/** The keyword's search volume over the last 12 months, whatever its rank: the column is about demand, not position. */
function trendCell(keyword) {
  const months = monthly(keyword);
  const text = (value) => count(value);
  const label = keyword.volume === 0 ? 'Search volume trend: no monthly volumes yet' : `Search volume trend, last 12 months: from ${text(months[0])} to ${text(months.at(-1))}, peak ${text(Math.max(...months))}`;
  return sparkline(keyword.volume === 0 ? [] : months, label);
}

function menuButton(label, attach, always) {
  const node = el('button', `${GHOST} size-6 px-0 ${always ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100'}`);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.append(icon('ellipsis', 'shrink-0 size-icon-sm'));
  attach(node);
  return node;
}

// -------------------------------------------------------------------------------------------------
// Rows

function selectCell(label, ids, tone) {
  const chosen = ids.filter((id) => state.selected.has(id)).length;
  const cell = el('td', `${BARE} sticky left-0 z-(--z-pinned-cell) w-10 px-0 ${tone}`);
  const { wrap, box } = checkbox(label, ids.length > 0 && chosen === ids.length, chosen > 0 && chosen < ids.length);
  box.dataset.pick = ids.join(',');
  cell.append(el('div', 'flex min-w-0 flex-col items-center justify-center', ''));
  cell.firstChild.append(wrap);
  return cell;
}

function keywordRow(keyword, columns, grouped) {
  const info = derived(keyword);
  const chosen = state.selected.has(keyword.id);
  const row = el('tr', `group ${rowHeight()} cursor-default ${chosen ? 'bg-surface-selected' : 'bg-surface'} hover:bg-surface-hover font-normal`);
  row.dataset.keyword = keyword.id;
  const name = el('th', `${CELL} sticky left-10 z-(--z-pinned-cell) ${grouped ? 'pl-10' : 'pl-3'} pr-3 text-left font-normal`);
  name.scope = 'row';
  const line = el('span', 'relative flex min-w-0 items-center justify-between gap-1.5 bg-inherit');
  const text = el('span', 'flex min-w-0 items-center gap-1.5');
  text.append(el('span', 'block min-w-0 truncate text-foreground', keyword.keyword));
  line.append(text);
  if (info.url) {
    const total = pagesOf(keyword).length;
    const link = el('button', 'flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-foreground-muted hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring');
    link.type = 'button';
    link.dataset.pages = keyword.id;
    link.setAttribute('aria-haspopup', 'dialog');
    link.setAttribute('aria-expanded', 'false');
    link.setAttribute('aria-label', `Pages ranking for ${keyword.keyword}${total > 1 ? `: ${total} pages` : ''}`);
    link.append(icon('link', 'shrink-0 size-icon'));
    if (total > 1) link.append(el('span', 'num type-micro text-warning-text', String(total)));
    const trailing = el('span', 'shrink-0');
    trailing.append(link);
    line.append(trailing);
  }
  name.append(line);
  const top = best(keyword);
  const cells = {
    country: () => td(clip(keyword.country)),
    rank: () => td(pending(keyword) ? el('span', 'flex items-center gap-2', '') : rankCell(keyword, state.device)),
    url: () => td(info.url ? clip(info.url.replace('https://', ''), 'text-link') : muted('Not known')),
    volume: () => td(unknown(keyword) ? waiting(keyword) : num(count(keyword.volume))),
    clicks: () => td(unknown(keyword) ? waiting(keyword) : gscCell(clicks(keyword), buckets(keyword, 'clicks'), 'clicks')),
    impressions: () => td(unknown(keyword) ? waiting(keyword) : gscCell(impressions(keyword), buckets(keyword, 'impressions'), 'impressions')),
    kd: () => td(pending(keyword) || keyword.kd === null ? waiting(keyword) : num(String(keyword.kd))),
    cpc: () => td(pending(keyword) || !keyword.cpc ? waiting(keyword) : num(money(keyword.cpc))),
    brands: () => td(pending(keyword) ? waiting(keyword) : brandsCell(keyword)),
    competitor: () => td(competitorCell(keyword)),
    intent: () => td(pending(keyword) ? muted('Pending') : intentBadges(intentsOf(keyword))),
    features: () => td(featuresCell(info)),
    aio: () => td(aioCell(info)),
    trend: () => td(trendCell(keyword)),
    priority: () => td(num(String(keyword.priority))),
    group: () => td(keyword.group ? clip(keyword.group) : muted('None')),
    tags: () => td(muted('None')),
    best: () => td(top === Infinity ? muted('Not known') : num(String(top))),
    updated: () => td(el('span', 'num text-foreground-tertiary', dateOnly(info.updated))),
    added: () => td(el('span', 'num text-foreground-tertiary', dateOnly(info.added))),
  };
  row.append(selectCell(`Select ${keyword.keyword}, ${keyword.country}`, [keyword.id], ''), name, ...columns.map((column) => cells[column.id]()));
  if (grouped) row.append(td(menuButton(`Actions for ${keyword.keyword}`, (node) => keywordMenu(node, keyword), false), 'px-0 text-center'));
  return row;
}

/** A competitor's rank: its colour, then the rank, as feature-cells.tsx draws it. */
function competitorCell(keyword) {
  const rank = competitorRank(keyword, FIRST_COMPETITOR);
  if (rank === null) return muted('Not tracked');
  const line = el('span', 'flex items-center gap-1.5');
  const box = el('span', 'inline-flex w-7 shrink-0 items-center justify-end text-right');
  box.append(el('span', 'num text-foreground', String(rank)));
  line.append(el('span', 'size-2 shrink-0 rounded-2xs bg-chart-2'), box);
  return line;
}

function groupRow(group, items, columns) {
  const open = state.expanded.has(group.name) || state.search !== '';
  const m = measures(items);
  const ids = items.map((keyword) => keyword.id);
  const row = el('tr', `group ${rowHeight()} cursor-default bg-surface-subtle type-body-strong hover:bg-surface-hover`);
  row.dataset.group = group.name;
  const name = el('th', `${CELL} sticky left-10 z-(--z-pinned-cell) px-3 text-left type-body-strong`);
  name.scope = 'row';
  const line = el('span', 'flex min-w-0 items-center gap-2');
  const toggle = el('button', 'flex size-5 shrink-0 items-center justify-center rounded-sm text-foreground-tertiary hover:text-foreground focus-visible:focus-ring');
  toggle.type = 'button';
  toggle.dataset.toggle = group.name;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', `${open ? 'Collapse' : 'Expand'} ${group.name} group, ${plural(items.length, 'keyword')}`);
  toggle.append(icon('chevron-right', `shrink-0 size-icon-sm transition-transform ${open ? 'rotate-90' : ''}`));
  const movers = [m.up > 0 ? `↑${m.up}` : '', m.down > 0 ? `↓${m.down}` : ''].filter(Boolean).join(' ');
  const words = el('span', 'min-w-0 flex-1');
  words.title = `${plural(m.count, 'keyword')}${m.countries > 1 ? `, ${m.countries} locations` : ''}${movers ? `, ${movers}` : ''}`;
  const inner = el('span', 'flex min-w-0 items-center gap-2');
  const badge = el('span', 'shrink-0 rounded-full bg-surface-hover px-2 num type-label font-normal text-foreground-secondary', String(m.count));
  badge.setAttribute('aria-label', plural(m.count, 'keyword'));
  inner.append(icon('folder', 'size-icon-sm shrink-0 text-foreground'), el('span', 'block min-w-0 truncate text-foreground', group.name), badge);
  words.append(inner);
  line.append(toggle, words);
  name.append(line);
  const figure = (text, muteIt = false) => td(el('span', `block truncate num ${muteIt ? 'text-foreground-tertiary' : ''}`, text));
  const cells = {
    country: () => td(),
    rank: () => figure(`${m[state.device].top10} in top 10`, m[state.device].top10 === 0),
    url: () => td(),
    volume: () => figure(count(m.volume)),
    clicks: () => td(gscCell(m.clicks, m.clicksTrend, 'clicks')),
    impressions: () => td(gscCell(m.impressions, m.impressionsTrend, 'impressions')),
    cpc: () => (m.cpc === null ? td(el('span', 'block truncate text-foreground-tertiary', 'Unknown')) : figure(money(m.cpc))),
    brands: () => td(),
    aio: () => figure(`${m.cited} cited`, m.cited === 0),
    priority: () => td(),
    best: () => td(),
    updated: () => td(m.updated === null ? el('span', 'block truncate text-foreground-tertiary', 'Not known') : el('span', 'block truncate num text-foreground-tertiary', dateOnly(m.updated))),
    added: () => td(),
  };
  row.append(selectCell(`Select ${group.name}, ${plural(items.length, 'keyword')}`, ids, ''), name, ...columns.map((column) => cells[column.id]()), td(menuButton(`Actions for ${group.name}`, (node) => groupMenu(node, group.name), true), 'px-0 text-center'));
  // The app sets the weight and size on every cell of a group row
  row.querySelectorAll('td, th').forEach((cell) => cell.classList.add('type-body-strong'));
  return row;
}

// -------------------------------------------------------------------------------------------------
// Order

const rankValue = (keyword, device) => (isRank(keyword.ranks[device]) ? keyword.ranks[device] : 1000);
const bestValue = (keyword) => (best(keyword) === Infinity ? 1000 : best(keyword));
const keywordKey = {
  name: (keyword) => keyword.keyword,
  rank: (keyword) => rankValue(keyword, state.device),
  volume: (keyword) => keyword.volume,
  clicks,
  impressions,
  kd: (keyword) => keyword.kd ?? -1,
  cpc: (keyword) => keyword.cpc,
  priority: (keyword) => keyword.priority,
  best: bestValue,
  updated: (keyword) => derived(keyword).updated,
  added: (keyword) => derived(keyword).added,
};

function sortKeywords(items) {
  const { key, dir } = state.mode === 'groups' ? { key: 'volume', dir: 'desc' } : state.sort;
  const read = keywordKey[key] ?? keywordKey.volume;
  const sign = dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => (read(a) > read(b) ? sign : read(a) < read(b) ? -sign : 0));
}

/** The groups in the order the sort menu chose, "Not grouped" last. */
function sortGroups(entries) {
  const value = {
    size: ([, members]) => -members.length,
    name: ([group]) => group.name.toLowerCase(),
    volume: ([, , m]) => -m.volume,
    rank: ([, , m]) => m.best,
  }[state.groupSort];
  const ungrouped = (entry) => (entry[0].name === UNGROUPED ? 1 : 0);
  return [...entries].sort((a, b) => ungrouped(a) - ungrouped(b) || (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0));
}

// -------------------------------------------------------------------------------------------------
// Table

/** A header: its words, with the sort arrow when the column sorts, and the options chevron that shows on hover. */
function headerContent(column, sortable) {
  const wrap = el('span', 'group/header relative flex min-w-0 items-center gap-1');
  const active = sortable && state.sort.key === column.sort;
  const label = el('span', `truncate type-table-header ${active ? 'text-foreground' : ''}`, column.label);
  if (sortable) {
    const trigger = el('button', 'flex min-w-0 items-center gap-1 rounded-sm');
    trigger.type = 'button';
    trigger.dataset.sort = column.sort;
    trigger.append(label);
    if (active) trigger.append(icon(state.sort.dir === 'asc' ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow', 'size-icon-sm shrink-0 text-foreground'));
    wrap.append(trigger);
  } else wrap.append(label);
  const options = el('span', 'pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 bg-surface-subtle opacity-0 group-focus-within/header:pointer-events-auto group-focus-within/header:opacity-100 group-hover/header:pointer-events-auto group-hover/header:opacity-100');
  const chevron = el('button', `${GHOST} size-6 px-0`);
  chevron.type = 'button';
  chevron.setAttribute('aria-label', `${column.label} column options`);
  chevron.append(icon('chevron-down', 'shrink-0 size-icon-sm'));
  columnOptionsMenu(chevron, column, sortable);
  options.append(chevron);
  wrap.append(options);
  return wrap;
}

function headerCell(column, sortable) {
  const th = el('th', 'sticky top-0 z-(--z-table-header) border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left not-last:border-r not-last:border-r-border-subtle');
  if (column.tip) th.dataset.tip = column.tip;
  if (sortable) th.setAttribute('aria-sort', state.sort.key === column.sort ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  th.append(headerContent(column, sortable));
  return th;
}

function emptyState(title, text, action) {
  const box = el('div', 'flex flex-col items-center gap-2 px-6 py-14 text-center');
  box.append(el('h3', 'type-section-title', title), el('p', 'type-body text-foreground-secondary max-w-md', text));
  if (action) box.append(action);
  return box;
}

function actionButton(label, run, primary = false) {
  const node = button(primary ? PRIMARY : SECONDARY, 'h-control px-3', [document.createTextNode(label)]);
  node.addEventListener('click', run);
  return node;
}

function tableBody(grouped, columns, items) {
  const body = el('tbody', '');
  if (!grouped) {
    sortKeywords(items).forEach((keyword) => body.append(keywordRow(keyword, columns, false)));
    return body;
  }
  const names = [...store.groups.map((group) => group.name), UNGROUPED];
  const entries = names
    .map((name) => [store.groups.find((group) => group.name === name) ?? { name, note: '' }, items.filter((keyword) => groupOf(keyword) === name)])
    .filter(([, members]) => members.length > 0)
    .map(([group, members]) => [group, members, measures(members)]);
  const span = columns.length + 3;
  sortGroups(entries).forEach(([group, members]) => {
    body.append(groupRow(group, members, columns));
    if (!(state.expanded.has(group.name) || state.search !== '')) return;
    const ordered = sortKeywords(members);
    const visible = state.showAll.has(group.name) || state.search !== '' ? ordered : ordered.slice(0, CHILD_LIMIT);
    visible.forEach((keyword) => body.append(keywordRow(keyword, columns, true)));
    if (ordered.length > CHILD_LIMIT && state.search === '') {
      const row = el('tr', `${rowHeight()} bg-surface`);
      const gap = el('td', CELL);
      const cell = el('th', `${CELL} sticky left-10 z-(--z-pinned-cell) pl-10 pr-3 text-left font-normal`);
      const more = button(LINK_SM, '', [document.createTextNode(state.showAll.has(group.name) ? 'Show fewer' : `Show ${ordered.length - CHILD_LIMIT} more`)]);
      more.dataset.more = group.name;
      cell.append(more);
      const rest = el('td', CELL);
      rest.colSpan = span - 2;
      row.append(gap, cell, rest);
      body.append(row);
    }
  });
  return body;
}

/** The bar that takes the place of the table toolbar while rows are selected: the app's bulk action bar. */
function bulkBar(items) {
  const chosen = items.filter((keyword) => state.selected.has(keyword.id));
  const ids = new Set(chosen.map((keyword) => keyword.id));
  const bar = el('div', 'flex h-12 shrink-0 items-center gap-3 border-b border-border-subtle bg-surface-selected px-3');
  bar.append(el('p', 'shrink-0 num type-body-strong outline-none', `${chosen.length.toLocaleString('en-US')} selected`));
  const actions = el('div', 'relative flex min-w-0 flex-1 items-center justify-end gap-2');
  const add = (label, iconName, run, kind = SECONDARY) => {
    const node = button(kind, SIZE_SM, [icon(iconName, 'shrink-0 size-icon-sm'), document.createTextNode(label)]);
    node.addEventListener('click', run);
    actions.append(node);
  };
  add('Move to group', 'folder-input', () => openMove(ids, () => state.selected.clear()));
  add('Check now', 'refresh-cw', () => checkNow(chosen));
  if (state.archived) {
    add('Restore', 'archive-restore', () => {
      archiveKeywords(ids, false);
      state.selected.clear();
      refresh();
    });
  }
  add('Export', 'download', exportItems(chosen, 'selected').csv);
  actions.append(el('div', 'shrink-0 bg-border-subtle w-px self-stretch my-3'));
  add('Delete', 'trash-2', () => confirmDialog({ title: `Delete ${plural(ids.size, 'keyword')}?`, description: 'Their history is deleted with them.', confirmLabel: 'Delete', danger: true, onConfirm: () => {
    deleteKeywords(ids);
    state.selected.clear();
    refresh();
  } }), DANGER);
  const clear = iconButton('x', 'Clear selection');
  clear.addEventListener('click', () => {
    state.selected.clear();
    refresh();
  });
  actions.append(clear);
  bar.append(actions);
  return bar;
}

function tableToolbar(grouped, items) {
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const search = el('label', 'flex items-center gap-2 rounded-md border border-border bg-surface has-[input:focus-visible]:focus-ring h-control-sm pl-2 pr-2 w-64 max-w-full min-w-0');
  const field = el('input', 'min-w-0 type-body text-foreground placeholder:text-foreground-tertiary h-full flex-1 bg-transparent outline-none');
  field.type = 'text';
  field.placeholder = 'Search keywords';
  field.setAttribute('aria-label', 'Search keywords');
  field.value = state.search;
  field.dataset.search = '';
  search.append(icon('search', 'shrink-0 size-icon text-foreground-tertiary'), field);
  const total = el('p', 'shrink-0 num type-meta whitespace-nowrap', plural(items.length, 'keyword'));
  const right = el('div', 'ml-auto flex items-center gap-1');
  const end = el('div', 'flex shrink-0 items-center gap-1');
  end.append(segmented([['groups', 'By group', 'layers'], ['flat', 'All keywords', 'list']], state.mode, 'View', (mode) => {
    state.mode = mode;
    refresh();
  }, true));
  if (grouped) {
    const sort = iconButton('arrow-down-up', 'Sort groups');
    sortMenu(sort);
    end.append(sort);
  }
  const tools = el('div', 'flex items-center gap-1');
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', 'Keywords table actions');
  const density = iconButton('rows-3', 'Density');
  densityMenu(density);
  const columns = iconButton('columns-3', 'Columns');
  columnsMenu(columns);
  tools.append(density, columns);
  right.append(end, tools);
  bar.append(search, total, right);
  return bar;
}

function render() {
  const grouped = state.mode === 'groups';
  // The country shown is one the project has keywords in, or all of them
  const used = usedCountries();
  if (state.country !== ALL_COUNTRIES && !used.includes(state.country)) state.country = used.length > 1 ? ALL_COUNTRIES : (used[0] ?? ALL_COUNTRIES);
  const items = shown();
  const columns = columnsFor(items);
  const panel = el('div', 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface');
  const chosen = items.filter((keyword) => state.selected.has(keyword.id));
  panel.append(chosen.length > 0 ? bulkBar(items) : tableToolbar(grouped, items));
  const scroller = el('div', 'relative isolate min-h-0 flex-1 overflow-auto');
  if (items.length === 0) {
    const none = state.archived
      ? emptyState('No archived keywords', 'Keywords you archive are listed here. Restore one to track it again.')
      : state.country !== 'India' && state.country !== 'All locations'
        ? emptyState(`No keywords tracked in ${state.country}`, 'Add keywords for this location to start tracking them.', actionButton('Add keywords', () => openAdd({ countries: [state.country] }), true))
        : emptyState('No keywords match', 'Change the search or the filters.', actionButton('Clear filters', () => {
            state.search = '';
            state.filters = [];
            refresh();
          }));
    scroller.append(none);
  } else {
    const table = el('table', 'table-fixed border-separate border-spacing-0 type-body');
    table.dataset.appType = '';
    // The Keyword column: 14 px names, the link count and a child row's indent show in full for nearly every Eventus name
    const widths = [40, KEYWORD_COLUMN, ...columns.map((column) => column.width), ...(grouped ? [40] : [])];
    table.style.width = `${widths.reduce((total, width) => total + width, 0)}px`;
    table.setAttribute('aria-label', grouped ? 'Keyword groups' : 'Keywords');
    const cols = el('colgroup', '');
    widths.forEach((width) => {
      const col = el('col', '');
      col.style.width = `${width}px`;
      cols.append(col);
    });
    const head = el('thead', '');
    const row = el('tr', 'h-row-header');
    const all = el('th', 'sticky top-0 left-0 z-(--z-sticky) border-b border-border bg-surface-subtle px-0 text-center font-normal not-last:border-r not-last:border-r-border-subtle');
    const selectAll = checkbox('Select all keywords', items.length > 0 && chosen.length === items.length, chosen.length > 0 && chosen.length < items.length);
    selectAll.box.dataset.pick = items.map((keyword) => keyword.id).join(',');
    const holder = el('div', 'flex min-w-0 flex-col items-center justify-center');
    holder.append(selectAll.wrap);
    all.append(holder);
    const identity = el('th', 'sticky top-0 left-10 z-(--z-sticky) border-b border-border bg-surface-subtle px-3 text-left font-normal not-last:border-r not-last:border-r-border-subtle');
    identity.append(headerContent({ id: 'name', label: grouped ? 'Keyword' : 'Keyword', sort: 'name' }, !grouped));
    row.append(all, identity, ...columns.map((column) => headerCell(column, !grouped && Boolean(column.sort))));
    if (grouped) row.append(el('th', 'sticky top-0 z-(--z-table-header) border-b border-border bg-surface-subtle', ''));
    if (grouped) row.lastChild.append(el('span', 'sr-only', 'Actions'));
    head.append(row);
    table.append(cols, head, tableBody(grouped, columns, items));
    scroller.append(table);
  }
  // No footer: the table has no page controls and the count is in the toolbar (DataTable's hideCountOnlyFooter)
  panel.append(scroller);
  closePages();
  const typing = document.activeElement?.dataset?.search !== undefined;
  const body = el('div', 'flex min-h-0 flex-1 flex-col');
  body.append(panel);
  view.replaceChildren(pageRow(items), body);
  if (typing) {
    const input = view.querySelector('[data-search]');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  syncCountry();
  redrawDrawer();
}

// -------------------------------------------------------------------------------------------------
// The row above the table: the strip, the scope, the filters and the page's actions

function strip(items) {
  const m = measures(items);
  const outer = el('div', 'flex h-control-sm items-center');
  const column = el('div', 'flex flex-col gap-2');
  const box = el('div', '');
  const list = el('dl', 'flex items-baseline gap-x-5 gap-y-1 flex-wrap');
  [['Keywords', m.tracked], ['Top 3', m.top3], ['Top 10', m.top10], ['Top 20', m.top20]].forEach(([label, value]) => {
    const item = el('div', 'flex min-w-0 items-baseline gap-1.5');
    const term = el('dt', 'type-meta text-foreground-tertiary', label);
    const data = el('dd', 'flex items-baseline gap-1.5');
    data.append(el('span', 'num type-body-strong text-foreground', value.toLocaleString('en-US')));
    item.append(term, data);
    list.append(item);
  });
  box.append(list);
  column.append(box);
  outer.append(column);
  return outer;
}

function chips() {
  return state.filters.map((filter) => {
    const chip = button(SECONDARY, 'h-control-sm pl-2 pr-1', [el('span', '', filter.label), icon('x', 'shrink-0 size-icon-sm text-foreground-tertiary')]);
    chip.dataset.removeFilter = `${filter.field}:${filter.value}`;
    chip.setAttribute('aria-label', `Remove filter ${filter.label}`);
    return chip;
  });
}

/**
 * Search Console is connected: the Sync button of the top bar (components/app/status/sync-icon-button.tsx). Its
 * tooltip says what it syncs and when it last synced; the time is no longer on the page header.
 */
let lastSynced = '3d ago';
const syncTip = () => `Sync Search Console. Last synced ${lastSynced}.`;
function syncButton() {
  const sync = topBarButton('refresh-cw', 'Sync Search Console', syncTip());
  sync.addEventListener('click', () => {
    lastSynced = 'just now';
    sync.dataset.tip = syncTip();
  });
  return sync;
}

/** An icon-only button of the top bar: 36 px, a 18 px icon, the name as its tooltip (components/app/shell/top-bar.tsx). */
function topBarButton(iconName, label, tip = label, kind = GHOST) {
  // The filled Add button is 32 px with a 16 px icon, as the location chip and the avatar beside it; a 36 px fill looks oversized
  const small = kind === PRIMARY;
  const node = button(kind, small ? ICON_SM : 'size-control', [icon(iconName, `shrink-0 ${small ? 'size-icon-sm' : 'size-icon-md'}`)], label);
  node.dataset.tip = tip;
  return node;
}

/** After the location: Sync, Export and Add, through the top bar's slot. */
function topBarActions() {
  const wrap = el('span', 'flex items-center gap-1 sm:gap-3');
  const exportButton = topBarButton('download', 'Export');
  exportMenu(exportButton);
  const add = topBarButton('plus', 'Add keywords', 'Add keywords', PRIMARY);
  addMenu(add);
  wrap.append(syncButton(), exportButton, add);
  return wrap;
}

/** "Updated Nov 4": the date of the last check, with its time as the hover text, as the app says it. */
const updatedText = () => 'Updated Nov 4';
const updatedTitle = () => (store.updated === 'Updated just now' ? 'Nov 4, 2026, 14:30 UTC' : 'Nov 4, 2026, 06:12 UTC');

function pageRow(items) {
  const wrap = el('div', '@container flex flex-col gap-3');
  const row = el('div', 'flex flex-wrap items-start gap-x-4 gap-y-2');
  const title = el('h1', 'sr-only outline-none', 'Keywords');
  const left = el('div', 'order-1 min-w-0 flex-1 basis-96');
  const inner = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-2');
  const device = segmented(DEVICES, state.device, 'Device', (value) => {
    state.device = value;
    refresh();
  });
  const filters = el('div', 'min-w-0 flex-1 basis-24');
  const filterLine = el('div', 'flex items-start gap-4');
  const chipLine = el('div', 'flex min-w-0 flex-1 items-center gap-2 flex-wrap');
  const filter = button(GHOST, 'h-control px-3', [icon('plus', 'shrink-0 size-icon'), document.createTextNode('Filter')], 'Add a filter');
  filterMenu(filter);
  chipLine.append(filter, ...chips());
  if (state.archived) {
    const archived = button(SECONDARY, SIZE_SM, [icon('x', 'shrink-0 size-icon-sm'), document.createTextNode('Archived keywords')], 'Show tracked keywords');
    archived.dataset.leaveArchived = '';
    chipLine.append(archived);
  }
  if (state.filters.length > 0) {
    const clear = el('button', 'type-body text-link hover:underline', 'Clear filters');
    clear.type = 'button';
    clear.dataset.clearFilters = '';
    chipLine.append(clear);
  }
  filterLine.append(chipLine);
  filters.append(filterLine);
  inner.append(strip(items), device, filters);
  left.append(inner);
  const right = el('div', 'order-2 ml-auto flex h-control-sm max-w-full min-w-0 items-center gap-3');
  const more = button(SECONDARY, ICON_SM, [icon('ellipsis', 'shrink-0 size-icon-sm')], 'More actions');
  moreMenu(more);
  const updatedLine = el('p', 'min-w-0 type-meta md:whitespace-nowrap', updatedText());
  updatedLine.title = updatedTitle();
  right.append(updatedLine, more);
  row.append(title, left, right);
  wrap.append(row);
  return wrap;
}

// -------------------------------------------------------------------------------------------------
// Events

function toggleGroup(name, open) {
  if (open === undefined ? state.expanded.has(name) : !open) state.expanded.delete(name);
  else state.expanded.add(name);
  refresh();
}

view.addEventListener('change', (event) => {
  const box = event.target.closest('input[data-pick]');
  if (!box) return;
  const ids = box.dataset.pick.split(',').filter(Boolean);
  ids.forEach((id) => (box.checked ? state.selected.add(id) : state.selected.delete(id)));
  refresh();
});

view.addEventListener('click', (event) => {
  const target = event.target.closest('button, a, input, label, tr[data-group], tr[data-keyword]');
  if (!target || target.matches('input[data-pick], label')) return;
  const data = target.dataset;
  if (data.sort) {
    const same = state.sort.key === data.sort;
    const smaller = ['rank', 'name', 'best'].includes(data.sort);
    state.sort = { key: data.sort, dir: same ? (state.sort.dir === 'asc' ? 'desc' : 'asc') : smaller ? 'asc' : 'desc' };
    refresh();
  } else if (data.more) {
    if (!state.showAll.delete(data.more)) state.showAll.add(data.more);
    refresh();
  } else if (data.removeFilter) {
    state.filters = state.filters.filter((filter) => `${filter.field}:${filter.value}` !== data.removeFilter);
    refresh();
  } else if (data.clearFilters !== undefined) {
    state.filters = [];
    refresh();
  } else if (data.leaveArchived !== undefined) {
    state.archived = false;
    refresh();
  } else if (data.toggle) {
    toggleGroup(data.toggle);
  } else if (target.closest('a, [aria-haspopup]')) {
    // A link opens its page, and a menu button its menu: neither opens a drawer
  } else if (target.matches('tr[data-group]')) {
    openGroup(data.group);
  } else if (target.matches('tr[data-keyword]')) {
    openKeyword(data.keyword);
  }
});

// Without an actions column (All keywords), the menu of a row opens where it is right-clicked
view.addEventListener('contextmenu', (event) => {
  const row = event.target.closest('tr[data-keyword]');
  const keyword = row && store.keywords.find((candidate) => candidate.id === row.dataset.keyword);
  if (!keyword) return;
  event.preventDefault();
  const anchor = el('button', 'fixed size-0');
  anchor.style.left = `${event.clientX}px`;
  anchor.style.top = `${event.clientY}px`;
  document.body.append(anchor);
  keywordMenu(anchor, keyword);
  anchor.click();
  setTimeout(() => anchor.remove(), 0);
});

view.addEventListener('input', (event) => {
  if (event.target.dataset.search === undefined) return;
  state.search = event.target.value;
  refresh();
});

// Right Arrow opens a group and Left Arrow closes it, from its chevron (12-tables.md section 16)
view.addEventListener('keydown', (event) => {
  const toggle = event.target.closest?.('[data-toggle]');
  if (!toggle || !['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
  event.preventDefault();
  const name = toggle.dataset.toggle;
  toggleGroup(name, event.key === 'ArrowRight');
  view.querySelector(`[data-toggle="${CSS.escape(name)}"]`)?.focus();
});

/**
 * The top bar of the app on the Keywords page: the location of the table, Sync, Export and Add, and the notifications, then the theme
 * switch, help and the account. The preview's own top bar also has a period button, which the app does not show here;
 * it comes back when the page is left.
 */
const PROJECT = 'Eventus Security';
const sidebarName = document.querySelector('[data-project-name]');
const topbarExtras = [...document.querySelectorAll('#date-button, #location-button')];
const originalSidebar = sidebarName?.textContent;
let countryButton = null;
let barActions = null;

/**
 * The country button of the top bar says the country the table shows, and lists only the countries the project has
 * keywords in, as the app's location select does.
 */
function syncCountry() {
  if (!countryButton) return;
  // As keyword-scope.tsx: a choice only when another country has keywords, else a chip that says where the keywords are
  const used = usedCountries();
  const choosable = used.length > 1 || (used.length === 1 && used[0] !== state.country);
  const next = choosable ? el('button', `hidden md:inline-flex ${SECONDARY} ${SIZE_SM}`) : el('span', `pointer-events-none hidden md:inline-flex ${SECONDARY} ${SIZE_SM}`);
  next.dataset.country = '';
  next.append(icon('map-pin', 'shrink-0 size-icon-sm text-foreground-tertiary'));
  if (choosable) {
    next.type = 'button';
    next.setAttribute('aria-label', `Location: ${state.country}`);
    next.append(el('span', 'hidden lg:inline max-w-40 truncate', state.country), icon('chevron-down', 'shrink-0 size-icon-sm text-foreground-tertiary'));
    countryMenu(next);
  } else next.append(el('span', 'sr-only', `Location: ${state.country}`), el('span', 'hidden lg:inline max-w-40 truncate', state.country));
  countryButton.replaceWith(next);
  countryButton = next;
}

function appChrome(on) {
  topbarExtras.forEach((node) => {
    node.hidden = on;
  });
  if (sidebarName) sidebarName.textContent = on ? PROJECT : originalSidebar;
  countryButton?.remove();
  countryButton = null;
  barActions?.remove();
  barActions = null;
  if (on) {
    // The country is a choice of the top bar, as in the preview's own: its button takes the place of the location one
    countryButton = el('span', '');
    topbarExtras[1]?.before(countryButton);
    barActions = topBarActions();
    topbarExtras[1]?.before(barActions);
    syncCountry();
  }
}

bindPages(view, (id) => store.keywords.find((keyword) => keyword.id === id));
setRenderer(render);
render();
window.addEventListener('preview-route', (event) => {
  if (event.detail.view !== 'keywords') return;
  appChrome(true);
  render();
});
window.addEventListener('preview-leave', (event) => {
  if (event.detail.from === 'keywords') appChrome(false);
});
// Keywords is the page shown when there is no route
if (!location.hash || /^#\/(keywords|rankings)(\/|$)/.test(location.hash)) appChrome(true);
window.addEventListener('kw-add', () => openAdd({ countries: addScope() }));
