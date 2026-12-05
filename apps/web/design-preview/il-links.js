/**
 * Internal links, Links tab (spec 7.3): one row per link of the crawl (the edge list), with the tiers of both ends,
 * the anchor, where the link sits, its rel and the state of its target. A Tier flow cell can narrow it to one pair of
 * tiers (`state.links.pair`). Exports `render(host)` and `exportRows()`.
 */
import { icon } from './perf-ui.js';
import { el } from './prompts-parts.js';
import { PLACEMENT_LABEL, SCOPE_MENU, SCOPE_WORD, activeN, isActiveLink, links, pageById, plural, refresh, scopeOf, state, statusBadge, tierBadge, tierCode, tierIdOf } from './il-model.js';
import { openInspector } from './il-drawer.js';
import { searchPathOf } from './il-data.js';
import { applyRestore, menuSelect, setRestore } from './il-pages.js';
import { ROW, footer, headerCell, panelToolbar, resolveWidths, sized, tableState } from './il-table.js';
import { popover } from './perf-ui.js';

const CELL = 'border-b border-border-subtle bg-surface px-3 align-middle';
// The columns of edge-columns.tsx: the app has no First seen or Lost on, and no column sorts (the server orders the rows)
const COLUMNS = [
  { id: 'source', label: 'Source page', ...sized('source', 'keyword') },
  { id: 'sourceTier', label: 'Source tier', ...sized('sourceTier', 'badge', 96) },
  { id: 'target', label: 'Target page', ...sized('target', 'text', 240) },
  { id: 'targetTier', label: 'Target tier', ...sized('targetTier', 'badge', 96) },
  { id: 'anchor', label: 'Anchor text', ...sized('anchor', 'text', 240) },
  { id: 'placement', label: 'Placement', ...sized('placement', 'text') },
  { id: 'rel', label: 'Rel', ...sized('rel', 'text', 104) },
  { id: 'status', label: 'Target status', ...sized('status', 'status', 180) },
  { id: 'indexable', label: 'Target indexable', ...sized('indexable', 'text', 120) },
  { id: 'occurrences', label: 'Occurrences', ...sized('occurrences', 'count') },
  { id: 'added', label: 'Added', ...sized('added', 'text', 120) },
];
const STATUS_MENU = [['active', 'Active'], ['lost', 'Lost since last crawl'], ['all', 'All']];
const table = tableState();
// The two tier filters of the Filter menu; the placement filter lives in state.links
const tiers = { source: '', target: '' };

let typing = false;
// Which links the table lists: the ones the crawl in view has, the ones it lost since the crawl before, or both
let status = 'active';
const isLost = (link) => activeN() > 1 && link.lastSeen === activeN() - 1;
const scopeName = (scope) => SCOPE_MENU.find(([key]) => key === scope)[1];

const path = (id) => pageById(id).path;

function visibleLinks() {
  const { search, sort, placement, pair } = state.links;
  const query = searchPathOf(search).toLowerCase();
  const items = links.filter((link) => {
    if (!(status === 'all' ? isActiveLink(link) || isLost(link) : status === 'lost' ? isLost(link) : isActiveLink(link))) return false;
    if (!pair && state.scope !== 'all' && scopeOf(link) !== state.scope) return false;
    if (placement && link.placement !== placement) return false;
    if (tiers.source && (tierIdOf(pageById(link.from)) ?? 'none') !== tiers.source) return false;
    if (tiers.target && (tierIdOf(pageById(link.to)) ?? 'none') !== tiers.target) return false;
    if (pair && (tierIdOf(pageById(link.from)) !== pair.from || tierIdOf(pageById(link.to)) !== pair.to || (pair.scope !== 'all' && scopeOf(link) !== pair.scope))) return false;
    return !query || path(link.from).toLowerCase().includes(query) || path(link.to).toLowerCase().includes(query);
  });
  const read = {
    source: (link) => path(link.from),
    target: (link) => path(link.to),
    placement: (link) => PLACEMENT_LABEL[link.placement],
    status: (link) => pageById(link.to).status,
  }[sort.key] ?? ((link) => path(link.from));
  const sign = sort.dir === 'asc' ? 1 : -1;
  return items.sort((a, b) => (read(a) > read(b) ? sign : read(a) < read(b) ? -sign : 0));
}

const targetStatus = (link) => {
  const target = pageById(link.to);
  if (target.status === 200) return el('span', 'num type-table text-foreground-secondary', '200');
  const wrap = el('span', 'flex items-center gap-2 min-w-0');
  wrap.append(statusBadge(target));
  if (target.status === 301 && target.redirect) wrap.append(el('span', 'truncate type-label text-foreground-tertiary', `to ${path(target.redirect)}`));
  return wrap;
};

export function exportRows() {
  return [
    ['Source', 'Source tier', 'Target', 'Target tier', 'Anchor', 'Placement', 'Rel', 'Target status', 'Target indexable', 'Occurrences', 'Added'],
    ...visibleLinks().map((link) => {
      const target = pageById(link.to);
      return [path(link.from), tierCode(tierIdOf(pageById(link.from))), path(link.to), tierCode(tierIdOf(target)), link.anchor, PLACEMENT_LABEL[link.placement], link.rel, target.status, target.indexable ? 'Yes' : 'No', occurrences(link), isAdded(link) ? 'This crawl' : ''];
    }),
  ];
}

const occurrences = (link) => link.occurrences ?? 1;
// A link the crawl in view saw for the first time, when there is an earlier crawl to compare with
const isAdded = (link) => activeN() > 1 && link.since === activeN();

function pageButton(id) {
  const node = el('button', 'block w-full truncate type-table text-foreground text-left hover:underline');
  node.type = 'button';
  node.dataset.open = id;
  node.textContent = path(id);
  node.title = pageById(id).title;
  return node;
}

function linkRow(link, columns) {
  const target = pageById(link.to);
  const row = el('tr', `${ROW(table.density)} hover:bg-surface-hover`);
  row.dataset.page = link.id;
  const cells = {
    source: () => pageButton(link.from),
    sourceTier: () => tierBadge(tierIdOf(pageById(link.from))),
    target: () => pageButton(link.to),
    targetTier: () => tierBadge(tierIdOf(target)),
    anchor: () => el('span', 'block truncate type-table text-foreground', link.anchor || ''),
    placement: () => el('span', 'type-table text-foreground', PLACEMENT_LABEL[link.placement]),
    rel: () => el('span', 'type-table text-foreground', link.rel === 'nofollow' ? 'nofollow' : 'follow'),
    status: () => targetStatus(link),
    indexable: () => el('span', 'type-table text-foreground', target.indexable ? 'Yes' : 'No'),
    occurrences: () => el('span', 'num type-table text-foreground', String(occurrences(link))),
    added: () => (isAdded(link) ? el('span', 'type-table text-foreground', 'This crawl') : el('span', 'type-table text-foreground-tertiary', 'Not known')),
  };
  columns.forEach((column) => {
    const cell = el(column.id === 'source' ? 'th' : 'td', `${CELL} ${column.id === 'source' ? 'text-left font-normal' : ''}`);
    if (column.id === 'source') cell.scope = 'row';
    cell.style.backgroundColor = '';
    cell.append(cells[column.id]());
    row.append(cell);
  });
  return row;
}

function emptyState(title, text, label, run) {
  const box = el('div', 'flex flex-col items-center gap-2 px-6 py-14 text-center');
  const action = el('button', 'h-control px-3 rounded-md border border-border bg-surface type-body-strong hover:bg-surface-hover', label);
  action.type = 'button';
  action.addEventListener('click', run);
  box.append(el('h3', 'type-section-title', title), el('p', 'type-body text-foreground-secondary max-w-md', text), action);
  return box;
}

const chipButton = (text, dataset) => {
  const chip = el('button', 'h-control-sm pl-2 pr-1 rounded-md border border-border bg-surface flex items-center gap-1 whitespace-nowrap type-body text-foreground hover:bg-surface-hover');
  chip.type = 'button';
  Object.assign(chip.dataset, dataset);
  chip.setAttribute('aria-label', `Remove filter ${text}`);
  chip.append(el('span', '', text), icon('x', 'size-icon-sm text-foreground-tertiary'));
  return chip;
};

function pairChip() {
  const { pair } = state.links;
  const word = pair.scope === 'all' ? 'all links' : SCOPE_WORD[pair.scope];
  return chipButton(`From ${tierCode(pair.from)} to ${tierCode(pair.to)}, ${word}`, { clearPair: '' });
}

const ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';

/** "+ Filter": a ghost button that opens the filters a link list takes: placement, source tier and target tier. */
function filterButton(reset) {
  const node = el('button', 'inline-flex h-control shrink-0 items-center justify-center gap-2 rounded-md border border-transparent bg-transparent px-3 type-body-strong text-foreground-secondary hover:bg-surface-hover aria-expanded:bg-surface-selected');
  node.type = 'button';
  node.append(icon('plus', 'size-icon shrink-0'), el('span', '', 'Filter'));
  const tierOptions = () => [...new Set(links.flatMap((link) => [tierIdOf(pageById(link.from)) ?? 'none', tierIdOf(pageById(link.to)) ?? 'none']))].map((id) => [id, id === 'none' ? 'Untiered' : tierCode(id)]);
  popover(node, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col', 'max-h-96', 'overflow-y-auto');
    const group = (heading, options, current, apply) => {
      panel.append(el('p', 'px-2 pt-2 pb-1 type-label text-foreground-tertiary', heading));
      options.forEach(([value, text]) => {
        const item = el('button', ITEM);
        item.type = 'button';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(value === current));
        item.append(el('span', 'flex-1 truncate', text), value === current ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
        item.addEventListener('click', () => {
          api.close();
          apply(value === current ? '' : value);
          reset();
        });
        panel.append(item);
      });
    };
    group('Placement', Object.entries(PLACEMENT_LABEL).filter(([key]) => links.some((link) => link.placement === key)), state.links.placement, (value) => {
      state.links.placement = value;
    });
    group('Source tier', tierOptions(), tiers.source, (value) => {
      tiers.source = value;
    });
    group('Target tier', tierOptions(), tiers.target, (value) => {
      tiers.target = value;
    });
  }, { label: 'Filter' });
  return node;
}

export function render(host) {
  const items = visibleLinks();
  const columns = COLUMNS.filter((column) => !table.hidden.has(column.id));
  const redraw = () => refresh();
  const resetPage = () => {
    table.pageIndex = 0;
    refresh();
  };
  const size = Math.max(1, table.pageSize);
  if (table.pageIndex * size >= items.length) table.pageIndex = 0;
  const from = items.length === 0 ? 0 : table.pageIndex * size + 1;
  const to = Math.min(items.length, (table.pageIndex + 1) * size);
  const wrap = el('div', 'flex shrink-0 flex-col gap-3');
  // The filters stand above the panel, as in the app: Filter, then a chip for each choice that is made
  const filters = el('div', 'flex flex-wrap items-center gap-2');
  filters.append(
    filterButton(resetPage),
    menuSelect('Status', STATUS_MENU, status, (value) => {
      status = value;
      resetPage();
    }, 'Link status'),
    menuSelect('Links', SCOPE_MENU, state.scope, (value) => {
      state.scope = value;
      if (state.links.pair) state.links.pair.scope = value;
      resetPage();
    }, 'Link scope'),
  );
  if (state.links.placement) filters.append(chipButton(`Placement: ${PLACEMENT_LABEL[state.links.placement]}`, { clearPlacement: '' }));
  if (tiers.source) filters.append(chipButton(`Source tier: ${tiers.source === 'none' ? 'Untiered' : tierCode(tiers.source)}`, { clearSource: '' }));
  if (tiers.target) filters.append(chipButton(`Target tier: ${tiers.target === 'none' ? 'Untiered' : tierCode(tiers.target)}`, { clearTarget: '' }));
  if (state.links.pair) filters.append(pairChip());
  const panel = el('div', 'overflow-hidden rounded-lg border border-border bg-surface');
  const { bar, field } = panelToolbar({
    placeholder: 'Search target pages',
    value: state.links.search,
    count: plural(items.length, 'link'),
    columns: COLUMNS,
    table,
    redraw,
  });
  const scroller = el('div', 'relative overflow-auto');
  if (items.length === 0) {
    const reason = status === 'active'
      ? 'Try Links: All links, another placement or another search.'
      : 'No links match this status, scope and placement.';
    scroller.append(emptyState('No links match', reason, 'Clear filters', () => {
      Object.assign(state.links, { search: '', placement: '', pair: null });
      Object.assign(tiers, { source: '', target: '' });
      state.scope = 'all';
      status = 'active';
      resetPage();
    }));
  } else {
    panel.append(bar, scroller);
    const tableEl = el('table', 'table-fixed border-separate border-spacing-0 type-table');
    tableEl.setAttribute('aria-label', 'Links');
    const widths = el('colgroup', '');
    const head = el('thead', '');
    const row = el('tr', 'h-row-header');
    const body = el('tbody', '');
    // The panel is in the page now: the widths come from the room it has
    const lay = () => {
      const room = Math.max(1, scroller.clientWidth || panel.clientWidth || 1190);
      const resolved = resolveWidths(columns, room);
      widths.replaceChildren(...columns.map((column) => {
        const col = el('col', '');
        col.style.width = `${resolved.get(column.id)}px`;
        return col;
      }));
      tableEl.style.width = `${columns.reduce((total, column) => total + resolved.get(column.id), 0)}px`;
    };
    row.append(...columns.map((column, index) => headerCell(column.label, { hide: index === 0 ? undefined : () => {
      table.hidden.add(column.id);
      redraw();
    }, last: index === columns.length - 1 })));
    head.append(row);
    items.slice(from - 1, to).forEach((link) => body.append(linkRow(link, columns)));
    tableEl.append(widths, head, body);
    scroller.append(tableEl);
    panel.append(footer({ from, to, total: items.length, table, redraw }));
    wrap.append(filters, panel);
    host.append(wrap);
    lay();
    wireEvents(wrap, field);
    return;
  }
  panel.append(bar, scroller);
  wrap.append(filters, panel);
  host.append(wrap);
  wireEvents(wrap, field);
}

function wireEvents(wrap, field) {
  wrap.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target) return;
    const data = target.dataset;
    if (data.open) openInspector(data.open);
    else if (data.clearPair !== undefined) {
      state.links.pair = null;
      refresh();
    } else if (data.clearPlacement !== undefined) {
      state.links.placement = '';
      refresh();
    } else if (data.clearSource !== undefined) {
      tiers.source = '';
      refresh();
    } else if (data.clearTarget !== undefined) {
      tiers.target = '';
      refresh();
    }
  });
  wrap.addEventListener('input', (event) => {
    if (event.target.dataset.search === undefined) return;
    typing = true;
    state.links.search = event.target.value;
    table.pageIndex = 0;
    refresh();
  });
  if (typing) {
    typing = false;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
  applyRestore(wrap);
}
