/**
 * Internal links: the parts of the app's DataTable (components/app/data-table) that the Links, Changes and
 * Opportunities tabs share: the column width rules of lib/tables/column-types.ts, the panel toolbar with its search
 * group, count and two tool buttons, the header cell with its column menu, and the footer with the page size and the
 * page buttons. Each tab keeps its own rows and filters; the state of density, hidden columns and page lives in
 * `tableState()`, one per tab.
 */
import { checkRow, icon, popover } from './perf-ui.js';
import { el } from './prompts-parts.js';

/** The width rules of the column types the three tabs use (lib/tables/column-types.ts). */
export const COLUMN_TYPE = {
  keyword: { width: 280, min: 200, max: 480, flex: true },
  text: { width: 160, min: 104, max: 240, flex: false },
  count: { width: 88, min: 72, max: 120, flex: false },
  date: { width: 120, min: 104, max: 160, flex: false },
  badge: { width: 120, min: 88, max: 180, flex: false },
  status: { width: 120, min: 96, max: 180, flex: false },
  rank: { width: 80, min: 80, max: 136, flex: false },
  rankDelta: { width: 96, min: 96, max: 96, flex: false },
  url: { width: 260, min: 160, max: 480, flex: false },
  volume: { width: 96, min: 96, max: 120, flex: false },
  volumeTrend: { width: 160, min: 152, max: 200, flex: false },
  sparkline: { width: 88, min: 88, max: 120, flex: false },
};

/** resolveWidths of lib/tables/column-types.ts: the flex column takes what the others leave, then the others shrink toward their minimums. */
export function resolveWidths(columns, available) {
  const widths = new Map(columns.map((column) => [column.id, column.width]));
  const flex = columns.find((column) => column.flex);
  const fixedTotal = columns.reduce((sum, column) => sum + (column.flex ? 0 : column.width), 0);
  if (flex) widths.set(flex.id, Math.max(flex.min, available - fixedTotal));
  const excess = [...widths.values()].reduce((sum, width) => sum + width, 0) - available;
  if (excess <= 0) return widths;
  const shrinkable = columns.filter((column) => !column.flex && column.width > column.min);
  const room = shrinkable.reduce((sum, column) => sum + (column.width - column.min), 0);
  if (room === 0) return widths;
  const ratio = Math.min(1, excess / room);
  shrinkable.forEach((column) => widths.set(column.id, Math.round(column.width - (column.width - column.min) * ratio)));
  return widths;
}

/** A column spec with its type's numbers; `width` overrides the type's default within its min and max. */
export const sized = (id, type, width) => {
  const spec = COLUMN_TYPE[type];
  return { id, ...spec, width: width === undefined ? spec.width : Math.min(spec.max, Math.max(spec.min, width)) };
};

export const tableState = () => ({ density: 'compact', hidden: new Set(), pageSize: 100, pageIndex: 0 });

export const ROW = (density) => (density === 'compact' ? 'h-row-compact' : 'h-row');

const ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';
const TOOL = 'inline-flex size-control-sm shrink-0 items-center justify-center rounded-md border border-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground aria-expanded:bg-surface-selected';
const PAGER_BUTTON = 'inline-flex size-control-sm shrink-0 items-center justify-center rounded-md border border-border bg-surface text-foreground hover:bg-surface-hover disabled:text-foreground-disabled disabled:hover:bg-surface';

function toolButton(label, iconName, build) {
  const node = el('button', TOOL);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.append(icon(iconName, 'size-icon-sm'));
  popover(node, build, { label });
  return node;
}

/**
 * The toolbar of the table panel: the search group, the count, and at the end the Density and Columns buttons.
 * `columns` are { id, label } for the Columns menu; `ready(change)` is called after a change to redraw.
 */
export function panelToolbar({ placeholder, value, count, columns, table, redraw, searchHook }) {
  const bar = el('div', 'flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2');
  const search = el('label', 'flex h-control-sm w-64 items-center gap-2 rounded-md border border-border bg-surface px-2 has-[input:focus-visible]:focus-ring');
  const field = el('input', 'h-full min-w-0 flex-1 bg-transparent type-body text-foreground placeholder:text-foreground-tertiary outline-none');
  field.type = 'search';
  field.placeholder = placeholder;
  field.setAttribute('aria-label', placeholder);
  field.value = value;
  field.dataset.search = '';
  search.append(icon('search', 'size-icon shrink-0 text-foreground-tertiary'), field);
  const tools = el('div', 'ml-auto flex items-center gap-1');
  tools.append(
    toolButton('Density', 'rows-3', (panel, api) => {
      panel.classList.add('p-1', 'flex', 'flex-col');
      panel.append(el('p', 'px-2 pt-2 pb-1 type-label text-foreground-tertiary', 'Density'));
      [['default', 'Comfortable'], ['compact', 'Compact (default)']].forEach(([key, text]) => {
        const item = el('button', ITEM);
        item.type = 'button';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(key === table.density));
        item.append(el('span', 'flex-1 truncate', text), key === table.density ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
        item.addEventListener('click', () => {
          api.close();
          table.density = key;
          redraw();
        });
        panel.append(item);
      });
    }),
    toolButton('Columns', 'columns-3', (panel) => {
      panel.classList.add('p-2', 'flex', 'flex-col', 'max-h-96', 'overflow-y-auto');
      columns.forEach((column, index) => {
        if (index === 0) {
          panel.append(el('p', 'px-2 py-1 type-body text-foreground-tertiary', `${column.label} is always shown`));
          return;
        }
        panel.append(checkRow(column.label, !table.hidden.has(column.id), (on) => {
          if (on) table.hidden.delete(column.id);
          else table.hidden.add(column.id);
          redraw();
        }));
      });
    }),
  );
  bar.append(search, el('p', 'shrink-0 num type-meta whitespace-nowrap', count), tools);
  searchHook?.(field);
  return { bar, field };
}

/** One header cell: the label, and a 24 px column menu that shows on hover or focus. `hide` is the Hide column action (not for the first column). */
export function headerCell(label, { hide, last = false } = {}) {
  const th = el('th', `border-b border-border bg-surface-subtle px-3 align-middle font-normal text-left ${last ? '' : 'border-r border-r-border-subtle'}`);
  th.scope = 'col';
  const wrap = el('span', 'group/header relative flex min-w-0 items-center gap-1');
  wrap.append(el('span', 'truncate type-table-header text-foreground-tertiary', label));
  const options = el('span', 'pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 bg-surface-subtle opacity-0 group-focus-within/header:pointer-events-auto group-focus-within/header:opacity-100 group-hover/header:pointer-events-auto group-hover/header:opacity-100');
  const chevron = el('button', 'relative inline-flex size-6 shrink-0 items-center justify-center gap-2 rounded-md border border-transparent bg-transparent px-0 text-foreground-secondary hover:bg-surface-hover hover:text-foreground aria-expanded:bg-surface-selected');
  chevron.type = 'button';
  chevron.setAttribute('aria-label', `${label} column options`);
  chevron.append(icon('chevron-down', 'size-icon-sm shrink-0'));
  popover(chevron, (panel, api) => {
    panel.classList.add('p-1');
    const entry = el('button', 'flex h-8 w-full items-center gap-2 rounded-md px-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
    entry.type = 'button';
    entry.setAttribute('role', 'menuitem');
    entry.append(icon('eye-off', 'size-icon-sm text-foreground-tertiary'), el('span', 'flex-1 truncate', hide ? 'Hide column' : 'This column is always shown'));
    entry.disabled = !hide;
    entry.addEventListener('click', () => {
      api.close();
      hide?.();
    });
    panel.append(entry);
  }, { label: `${label} column options` });
  options.append(chevron);
  wrap.append(options);
  th.append(wrap);
  return th;
}

/** The footer of the app's table: "Showing 1 to 29 of 29" on the left, the page size and the two page buttons on the right. */
export function footer({ from, to, total, table, sizes = [100, 200], redraw }) {
  const foot = el('div', 'flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3');
  foot.append(el('p', 'num type-meta text-foreground-secondary', total === 0 ? 'Showing 0 of 0' : `Showing ${from.toLocaleString('en-US')} to ${to.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`));
  const size = el('button', 'flex h-control-sm w-[124px] cursor-default items-center justify-between gap-2 rounded-md border border-border bg-surface px-2 text-left type-body text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected');
  size.type = 'button';
  size.setAttribute('aria-label', 'Rows per page');
  size.append(el('span', 'min-w-0 truncate', `${table.pageSize} per page`), icon('chevron-down', 'size-icon-sm shrink-0 text-foreground-muted'));
  popover(size, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    sizes.forEach((option) => {
      const item = el('button', ITEM);
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(option === table.pageSize));
      item.append(el('span', 'flex-1 truncate', `${option} per page`), option === table.pageSize ? icon('check', 'size-icon-sm text-primary-text') : el('span', 'size-4'));
      item.addEventListener('click', () => {
        api.close();
        table.pageSize = option;
        table.pageIndex = 0;
        redraw();
      });
      panel.append(item);
    });
  }, { label: 'Rows per page' });
  const pager = (iconName, label, disabled, step) => {
    const node = el('button', PAGER_BUTTON);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.disabled = disabled;
    node.append(icon(iconName, 'size-icon-sm'));
    node.addEventListener('click', () => {
      table.pageIndex += step;
      redraw();
    });
    return node;
  };
  const end = el('div', 'ml-auto flex items-center gap-2');
  end.append(size, pager('chevron-left', 'Previous page', table.pageIndex === 0, -1), pager('chevron-right', 'Next page', to >= total, 1));
  foot.append(end);
  return foot;
}
