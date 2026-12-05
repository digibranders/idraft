'use client';

import type { RowData } from '@tanstack/react-table';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronDown, ChevronRight, Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import { BulkActionBar } from './bulk-action-bar';
import { ColumnChooser } from './column-chooser';
import { planHeader } from './column-groups';
import { LONG_PRESS, ownsContextMenu } from './context-menu';
import { effectiveSort } from './sort-fallback';
import { RowContextMenu, rowMenuItems, type MenuPoint } from './row-menu';
import { TableFooter } from './table-footer';
import { DataTableToolbar } from './toolbar';
import { ancestorIndexes, treeKey, type TreeRowFacts } from './tree-rows';
import type { ActionScope, CellTip, DataTableColumn, DataTableProps, RecordAction, RowActions, RowTree } from './types';
import { useSortedRows } from './use-sorted-rows';
import { Checkbox } from '@/components/ui/checkbox';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip } from '@/components/ui/tooltip';
import { announce } from '@/lib/a11y/announcer';
import { formatInteger } from '@/lib/format';
import { COLUMN_TYPES, resolveWidths, type SizedColumn } from '@/lib/tables/column-types';
import { CELL_CONTROL_SELECTOR, moveFocus, rangeOf, stepControl, type GridCell } from '@/lib/tables/grid-focus';
import { rangeGaps, rowWindow, SCROLL_STEP, scrollToRow } from '@/lib/tables/row-window';
import { nextSort, type Density, type SortKey } from '@/lib/tables/table-state';
import { chosenColumns, moveColumn, toggleColumn } from '@/lib/tables/visible-columns';
import { cn } from '@/lib/utils';

/** Row heights per density, as `h-row` and `h-row-compact` draw them (04-spacing-density.md). */
const ROW_HEIGHT: Readonly<Record<Density, number>> = { default: 40, compact: 32 };
const HEADER_HEIGHT = 40;
/** The group row above the column headers, `h-6` (25-component-inventory.md section 16.2). */
const GROUP_ROW_HEIGHT = 24;
/** The identity column a person drags (or nudges) to a width of their own, in pixels. */
const IDENTITY_RESIZE = { min: 120, leaveRoom: 160, menuStep: 40 } as const;
/** When the columns overflow, the identity column stays pinned only while it leaves this much room for them. */
const PIN_LEAVES_ROOM = 360;
const SKELETON_ROWS = 12;
const EMPTY_IDS: ReadonlySet<string> = new Set();

/** The actions of one row's menu. */
const actionsOf = <TRow,>(rowActions: RowActions<TRow> | undefined, row: TRow): readonly RecordAction<TRow>[] =>
  rowActions === undefined ? [] : typeof rowActions === 'function' ? rowActions(row) : rowActions;

/** A group row has rows to show or hide; a row without an expanded state, and any level 3 row, is an ordinary row. */
const isGroup = (tree: RowTree | undefined): tree is RowTree & { level: 1 | 2; expanded: boolean } =>
  (tree?.level === 1 || tree?.level === 2) && tree.expanded !== undefined;

/** Whether a row has a checkbox: all do but the ones the caller marks `selectable: false`. */
const hasCheckbox = (tree: RowTree | undefined): boolean => tree?.selectable !== false;

/**
 * Whether a row counts in a range, a select-all and the "select all N loaded" name. In a tree these are the
 * rows inside a group; a group row's checkbox is its own, and the caller maps it to the rows it holds.
 */
const isPickable = (tree: RowTree | undefined, groupsToo: boolean): boolean =>
  tree === undefined || (hasCheckbox(tree) && (groupsToo || (tree.level >= 2 && !isGroup(tree))));

/** Whether a region is scrolled as far to the right as it goes, within a pixel of rounding. */
const scrolledToEnd = (element: HTMLElement): boolean =>
  element.scrollLeft + element.clientWidth >= element.scrollWidth - 1;

/** The identity cell is the row header (20-accessibility.md section 6.2, rule 1). */
const cellTag = (identity: boolean): 'th' | 'td' => (identity ? 'th' : 'td');
const ROW_SCOPE = 'row';

/**
 * The cell that holds the tab stop. `ancestorIds` are the group rows a row in a tree sits under, nearest first:
 * when its group closes, focus goes to the nearest one still shown.
 */
interface FocusCell {
  rowId: string | null;
  index: number;
  column: number;
  ancestorIds: readonly string[];
}

type GridColumn<TRow> = { kind: 'select' } | { kind: 'data'; column: DataTableColumn<TRow> } | { kind: 'actions' };

const keyOf = <TRow,>(column: GridColumn<TRow>): string => (column.kind === 'data' ? column.column.id : column.kind);

const ALIGN: Readonly<Record<'left' | 'right' | 'center', string>> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

/**
 * Whether a click landed on the row itself rather than on a control in it. Clicks in a menu or tooltip
 * portaled out of the row still reach it through React, so a target outside the row's element is not the
 * row's either.
 */
const isRowClick = (event: MouseEvent<HTMLTableRowElement>): boolean =>
  event.target instanceof Element &&
  event.currentTarget.contains(event.target) &&
  event.target.closest('button, a, input, label, [role="checkbox"], [role="menuitem"]') === null;

/** The keys a control inside a cell hands back to the grid (20-accessibility.md section 6.3, widget mode). */
const GRID_KEYS = new Set(['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** The `data-cell` key of the cell `target` is a control of (`CELL_CONTROL`), or `null` when it is not one. */
const controlCellOf = (target: EventTarget): string | null =>
  target instanceof Element && target.matches(CELL_CONTROL_SELECTOR)
    ? (target.closest<HTMLElement>('[data-cell]')?.dataset.cell ?? null)
    : null;

/** The controls of a cell that F2 reaches (a copy button, a link): the ones marked with `CELL_CONTROL`, in DOM order. */
const controlsIn = (cell: HTMLElement): HTMLElement[] =>
  [...cell.querySelectorAll<HTMLElement>(CELL_CONTROL_SELECTOR)].filter(
    (control) => !(control instanceof HTMLButtonElement && control.disabled),
  );

/**
 * The one table for record lists (12-tables.md, 20-accessibility.md section 6, 25-component-inventory.md
 * section 7.1). A native table with `role="grid"` and one roving tab stop: arrows move between cells, Enter
 * opens the row (sorts on a header), Space selects, Shift+Space selects a range, Ctrl+A selects what is
 * loaded, Shift+F10 opens the row menu, Alt+Down Arrow opens a column's options. Client mode sorts and
 * searches the loaded rows; server mode shows a page the caller sorted. Rows beyond 100 are rendered only
 * near the view, and the focused row always is. The identity column is the row header and stays pinned.
 */
export function DataTable<TRow extends RowData>({
  caption,
  itemNoun,
  columns,
  getRowId,
  rows: loaded,
  total,
  server,
  loadProgress,
  sort: requestedSort,
  sortFallback,
  onSortChange,
  defaultSort,
  density: chosenDensity,
  onDensityChange,
  toolbarParts,
  columnState,
  search,
  onSearchChange,
  searchPlaceholder,
  searchText,
  selection,
  rowTree,
  onToggleGroup,
  groupRowOpens = false,
  toolbarStart,
  toolbarEnd,
  compactToolbar = false,
  compactChooser = false,
  identityCap = false,
  columnGroups = false,
  pinActions = false,
  bulkActions,
  rowActions,
  rowContextMenu = true,
  rowName,
  onRowOpen,
  activeRowId,
  rowTone,
  onRowOrderChange,
  status,
  errorState,
  emptyState,
  filteredEmptyState,
  footerNote,
  hideCountOnlyFooter = false,
  bodyType = 'table',
}: DataTableProps<TRow>): ReactNode {
  const t = useTranslations('dataTable');
  // Without the density menu nobody can undo a stored "default", so the rows are compact, as the opt-out promises
  const density: Density = toolbarParts?.density === false ? 'compact' : chosenDensity;
  const captionId = useId();
  const hintId = useId();
  const gridId = useId();
  // Announcements about one subject share a key, so a newer one replaces one still waiting
  const selectionKey = `${captionId}-selection`;
  const region = useRef<HTMLDivElement>(null);
  const [regionSize, setRegionSize] = useState({ width: 1200, height: 600 });
  // The width a person gave the identity column (null: it takes what the other columns leave)
  const [identityWidth, setIdentityWidth] = useState<number | null>(null);
  const resizing = useRef<{ x: number; width: number } | null>(null);

  // Columns: the chosen set, or the defaults, at every width, framed by the selection and actions columns.
  // A narrow window scrolls sideways with the identity column pinned at its minimum width.
  const meta = columns.map((column) => ({
    id: column.id,
    priority: column.priority,
    identity: column.identity === true,
    defaultVisible: column.defaultVisible !== false,
  }));
  const byId = new Map(columns.map((column) => [column.id, column]));
  const shown = chosenColumns(meta, columnState.visible).flatMap((id) => {
    const column = byId.get(id);
    return column === undefined ? [] : [column];
  });
  // A sort with a key on a column that is not shown is drawn nowhere, so with `sortFallback` the fallback sorts
  // (and shows its indicator) instead; `sortFallback` itself is the caller's, so its identity is stable
  const sort = effectiveSort(
    requestedSort,
    sortFallback,
    shown.map((column) => column.id),
  );
  // F2 does something only where a column shown has controls in its cells, so only then does the hint say so
  const hasControls = shown.some((column) => column.hasControls === true);
  const grid: GridColumn<TRow>[] = [
    ...(selection === undefined ? [] : [{ kind: 'select' as const }]),
    ...shown.map((column) => ({ kind: 'data' as const, column })),
    ...(rowActions === undefined || (typeof rowActions !== 'function' && rowActions.length === 0)
      ? []
      : [{ kind: 'actions' as const }]),
  ];
  // The header: one row, or two when columns shown share a group (a group over one column collapses into
  // that column's own tall header, so one engine's table has no group row)
  const plan = columnGroups
    ? planHeader(grid.map((column) => (column.kind === 'data' ? column.column.group : undefined)))
    : null;
  const headerRows = plan?.rows ?? 1;
  const headerHeight = HEADER_HEIGHT + (headerRows === 2 ? GROUP_ROW_HEIGHT : 0);

  // Rows: searched and sorted here in client mode, as given in server mode and in tree mode (the caller
  // sends group rows with their rows in display order, which a search or a sort here would break)
  const treeMode = rowTree !== undefined;
  const needle = search.trim().toLocaleLowerCase();
  const serverMode = server !== undefined;
  const asGiven = serverMode || treeMode;
  const searched = useMemo(
    () =>
      asGiven || needle === '' || searchText === undefined
        ? loaded
        : loaded.filter((row) => searchText(row).toLocaleLowerCase().includes(needle)),
    [loaded, needle, searchText, asGiven],
  );
  const rows = useSortedRows({ rows: searched, columns, sort, manual: asGiven, getRowId });
  // The tree facts of the row at an index of the rows shown
  const treeAt = (index: number): RowTree | undefined => {
    const row = rows[index];
    return row === undefined ? undefined : rowTree?.(row);
  };
  const ids = useMemo(() => rows.map(getRowId), [rows, getRowId]);
  const indexOfId = useMemo(() => new Map(ids.map((id, index) => [id, index])), [ids]);
  // The rows a range, a select-all and the header checkbox cover: all of them, but in a tree the rows inside groups
  const groupsToo = selection?.headerCoversGroups === true;
  const pickIds = useMemo(
    () =>
      rowTree === undefined ? ids : rows.flatMap((row) => (isPickable(rowTree(row), groupsToo) ? [getRowId(row)] : [])),
    [ids, rows, rowTree, getRowId, groupsToo],
  );
  const pickSet = useMemo(() => new Set(pickIds), [pickIds]);
  const showRows = status === 'ready' || status === 'refetching';
  const reportOrder = useRef(onRowOrderChange);
  const reportedIds = useRef<readonly string[] | null>(null);
  useEffect(() => {
    reportOrder.current = onRowOrderChange;
  });
  // Rows that are a new array of the same ids (a refetch, an empty page) are not a new order
  useEffect(() => {
    const last = reportedIds.current;
    if (last !== null && last.length === ids.length && last.every((id, index) => id === ids[index])) return;
    reportedIds.current = ids;
    reportOrder.current?.(ids);
  }, [ids]);

  // Geometry
  const [scrollTop, setScrollTop] = useState(0);
  // A server list's next or previous page starts at its first row, not at the place the last page was left
  const pageOffset = server?.offset;
  const [shownOffset, setShownOffset] = useState(pageOffset);
  if (shownOffset !== pageOffset) {
    setShownOffset(pageOffset);
    setScrollTop(0);
  }
  useEffect(() => {
    if (region.current !== null) region.current.scrollTop = 0;
  }, [pageOffset]);
  useEffect(() => {
    const element = region.current;
    if (element === null || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setRegionSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const sized: SizedColumn[] = grid.map((column) => {
    if (column.kind !== 'data') return { id: column.kind, ...COLUMN_TYPES[column.kind] };
    const spec = COLUMN_TYPES[column.column.type];
    const identity = column.column.identity === true;
    if (identity && identityWidth !== null) {
      // A width of the person's own is kept, and the other columns give way before it does
      return { id: column.column.id, ...spec, min: identityWidth, width: identityWidth, flex: false };
    }
    return {
      id: column.column.id,
      ...spec,
      min: column.column.minWidth ?? spec.min,
      width: column.column.width ?? spec.width,
      flex: identity,
    };
  });
  const widths = resolveWidths(sized, regionSize.width, { capIdentity: identityCap });
  const identityIndex = grid.findIndex((column) => column.kind === 'data' && column.column.identity === true);
  const identityColumn = grid.find((column) => column.kind === 'data' && column.column.identity === true);
  const identityId = identityColumn?.kind === 'data' ? identityColumn.column.id : null;
  const identityNow = identityId === null ? 0 : (widths.get(identityId) ?? 0);
  // Pinned only while it leaves room to see other columns; a wide or narrow window never has it fill the view
  // No wider than the window leaves room to see something beside it
  const identityMax = Math.max(IDENTITY_RESIZE.min, regionSize.width - IDENTITY_RESIZE.leaveRoom);
  const resizeIdentity = (width: number): void =>
    setIdentityWidth(Math.min(identityMax, Math.max(IDENTITY_RESIZE.min, Math.round(width))));
  const widthOf = (column: GridColumn<TRow>): number => widths.get(keyOf(column)) ?? 0;
  const tableWidth = sized.reduce((sum, column) => sum + (widths.get(column.id) ?? column.width), 0);
  const identityPinned = tableWidth <= regionSize.width || identityNow <= regionSize.width - PIN_LEAVES_ROOM;
  // The pinned actions column has an edge (a 1 px border, no shadow) only while columns are behind it. Whether
  // the columns are scrolled to their end is a boolean, kept from the scroll event and from the layout after a
  // resize or a change of columns, so the table renders again only when it flips and not on every scroll.
  const [atEnd, setAtEnd] = useState(false);
  useEffect(() => {
    if (pinActions && region.current !== null) setAtEnd(scrolledToEnd(region.current));
  }, [pinActions, tableWidth, regionSize.width]);
  const pinEdge = pinActions && tableWidth > regionSize.width && !atEnd;
  // Pinned on the left: the selection column, then the identity column
  const stickyLeft = (column: GridColumn<TRow>): number | null => {
    if (column.kind === 'select') return 0;
    if (column.kind === 'data' && column.column.identity === true && identityPinned) {
      return selection === undefined ? 0 : (widths.get('select') ?? COLUMN_TYPES.select.width);
    }
    return null;
  };

  // Focus: one cell holds the tab stop. It follows the row's id through sorting, searching and refetches
  // (20-accessibility.md section 6.4, rule 6); when the row goes, the row now at its index takes it.
  // `rowId` null is the header row.
  const [focus, setFocus] = useState<FocusCell>({ rowId: null, index: -1, column: 0, ancestorIds: [] });
  // A key's move, kept apart from focus that follows a click, so only keys scroll and move focus. A
  // request `ifLost` only takes focus that fell to the page body (the inspector closed around it).
  const [focusRequest, setFocusRequest] = useState<{
    cell: GridCell;
    seq: number;
    ifLost?: boolean;
    /** Only bring the row into view: the inspector stepped to it while focus stays in the inspector. */
    scrollOnly?: boolean;
  } | null>(null);
  const handledRequest = useRef(0);
  const focusedIndex = focus.rowId === null ? -1 : (indexOfId.get(focus.rowId) ?? focus.index);
  const current: GridCell = {
    row: showRows ? Math.min(focusedIndex, rows.length - 1) : -1,
    column: Math.min(focus.column, grid.length - 1),
  };
  // The level and group state of every row shown, for the tree keys and the rows a row sits under. A row
  // without tree facts counts as an ordinary level 1 row.
  const treeFacts = (): TreeRowFacts[] =>
    rows.map((row) => {
      const tree = rowTree?.(row);
      return { level: tree?.level ?? 1, expanded: isGroup(tree) ? tree.expanded : null };
    });
  // The group rows above the row at an index, nearest first
  const ancestorIdsOf = (row: number): readonly string[] =>
    row < 0 || !treeMode ? [] : ancestorIndexes(treeFacts(), row).flatMap((index) => ids[index] ?? []);
  const cellAt = (row: number, column: number): FocusCell => ({
    rowId: row < 0 ? null : (ids[row] ?? null),
    index: row,
    column,
    ancestorIds: ancestorIdsOf(row),
  });
  // The focused row went (a refetch or a filter dropped it): the row now at its place takes the tab stop
  // for good, so the old row coming back (an undo) does not pull the tab stop away. A row inside a group
  // that closed hands it to the nearest group row above it that is still shown.
  if (showRows && current.row >= 0 && focus.rowId !== null && !indexOfId.has(focus.rowId)) {
    const group = focus.ancestorIds.map((ancestor) => indexOfId.get(ancestor)).find((index) => index !== undefined);
    setFocus(cellAt(group ?? current.row, current.column));
  }
  // Looked up by the grid's id when a menu closes, which is after render
  const cellElement = (row: number, column: number): HTMLElement | null =>
    document.getElementById(gridId)?.querySelector<HTMLElement>(`[data-cell="${String(row)}:${String(column)}"]`) ??
    null;
  const rowHeight = ROW_HEIGHT[density];
  const count = showRows ? rows.length : 0;
  const ranges = rowWindow({
    count,
    rowHeight,
    scrollTop,
    viewport: regionSize.height - headerHeight,
    // The focused row, and the row focus returns to when the inspector closes, which may be far from view
    keep: [
      ...(current.row >= 0 ? [current.row] : []),
      ...(focusRequest?.ifLost === true && focusRequest.cell.row >= 0 ? [focusRequest.cell.row] : []),
    ],
  });
  const gaps = rangeGaps(ranges, count, rowHeight);
  // A key moved focus: bring the cell into view and focus it, once per move
  useEffect(() => {
    const element = region.current;
    if (focusRequest === null || element === null || focusRequest.seq === handledRequest.current) return;
    handledRequest.current = focusRequest.seq;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (focusRequest.ifLost === true && !lost) return;
    const { row, column } = focusRequest.cell;
    if (row >= 0) {
      const target = scrollToRow({
        row,
        rowHeight,
        scrollTop: element.scrollTop,
        viewport: element.clientHeight,
        header: headerHeight,
      });
      if (target !== null) element.scrollTop = target;
    }
    if (focusRequest.scrollOnly === true) return;
    element
      .querySelector<HTMLElement>(`[data-cell="${String(row)}:${String(column)}"]`)
      ?.focus({ preventScroll: true });
  }, [focusRequest, rowHeight, headerHeight]);
  const moveTo = (cell: GridCell): void => {
    setFocus(cellAt(cell.row, cell.column));
    setFocusRequest((request) => ({ cell, seq: (request?.seq ?? 0) + 1 }));
  };
  // The inspector closed: focus returns to the identity cell of the row it showed, scrolled into view, or
  // to the grid's tab stop when that row is gone (16-drawers-dialogs-popovers.md section 2.8, rule 3)
  // The cell takes DOM focus only if focus was lost, and its own focus handler then moves the tab stop, so
  // the tab stop never leaves the cell that has focus.
  const [lastActive, setLastActive] = useState(activeRowId ?? null);
  const [inView, setInView] = useState<string | null>(null);
  if ((activeRowId ?? null) !== lastActive) {
    setLastActive(activeRowId ?? null);
    if ((activeRowId ?? null) === null) setInView(null);
    if ((activeRowId ?? null) === null && lastActive !== null && showRows) {
      const index = indexOfId.get(lastActive);
      const cell = index === undefined ? current : { row: index, column: Math.max(identityIndex, 0) };
      setFocusRequest((request) => ({ cell, seq: (request?.seq ?? 0) + 1, ifLost: true }));
    }
  }
  // The open record's row is kept in view: when J or K step to it, and when a shared link's list arrives
  // (16 section 2.10)
  const activeIndex = activeRowId === null || activeRowId === undefined ? undefined : indexOfId.get(activeRowId);
  if (activeIndex !== undefined && activeRowId !== inView) {
    setInView(activeRowId ?? null);
    const cell = { row: activeIndex, column: current.column };
    setFocusRequest((request) => ({ cell, seq: (request?.seq ?? 0) + 1, scrollOnly: true }));
  }
  // Whether focus is in the grid, so a cell removed under it (a refetch dropped its row) hands focus on
  // instead of leaving it on the page body
  const focusInGrid = useRef(false);
  useEffect(() => {
    const element = region.current;
    if (!focusInGrid.current || element === null || document.activeElement !== document.body) return;
    element
      .querySelector<HTMLElement>(`[data-cell="${String(current.row)}:${String(current.column)}"]`)
      ?.focus({ preventScroll: true });
  });
  // The cell F2 moved into: Tab and Shift+Tab step between its controls only while focus stays in it
  // (20-accessibility.md section 6.3, widget mode). A control that was clicked is not in widget mode, so Tab
  // leaves it as it would any button.
  const widgetCell = useRef<HTMLElement | null>(null);
  // The cell that has a control of its own in focus. A control's tooltip and the cell's are both triggers, and
  // focus in a control reaches the cell's too, which would show its tooltip over the control's: while a
  // control has focus the cell's own tooltip is off (and closes, if it was open from the cell's focus)
  const [controlCell, setControlCell] = useState<string | null>(null);
  // Escape in widget mode goes back to the cell at once. It is taken before the control's tooltip, which
  // closes on Escape and would use up the first press, so the way out is the same for every control.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLTableElement>): void => {
    const cell = widgetCell.current;
    const target = event.target;
    if (event.key !== 'Escape' || cell === null || !(target instanceof Node) || target === cell) return;
    if (!cell.contains(target)) return;
    event.preventDefault();
    widgetCell.current = null;
    cell.focus({ preventScroll: true });
  };
  const onGridBlur = (event: FocusEvent<HTMLTableElement>): void => {
    const next = event.relatedTarget;
    // The window lost focus (a new tab opened by a link, a switch to another window): the element blurs with
    // nothing to hand focus to, and is still the page's active element. Focus has not left the table, and
    // is back on the element when the window is
    if (next === null && document.activeElement === event.target) return;
    // Focus left for somewhere else, rather than with an element the table removed
    if (next instanceof Node ? !event.currentTarget.contains(next) : event.target.isConnected) {
      focusInGrid.current = false;
      setControlCell(null);
    }
    const widget = widgetCell.current;
    // Widget mode is for the controls of the cell. Focus on the cell itself (a click on its padding or on its
    // text) is not in a control, so the next click on a control is a click on a control, not widget mode
    if (
      widget !== null &&
      (next instanceof Node ? next === widget || !widget.contains(next) : event.target.isConnected)
    ) {
      widgetCell.current = null;
    }
  };

  // Selection. With every matching row selected, each loaded row counts as selected too, so unticking one
  // starts from all of them.
  // A search in memory narrows the list, and "every matching row" is then not what is in view: the choice is
  // set aside, not dropped, so it comes back when the search clears
  const narrowed = !asGiven && needle !== '' && searchText !== undefined;
  const allMatching = selection?.allMatching === true && !narrowed;
  const selected = selection?.selectedIds ?? EMPTY_IDS;
  const [anchor, setAnchor] = useState<string | null>(null);
  const loadedSelected = useMemo(() => pickIds.filter((id) => selected.has(id)).length, [pickIds, selected]);
  // Selected rows the table does not show, less those it was told it does not render at all (closed groups)
  const hiddenSelected = useMemo(() => {
    let hidden = 0;
    for (const id of selected) if (!indexOfId.has(id)) hidden += 1;
    return Math.max(0, hidden - (selection?.unrenderedCount ?? 0));
  }, [indexOfId, selected, selection?.unrenderedCount]);
  const selectedCount = selection?.selectedCount ?? selected.size;
  const allLoadedSelected = allMatching || (pickIds.length > 0 && loadedSelected === pickIds.length);
  const setSelected = (next: ReadonlySet<string>): void => {
    if (selection === undefined) return;
    // Any change of the ids ends "every matching row", also while a search hides that choice
    if (selection.allMatching) selection.onAllMatchingChange(false);
    selection.onChange(next);
    // With a count of its own the caller knows what was chosen (keywords, not rows) only after the change
    if (selection.selectedCount === undefined) {
      announce(t('selected', { count: formatInteger(next.size) }), { key: selectionKey, debounceMs: 250 });
    }
  };
  const countedSelection = selection?.selectedCount;
  const selectedLabel = selection?.selectedLabel;
  // What was last announced: the count and the label, so a label that changes under the same count is spoken too
  const announceKey = countedSelection === undefined ? undefined : `${String(countedSelection)}|${selectedLabel ?? ''}`;
  const announcedSelection = useRef(announceKey);
  useEffect(() => {
    if (announceKey === announcedSelection.current) return;
    announcedSelection.current = announceKey;
    if (countedSelection !== undefined) {
      announce(selectedLabel ?? t('selected', { count: formatInteger(countedSelection) }), {
        key: selectionKey,
        debounceMs: 250,
      });
    }
  }, [announceKey, countedSelection, selectedLabel, selectionKey, t]);
  const effectiveSelected = (): Set<string> => new Set(allMatching ? [...selected, ...pickIds] : selected);
  const toggleRow = (id: string, range: boolean): void => {
    const next = effectiveSelected();
    // Shift extends the selection to the range, over the rows a range covers (a group row's box is its own)
    const ranged = range && pickSet.has(id);
    const on = ranged || !next.has(id);
    for (const each of ranged ? rangeOf(pickIds, anchor, id) : [id]) {
      if (on) next.add(each);
      else next.delete(each);
    }
    if (pickSet.has(id)) setAnchor(id);
    setSelected(next);
  };
  // The header checkbox covers the rows in view: unticking it keeps the selected rows the search hides
  const toggleAll = (): void => {
    const next = effectiveSelected();
    if (allLoadedSelected) for (const id of pickIds) next.delete(id);
    else for (const id of pickIds) next.add(id);
    setSelected(next);
  };
  const selectLoaded = (): void => {
    if (!allMatching) setSelected(new Set([...selected, ...pickIds]));
  };
  const headerChecked: boolean | 'indeterminate' = allLoadedSelected
    ? true
    : loadedSelected === 0
      ? false
      : 'indeterminate';
  const selectedRows = useMemo(
    () => (allMatching ? loaded : loaded.filter((row) => selected.has(getRowId(row)))),
    [allMatching, loaded, selected, getRowId],
  );
  const scope: ActionScope = { ids: selected, allMatching };

  // Menus opened from the keyboard
  const [menu, setMenu] = useState<{ kind: 'column' | 'row'; id: string } | null>(null);
  const menuOpen = (kind: 'column' | 'row', id: string): boolean => menu?.kind === kind && menu.id === id;
  const onMenuChange = (kind: 'column' | 'row', id: string) => (open: boolean) => setMenu(open ? { kind, id } : null);

  // The row menu at the pointer: a right click, or a touch long press. One row's menu is open at a time, and
  // it is the More menu's, so it acts on that one row.
  const [contextMenu, setContextMenu] = useState<{
    rowId: string;
    point: MenuPoint;
    column: number;
    /** Which opening it is, so a menu that a newer one replaced leaves focus where the newer one put it. */
    seq: number;
  } | null>(null);
  const openings = useRef(0);
  const contextIndex = contextMenu === null ? undefined : indexOfId.get(contextMenu.rowId);
  const contextRow = contextIndex === undefined ? undefined : rows[contextIndex];
  const contextActions = contextRow === undefined ? [] : actionsOf(rowActions, contextRow);
  // The row went, or has no actions now: the menu is gone for good, and does not come back with the row
  if (contextMenu !== null && contextActions.length === 0) setContextMenu(null);
  // The row whose menu is on show, which a long press that began earlier reads when its timer ends
  const contextOpenId = contextMenu !== null && contextActions.length > 0 ? contextMenu.rowId : null;
  const openContextId = useRef<string | null>(null);
  useEffect(() => {
    openContextId.current = contextOpenId;
  }, [contextOpenId]);
  // Set for the moment after Shift+F10 or the Menu key opened the More menu: the browser's own contextmenu event
  // for that key press is then not a right click
  const keyOpened = useRef(false);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The key is down and opened a menu: Windows and Linux raise contextmenu when it comes up
  const keyHeld = useRef(false);
  const armKeyOpened = (): void => {
    keyOpened.current = true;
    if (keyTimer.current !== null) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => {
      keyOpened.current = false;
    }, 0);
  };
  const onKeyUp = (event: KeyboardEvent<HTMLTableElement>): void => {
    if (!keyHeld.current || (event.key !== 'F10' && event.key !== 'ContextMenu')) return;
    keyHeld.current = false;
    armKeyOpened();
  };
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  // The click that ends a long press is not a tap on the row, so the inspector does not open
  const swallowClick = useRef(false);
  useEffect(
    () => () => {
      if (press.current !== null) clearTimeout(press.current.timer);
    },
    [],
  );
  const cancelPress = (): void => {
    if (press.current === null) return;
    clearTimeout(press.current.timer);
    press.current = null;
  };
  // The column of the cell an event landed in; beside every cell, the identity column
  const columnOf = (target: EventTarget): number => {
    const key = target instanceof Element ? target.closest<HTMLElement>('[data-cell]')?.dataset.cell : undefined;
    const column = Number(key?.split(':')[1]);
    return Number.isInteger(column) ? column : Math.max(identityIndex, 0);
  };
  // Right click also focuses the cell that was clicked, and the arrow keys move on from it
  const openContextMenu = (index: number, id: string, column: number, point: MenuPoint): void => {
    setMenu(null);
    openings.current += 1;
    setContextMenu({ rowId: id, point, column, seq: openings.current });
    setFocus(cellAt(index, column));
    cellElement(index, column)?.focus({ preventScroll: true });
  };
  const startPress = (
    event: PointerEvent<HTMLTableRowElement>,
    index: number,
    id: string,
    hasActions: boolean,
  ): void => {
    swallowClick.current = false;
    cancelPress();
    // A menu portaled out of the row reaches it through React: a touch in it is not a press on the row
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    const facts = { shiftKey: false, target: event.target, fromKeyboard: false };
    if (!rowContextMenu || event.pointerType !== 'touch' || !ownsContextMenu(facts, hasActions)) return;
    const point = { x: event.clientX, y: event.clientY };
    const column = columnOf(event.target);
    press.current = {
      ...point,
      timer: setTimeout(() => {
        press.current = null;
        swallowClick.current = true;
        // Android raises contextmenu for its own long press, which may have opened this row's menu already
        if (openContextId.current !== id) openContextMenu(index, id, column, point);
      }, LONG_PRESS.delayMs),
    };
  };
  const movePress = (event: PointerEvent<HTMLTableRowElement>): void => {
    const start = press.current;
    if (start !== null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS.slopPx) {
      cancelPress();
    }
  };
  // What a row listens to for the menu: a right click, and a touch held down
  const contextHandlers = (index: number, id: string, hasActions: boolean) => ({
    onContextMenu: (event: MouseEvent<HTMLTableRowElement>): void => {
      // A menu portaled out of the row reaches it through React: only its own elements count
      if (!rowContextMenu || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      const facts = { shiftKey: event.shiftKey, target: event.target, fromKeyboard: keyOpened.current };
      if (!ownsContextMenu(facts, hasActions)) {
        // The key that opened the More menu would show the browser's over it
        if (facts.fromKeyboard) event.preventDefault();
        return;
      }
      event.preventDefault();
      openContextMenu(index, id, columnOf(event.target), { x: event.clientX, y: event.clientY });
    },
    onPointerDown: (event: PointerEvent<HTMLTableRowElement>): void => startPress(event, index, id, hasActions),
    onPointerMove: movePress,
    onPointerUp: cancelPress,
    onPointerCancel: cancelPress,
  });

  const labelOf = (id: string): string => byId.get(id)?.header ?? id;
  const keyText = (key: SortKey): string => t(key.desc ? 'descending' : 'ascending', { column: labelOf(key.id) });
  const sortText = (keys: readonly SortKey[]): string | null => {
    const [first, second] = keys;
    if (first === undefined) return null;
    return second === undefined
      ? t('sortedOne', { first: keyText(first) })
      : t('sortedTwo', { first: keyText(first), second: keyText(second) });
  };
  // A sort change is announced in words, since aria-sort names only the first key (section 6.5, rule 3)
  const changeSort = (next: readonly SortKey[]): void => {
    onSortChange(next);
    const text = sortText(next);
    if (text !== null) announce(text, { key: `${captionId}-sort` });
  };
  const sortBy = (column: DataTableColumn<TRow>, additive: boolean): void => {
    const defaultDesc = COLUMN_TYPES[column.type].defaultDesc;
    if (defaultDesc === null || column.sortValue === undefined) return;
    changeSort(nextSort(sort, { id: column.id, defaultDesc }, { additive, tableDefault: defaultSort }));
  };
  const setSortDirection = (column: DataTableColumn<TRow>, direction: 'asc' | 'desc' | null): void => {
    changeSort(direction === null ? [...defaultSort] : [{ id: column.id, desc: direction === 'desc' }]);
  };

  const openRow = (row: TRow, event: { metaKey: boolean; ctrlKey: boolean; button?: number }): void => {
    onRowOpen?.(row, event.metaKey || event.ctrlKey || event.button === 1 ? 'new-tab' : 'inspector');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>): void => {
    const target = event.target;
    // Keys in a portaled menu or tooltip reach the table through React, and are theirs
    if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
    // F2 on a cell with controls (a copy button, a link) moves into them: Enter stays the inspector's
    if (target.dataset.cell !== undefined && event.key === 'F2' && plain && !event.shiftKey) {
      const first = controlsIn(target)[0];
      if (first === undefined) return;
      event.preventDefault();
      widgetCell.current = target;
      first.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.cell === undefined) {
      // A control in a cell (a checkbox, a sort button, a menu trigger) keeps its own keys, but Escape and
      // the arrows go back to the grid: Escape to the cell, the arrows on from it
      const cell = target.closest<HTMLElement>('[data-cell]');
      // In widget mode Tab steps between the cell's controls, round the ends
      if (event.key === 'Tab' && plain && cell !== null && widgetCell.current === cell && !event.defaultPrevented) {
        const controls = controlsIn(cell);
        const next =
          controls[
            stepControl(
              controls.length,
              controls.findIndex((control) => control.contains(target)),
              event.shiftKey,
            )
          ];
        if (next !== undefined) {
          event.preventDefault();
          next.focus({ preventScroll: true });
          return;
        }
      }
      // A link is activated by Enter alone in a browser, and Space on it scrolls the table: here Space opens it
      // too, as the keyboard map says for the controls of a cell. A held key opens it once
      if (event.key === ' ' && plain && target instanceof HTMLAnchorElement && target.matches(CELL_CONTROL_SELECTOR)) {
        event.preventDefault();
        if (!event.repeat) target.click();
        return;
      }
      // A control that used the key (an open trigger, a caret in a field) keeps it
      const typing = target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio';
      if (cell === null || !GRID_KEYS.has(event.key) || event.altKey || event.defaultPrevented || typing) return;
      widgetCell.current = null;
      if (event.key === 'Escape') {
        event.preventDefault();
        cell.focus({ preventScroll: true });
        return;
      }
    }
    const size = {
      rows: showRows ? rows.length : 0,
      columns: grid.length,
      pageRows: Math.floor((regionSize.height - headerHeight) / rowHeight),
    };
    const column = grid[current.column];
    const row = current.row >= 0 ? rows[current.row] : undefined;
    if (event.altKey && event.key === 'ArrowDown' && current.row < 0 && column?.kind === 'data') {
      event.preventDefault();
      setMenu({ kind: 'column', id: column.column.id });
      return;
    }
    // Tree keys (20-accessibility.md section 6.7), on the identity cell, which holds the disclosure button:
    // Right opens a closed group row, or moves from an open one to its first row; Left closes an open group
    // row, or moves from a row to its parent row. Any other cell (the checkbox cell too), and any other case,
    // moves between cells as in a grid.
    if (
      treeMode &&
      row !== undefined &&
      current.column === identityIndex &&
      plain &&
      !event.shiftKey &&
      (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
    ) {
      const result = treeKey(treeFacts(), current.row, event.key);
      if (result?.kind === 'toggle') {
        event.preventDefault();
        onToggleGroup?.(row);
        return;
      }
      if (result?.kind === 'move') {
        event.preventDefault();
        moveTo({ row: result.row, column: identityIndex });
        return;
      }
    }
    const moved = event.altKey ? null : moveFocus(current, event.key, size, { ctrl: event.ctrlKey || event.metaKey });
    if (moved !== null) {
      event.preventDefault();
      moveTo(moved);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && selection !== undefined) {
      event.preventDefault();
      selectLoaded();
      return;
    }
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      if (row !== undefined && actionsOf(rowActions, row).length > 0) {
        event.preventDefault();
        // The browser may raise contextmenu for this same key press: this menu is its answer
        keyHeld.current = true;
        armKeyOpened();
        setContextMenu(null);
        setMenu({ kind: 'row', id: getRowId(row) });
      }
      return;
    }
    if (event.key === ' ' && selection !== undefined) {
      event.preventDefault();
      if (row !== undefined) {
        if (hasCheckbox(treeAt(current.row))) toggleRow(getRowId(row), event.shiftKey);
      } else if (column?.kind === 'select') toggleAll();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (current.row < 0) {
        if (column?.kind === 'data') sortBy(column.column, event.shiftKey);
        else if (column?.kind === 'select') toggleAll();
        return;
      }
      if (row === undefined) return;
      if (column?.kind === 'actions') {
        // A row without actions has no menu to open, as with Shift+F10
        if (actionsOf(rowActions, row).length > 0) setMenu({ kind: 'row', id: getRowId(row) });
      } else if (column?.kind === 'select' && selection !== undefined) {
        if (hasCheckbox(treeAt(current.row))) toggleRow(getRowId(row), false);
      } else if (isGroup(treeAt(current.row)) && !groupRowOpens) onToggleGroup?.(row);
      else openRow(row, event);
    }
  };

  // The focusable cell's attributes
  const cellProps = (row: number, column: number) => ({
    'data-cell': `${String(row)}:${String(column)}`,
    tabIndex: current.row === row && current.column === column ? 0 : -1,
    onFocus: (): void => {
      if (current.row !== row || current.column !== column) setFocus(cellAt(row, column));
    },
  });

  const primarySort = sort[0];
  // A search narrows the loaded rows here in client mode, so the count is of what it left
  const shownCount = asGiven || needle === '' ? (total ?? rows.length) : rows.length;
  // The noun's form is the message's to choose (ICU plural), so a language with more forms can have them
  const nouns = { nounOne: itemNoun.one, nounOther: itemNoun.other };
  const countText = t('count', { count: shownCount, ...nouns });
  const sortSummary = sort.length < 2 ? null : sortText(sort);
  // The result count is announced when it changes after the first render (13-filters-search.md section 8),
  // whether the toolbar or the bulk bar is showing
  const announcedCount = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'ready' && status !== 'filtered-empty' && status !== 'empty') return;
    if (announcedCount.current !== null && announcedCount.current !== countText) {
      announce(countText, { key: `${captionId}-count`, debounceMs: 500 });
    }
    announcedCount.current = countText;
  }, [captionId, countText, status]);

  // "Updating" appears when a refetch has run for 400 ms
  const [showUpdating, setShowUpdating] = useState(false);
  useEffect(() => {
    if (status !== 'refetching') return undefined;
    const timer = setTimeout(() => setShowUpdating(true), 400);
    return () => {
      clearTimeout(timer);
      setShowUpdating(false);
    };
  }, [status]);

  const chooserColumns = (() => {
    const chosen = chosenColumns(meta, columnState.visible);
    const rest = columns.filter((column) => !chosen.includes(column.id)).map((column) => column.id);
    const ordered = [...chosen];
    if (columnGroups) {
      // A hidden column goes after the last column of its group, so a group is headed once; the shown
      // columns keep their chosen order, which is what Move up and Move down act on
      for (const id of rest) {
        const groupId = byId.get(id)?.group?.id;
        const last =
          groupId === undefined ? -1 : ordered.findLastIndex((other) => byId.get(other)?.group?.id === groupId);
        ordered.splice(last === -1 ? ordered.length : last + 1, 0, id);
      }
    } else {
      ordered.push(...rest);
    }
    return ordered.map((id) => ({
      id,
      label: labelOf(id),
      icon: byId.get(id)?.headerIcon,
      group: columnGroups ? byId.get(id)?.group?.label : undefined,
      visible: chosen.includes(id),
      locked: byId.get(id)?.identity === true,
    }));
  })();

  // The caller's count rules: keywords chosen in closed groups have no rendered id in the selection
  const selecting = selection !== undefined && (selectedCount > 0 || allMatching);
  // The bulk bar goes when the selection empties (Clear, or an action that cleared it). Focus inside it
  // would fall to the page body, so it returns to the grid at the last focused cell (20 section 4.3)
  const wasSelecting = useRef(selecting);
  useEffect(() => {
    const left = wasSelecting.current && !selecting;
    wasSelecting.current = selecting;
    if (!left || (document.activeElement !== null && document.activeElement !== document.body)) return;
    document
      .getElementById(gridId)
      ?.querySelector<HTMLElement>(`[data-cell="${String(current.row)}:${String(current.column)}"]`)
      ?.focus({ preventScroll: true });
  }, [selecting, gridId, current.row, current.column]);
  const footerCount =
    loadProgress === null || loadProgress === undefined
      ? countText
      : t('loadProgress', { loaded: loadProgress.loaded, total: loadProgress.total, ...nouns });

  // A column's options: sort, then moving and hiding it (12-tables.md section 10)
  const columnMenu = (column: DataTableColumn<TRow>, sorted: boolean): MenuItemDef[] => {
    const change = (visible: readonly string[]): void => columnState.onChange(visible);
    const sortItems: MenuItemDef[] =
      column.sortValue === undefined
        ? []
        : [
            { id: 'asc', label: t('sortAscending'), onSelect: () => setSortDirection(column, 'asc') },
            { id: 'desc', label: t('sortDescending'), onSelect: () => setSortDirection(column, 'desc') },
            ...(sorted ? [{ id: 'clear', label: t('clearSort'), onSelect: () => setSortDirection(column, null) }] : []),
          ];
    const layoutItems: MenuItemDef[] =
      column.identity === true
        ? []
        : [
            {
              id: 'left',
              label: t('moveLeft'),
              group: t('columns'),
              onSelect: () => change(moveColumn(meta, columnState.visible, column.id, -1)),
            },
            {
              id: 'right',
              label: t('moveRight'),
              group: t('columns'),
              onSelect: () => change(moveColumn(meta, columnState.visible, column.id, 1)),
            },
            {
              id: 'hide',
              label: t('hide'),
              group: t('columns'),
              onSelect: () => change(toggleColumn(meta, columnState.visible, column.id, false)),
            },
          ];
    // The identity column cannot move or hide, but its width is the person's to set (also by dragging its edge)
    const widthItems: MenuItemDef[] =
      column.identity === true
        ? [
            {
              id: 'wider',
              label: t('wider'),
              group: t('columns'),
              onSelect: () => resizeIdentity(identityNow + IDENTITY_RESIZE.menuStep),
            },
            {
              id: 'narrower',
              label: t('narrower'),
              group: t('columns'),
              onSelect: () => resizeIdentity(identityNow - IDENTITY_RESIZE.menuStep),
            },
            ...(identityWidth === null
              ? []
              : [
                  {
                    id: 'resetWidth',
                    label: t('resetWidth'),
                    group: t('columns'),
                    onSelect: () => setIdentityWidth(null),
                  },
                ]),
          ]
        : [];
    return [...sortItems, ...layoutItems, ...widthItems];
  };

  // Row positions for assistive technology (20-accessibility.md section 6.4): in server mode the page's
  // rows sit at their place in the whole list, and an unknown total is -1
  const rowOffset = server?.offset ?? 0;
  // A message in the body (error, empty, no match) is one row after the header rows
  const showsMessage = status === 'error' || status === 'empty' || status === 'filtered-empty' || rows.length === 0;
  const rowCount =
    status === 'loading'
      ? -1
      : showsMessage
        ? headerRows + 1
        : serverMode
          ? total === null
            ? -1
            : total + headerRows
          : rows.length + headerRows;
  // Whether any level 2 row is a group: its rows are then drawn with room where the disclosure button is, so the
  // text of every level 2 row lines up (all rows, not the ones in view, so scrolling does not shift it)
  const hasSubgroups =
    rowTree !== undefined &&
    rows.some((row) => {
      const tree = rowTree(row);
      return isGroup(tree) && tree.level === 2;
    });
  const bodyItems: ({ kind: 'gap'; key: string; height: number } | { kind: 'row'; row: TRow; index: number })[] = [];
  ranges.forEach((range, position) => {
    const height = gaps[position] ?? 0;
    if (height > 0) bodyItems.push({ kind: 'gap', key: `gap-${String(position)}`, height });
    for (let index = range.start; index < range.end; index += 1) {
      const row = rows[index];
      if (row !== undefined) bodyItems.push({ kind: 'row', row, index });
    }
  });
  const trailingGap = gaps[ranges.length] ?? 0;
  if (trailingGap > 0) bodyItems.push({ kind: 'gap', key: 'gap-end', height: trailingGap });

  // The tooltips of headers and cells: shown on the cell they are about, and read from a hidden description
  // outside the table, so the cell's own text stays what it names the cell by (20 section 6.3)
  const descriptions: { id: string; text: string }[] = [];
  const describe = (position: string, tip: CellTip): string => {
    const id = `${gridId}-tip-${position}`;
    descriptions.push({
      id,
      text: tip.description ?? (tip.detail === undefined ? tip.content : `${tip.content} ${tip.detail}`),
    });
    return id;
  };

  const bodyMessage = (content: ReactNode): ReactElement => (
    <tr role="row" aria-rowindex={headerRows + 1}>
      <td role="gridcell" colSpan={grid.length} className="p-0">
        {/* A table wider than its panel scrolls: the message keeps the panel's width, so it is centred in what is seen */}
        <div className="sticky left-0" style={{ width: regionSize.width }}>
          {content}
        </div>
      </td>
    </tr>
  );

  // A column's header cell: the only one in a single header row (`single`), or in two rows either spanning both
  // (`tall`, drawn in row 1) or under its group cell (`covered`, drawn in row 2). The roving focus is on these
  // cells, as ever (row -1); a group cell is static text
  const leafHeader = (column: GridColumn<TRow>, index: number, placement: 'single' | 'tall' | 'covered'): ReactNode => {
    const left = stickyLeft(column);
    const sortKey = column.kind === 'data' ? sort.find((key) => key.id === column.column.id) : undefined;
    const definition = column.kind === 'data' ? column.column.headerTooltip : undefined;
    const header = (
      <th
        key={keyOf(column)}
        role="columnheader"
        scope="col"
        rowSpan={placement === 'tall' ? 2 : undefined}
        aria-describedby={definition === undefined ? undefined : describe(`h${String(index)}`, { content: definition })}
        {...cellProps(-1, index)}
        aria-sort={
          column.kind === 'data' && primarySort?.id === column.column.id
            ? primarySort.desc
              ? 'descending'
              : 'ascending'
            : undefined
        }
        style={left === null ? undefined : { left }}
        className={cn(
          'sticky',
          // Under a group cell the header sits below the group row
          placement === 'covered' ? 'top-6' : 'top-0',
          'z-(--z-table-header) border-b border-border bg-surface-subtle px-3 align-middle font-normal outline-none focus-visible:focus-ring-inset',
          // With two rows the last cell differs per row, so the divider goes by the column's place
          placement === 'single'
            ? 'not-last:border-r not-last:border-r-border-subtle'
            : index < grid.length - 1 && 'border-r border-r-border-subtle',
          left !== null && 'z-(--z-sticky)',
          // The refetch bar: 2 px under the header while a refetch runs (17 section 3.4)
          status === 'refetching' && 'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary',
          column.kind === 'select' && 'px-0 text-center',
          column.kind === 'actions' && 'px-2 text-right',
          // Pinned right: the header is sticky already, so with two rows it keeps `top-0` and spans both
          column.kind === 'actions' && pinActions && 'right-0 z-(--z-sticky)',
          column.kind === 'actions' && pinEdge && 'border-l border-l-border',
          column.kind === 'data' && ALIGN[COLUMN_TYPES[column.column.type].align],
        )}
      >
        {column.kind === 'select' ? (
          <Checkbox
            checked={headerChecked}
            label={t('selectAll', { count: pickIds.length, ...nouns })}
            labelDisplay="visually-hidden"
            tabIndex={-1}
            onCheckedChange={toggleAll}
            className="justify-center"
          />
        ) : column.kind === 'data' ? (
          <HeaderContent
            column={column.column}
            sortKey={sortKey ?? null}
            sortIndex={sortKey === undefined || sort.length < 2 ? null : sort.indexOf(sortKey) + 1}
            onSort={(additive) => sortBy(column.column, additive)}
            menuOpen={menuOpen('column', column.column.id)}
            onMenuOpenChange={onMenuChange('column', column.column.id)}
            finalFocus={() => cellElement(-1, index) ?? true}
            items={columnMenu(column.column, sortKey !== undefined)}
            optionsLabel={t('columnOptions', { column: column.column.header })}
          />
        ) : (
          <span className="sr-only">{t('actionsColumn')}</span>
        )}
        {column.kind === 'data' && column.column.identity === true ? (
          // A pointer affordance only, hidden from assistive technology (a labelled control inside
          // the header would become part of the column's name): the column options menu has
          // Wider, Narrower and Reset width for the keyboard and screen readers (WCAG 2.5.7).
          <div
            role="presentation"
            data-resize-handle=""
            className="absolute inset-y-0 right-0 w-2 cursor-col-resize touch-none hover:bg-border active:bg-primary"
            onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              resizing.current = { x: event.clientX, width: identityNow };
            }}
            onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
              if (resizing.current !== null) {
                resizeIdentity(resizing.current.width + event.clientX - resizing.current.x);
              }
            }}
            onPointerUp={() => {
              resizing.current = null;
            }}
            onDoubleClick={() => setIdentityWidth(null)}
          />
        ) : null}
      </th>
    );
    return definition === undefined ? (
      header
    ) : (
      <Tooltip key={keyOf(column)} content={definition} side="bottom" purpose="label">
        {header}
      </Tooltip>
    );
  };
  // What a column is in a two row header (`tall` when there is only one row)
  const slotKind = (index: number): 'group' | 'tall' | 'covered' => plan?.slots[index]?.kind ?? 'tall';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <h2 id={captionId} className="sr-only">
        {caption}
      </h2>
      <p id={hintId} className="sr-only">
        {t(hasControls ? 'hintControls' : 'hint')}
      </p>
      {selecting && selection !== undefined ? (
        <BulkActionBar
          selectedCount={selectedCount}
          selectedLabel={selectedLabel}
          matchingTotal={narrowed ? null : selection.matchingTotal}
          allLoadedSelected={allLoadedSelected}
          allMatching={allMatching}
          onSelectAllMatching={() => {
            selection.onAllMatchingChange(true);
            if (selection.matchingTotal !== null) {
              announce(t('allMatchingAnnounced', { count: selection.matchingTotal, ...nouns }), {
                key: selectionKey,
              });
            }
          }}
          hiddenCount={hiddenSelected}
          hiddenReason={serverMode ? 'pages' : 'filters'}
          actions={bulkActions ?? []}
          selectedRows={selectedRows}
          scope={scope}
          onClear={() => {
            selection.onAllMatchingChange(false);
            if (selection.onClear === undefined) selection.onChange(new Set());
            else selection.onClear();
            // The count falling to 0 is this message's, not "0 selected"
            announcedSelection.current = '0|';
            announce(t('selectionCleared'), { key: selectionKey });
          }}
        />
      ) : (
        <DataTableToolbar
          caption={caption}
          search={search}
          onSearchChange={onSearchChange}
          searchPlaceholder={searchPlaceholder}
          countText={status === 'loading' ? null : countText}
          sortSummary={sortSummary}
          updating={showUpdating}
          density={density}
          onDensityChange={onDensityChange}
          parts={toolbarParts}
          compact={compactToolbar}
          start={toolbarStart}
          end={toolbarEnd}
          columns={(trigger) => (
            <ColumnChooser
              trigger={trigger}
              compact={compactChooser}
              columns={chooserColumns}
              onToggle={(id, visible) => columnState.onChange(toggleColumn(meta, columnState.visible, id, visible))}
              onMove={(id, direction) => columnState.onChange(moveColumn(meta, columnState.visible, id, direction))}
              onReset={() => columnState.onChange(null)}
              width={
                identityColumn?.kind === 'data'
                  ? {
                      column: labelOf(identityColumn.column.id),
                      atMin: identityNow <= IDENTITY_RESIZE.min,
                      atMax: identityNow >= identityMax,
                      isDefault: identityWidth === null,
                      onNarrower: () => resizeIdentity(identityNow - IDENTITY_RESIZE.menuStep),
                      onWider: () => resizeIdentity(identityNow + IDENTITY_RESIZE.menuStep),
                      onReset: () => setIdentityWidth(null),
                    }
                  : undefined
              }
            />
          )}
        />
      )}
      <div
        ref={region}
        className="relative isolate min-h-0 flex-1 overflow-auto"
        // Rounded down, so scrolling renders again every SCROLL_STEP pixels rather than on every event
        onScroll={(event) => {
          setScrollTop(Math.floor(event.currentTarget.scrollTop / SCROLL_STEP) * SCROLL_STEP);
          if (pinActions) setAtEnd(scrolledToEnd(event.currentTarget));
          // A finger that scrolls is not pressing
          cancelPress();
        }}
      >
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Both roles are interactive; the rule reads only a literal role */}
        <table
          role={treeMode ? 'treegrid' : 'grid'}
          id={gridId}
          aria-labelledby={captionId}
          aria-describedby={hintId}
          aria-rowcount={rowCount}
          aria-multiselectable={selection === undefined ? undefined : true}
          aria-busy={status === 'refetching' || status === 'loading' ? true : undefined}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onKeyDownCapture={onKeyDownCapture}
          onFocus={(event) => {
            focusInGrid.current = true;
            setControlCell(controlCellOf(event.target));
          }}
          onBlur={onGridBlur}
          className={cn(
            'table-fixed border-separate border-spacing-0',
            bodyType === 'body' ? 'type-body' : 'type-table',
          )}
          style={{ width: tableWidth }}
        >
          <colgroup>
            {grid.map((column) => (
              <col key={keyOf(column)} style={{ width: widthOf(column) }} />
            ))}
          </colgroup>
          <thead role="rowgroup">
            {headerRows === 2 ? (
              <>
                <tr role="row" aria-rowindex={1}>
                  {grid.map((column, index) => {
                    const slot = plan?.slots[index];
                    if (slot?.kind === 'group') {
                      return (
                        <th
                          key={`group-${String(index)}`}
                          role="columnheader"
                          scope="colgroup"
                          colSpan={slot.span}
                          className={cn(
                            'sticky top-0 z-(--z-table-header) h-6 border-b border-border-subtle bg-surface-subtle px-3 text-left align-middle font-normal',
                            index + slot.span < grid.length && 'border-r border-r-border-subtle',
                          )}
                        >
                          <span className="block truncate type-table-header">{slot.group.label}</span>
                        </th>
                      );
                    }
                    // A column under a group cell has its header in row 2; the others span both rows
                    return slot?.kind === 'covered' ? null : leafHeader(column, index, 'tall');
                  })}
                </tr>
                <tr role="row" aria-rowindex={2} className="h-row-header">
                  {grid.map((column, index) =>
                    slotKind(index) === 'tall' ? null : leafHeader(column, index, 'covered'),
                  )}
                </tr>
              </>
            ) : (
              <tr role="row" aria-rowindex={1} className="h-row-header">
                {grid.map((column, index) => leafHeader(column, index, 'single'))}
              </tr>
            )}
          </thead>
          <tbody role="rowgroup">
            {status === 'loading'
              ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                  <tr
                    key={index}
                    role="row"
                    aria-hidden="true"
                    className={density === 'compact' ? 'h-row-compact' : 'h-row'}
                  >
                    {grid.map((column) => (
                      <td key={keyOf(column)} className="border-b border-border-subtle px-3">
                        {column.kind === 'data' ? (
                          <Skeleton shape="text-12" widthPct={column.column.identity === true ? 72 : 56} />
                        ) : null}
                      </td>
                    ))}
                  </tr>
                ))
              : status === 'error'
                ? bodyMessage(errorState)
                : status === 'empty'
                  ? bodyMessage(emptyState)
                  : status === 'filtered-empty' || rows.length === 0
                    ? bodyMessage(filteredEmptyState)
                    : // One flat keyed list of rows and spacers: a row that moves from the kept range into the view
                      // keeps its element, and with it the focus
                      bodyItems.map((item) => {
                        if (item.kind === 'gap') {
                          return (
                            <tr key={item.key} aria-hidden="true" style={{ height: item.height }}>
                              <td colSpan={grid.length} className="p-0" />
                            </tr>
                          );
                        }
                        const { row, index } = item;
                        const id = getRowId(row);
                        const tree = rowTree?.(row);
                        const groupTree = isGroup(tree) ? tree : undefined;
                        // Text lines up under a level 2 group's name, past where its disclosure button is
                        const spaced =
                          tree?.level === 3 || (hasSubgroups && tree?.level === 2 && groupTree === undefined);
                        const selectable = hasCheckbox(tree);
                        const isSelected = selectable && (allMatching || selected.has(id));
                        const isActive = activeRowId === id;
                        const name = rowName(row);
                        const actions = actionsOf(rowActions, row);
                        return (
                          <tr
                            key={id}
                            role="row"
                            aria-rowindex={rowOffset + index + headerRows + 1}
                            aria-level={tree?.level}
                            aria-setsize={tree?.setSize}
                            aria-posinset={tree?.posInSet}
                            aria-expanded={groupTree?.expanded}
                            aria-selected={selection === undefined || !selectable ? undefined : isSelected}
                            aria-current={isActive ? 'true' : undefined}
                            data-selected={isSelected ? '' : undefined}
                            data-active={isActive ? '' : undefined}
                            data-tone={rowTone?.(row)}
                            data-group-row={groupTree === undefined ? undefined : ''}
                            className={cn('group cursor-default', density === 'compact' ? 'h-row-compact' : 'h-row')}
                            onClick={(event: MouseEvent<HTMLTableRowElement>) => {
                              if (swallowClick.current) {
                                swallowClick.current = false;
                                return;
                              }
                              if (!isRowClick(event)) return;
                              if (groupTree === undefined || groupRowOpens) openRow(row, event);
                              else onToggleGroup?.(row);
                            }}
                            onAuxClick={(event: MouseEvent<HTMLTableRowElement>) => {
                              if (event.button === 1 && groupTree === undefined && isRowClick(event)) {
                                openRow(row, event);
                              }
                            }}
                            {...contextHandlers(index, id, actions.length > 0)}
                          >
                            {grid.map((column, columnIndex) => {
                              const left = stickyLeft(column);
                              const first = columnIndex === 0;
                              const identity = column.kind === 'data' && column.column.identity === true;
                              const Cell = cellTag(identity);
                              const tip = column.kind === 'data' ? column.column.cellTip?.(row) : undefined;
                              const cellNode = (
                                <Cell
                                  key={keyOf(column)}
                                  role={identity ? 'rowheader' : 'gridcell'}
                                  scope={identity ? ROW_SCOPE : undefined}
                                  aria-label={
                                    column.kind !== 'data'
                                      ? undefined
                                      : (column.column.cellLabel?.(row) ??
                                        // The disclosure button's name is not the group row header's: that is the row's name
                                        (identity && groupTree !== undefined ? name : undefined))
                                  }
                                  aria-describedby={
                                    tip === undefined
                                      ? undefined
                                      : describe(`${String(index)}-${String(columnIndex)}`, tip)
                                  }
                                  {...cellProps(index, columnIndex)}
                                  style={left === null ? undefined : { left }}
                                  className={cn(
                                    // `group/cell`: what a control in the cell shows for the cell's own hover and focus
                                    'group/cell border-b border-border-subtle px-3 outline-none focus-visible:focus-ring-inset',
                                    // A group row is a band of the header's tone in the strong body type (12-tables.md
                                    // section 1); hover, selected and active read over it
                                    groupTree === undefined
                                      ? 'bg-surface font-normal'
                                      : 'bg-surface-subtle type-body-strong',
                                    'group-data-[tone=own]:bg-primary-subtle',
                                    'group-hover:bg-surface-hover group-data-active:bg-surface-selected group-data-selected:bg-surface-selected',
                                    left !== null && 'sticky z-(--z-pinned-cell)',
                                    first && 'group-data-active:row-active-edge',
                                    column.kind === 'select' && 'px-0 text-center',
                                    column.kind === 'actions' && 'px-2 text-right',
                                    column.kind === 'actions' && pinActions && 'sticky right-0 z-(--z-pinned-cell)',
                                    // The border takes 1 px of the cell's width: 6 px of padding plus it keeps the
                                    // trigger where it is when the edge appears
                                    column.kind === 'actions' && pinEdge && 'border-l border-l-border pl-1.5',
                                    column.kind === 'data' && ALIGN[COLUMN_TYPES[column.column.type].align],
                                    identity &&
                                      'group-data-active:text-primary-text group-data-selected:text-primary-text',
                                    // The rows of a group sit under its name, past the disclosure button
                                    identity && tree !== undefined && tree.level >= 2 && 'pl-10',
                                  )}
                                >
                                  {column.kind === 'select' ? (
                                    selectable ? (
                                      <Checkbox
                                        checked={
                                          isSelected
                                            ? true
                                            : selection?.indeterminateIds?.has(id)
                                              ? 'indeterminate'
                                              : false
                                        }
                                        label={t('selectRow', { name })}
                                        labelDisplay="visually-hidden"
                                        tabIndex={-1}
                                        // One change per click. The checkbox re-dispatches the click, with its
                                        // modifiers, on its input, and its change carries that event: Shift is read here
                                        onCheckedChange={(_checked, details) =>
                                          toggleRow(id, details.event instanceof MouseEvent && details.event.shiftKey)
                                        }
                                        className="justify-center"
                                      />
                                    ) : null
                                  ) : column.kind === 'actions' ? (
                                    actions.length === 0 ? null : (
                                      <Menu
                                        align="end"
                                        open={menuOpen('row', id)}
                                        onOpenChange={onMenuChange('row', id)}
                                        // Back to the cell, not the trigger, so the arrow keys work again
                                        finalFocus={() => cellElement(index, columnIndex) ?? true}
                                        trigger={
                                          <IconButton
                                            icon={Ellipsis}
                                            size="icon-xs"
                                            variant="ghost"
                                            tabIndex={-1}
                                            label={t('rowActions', { name })}
                                          />
                                        }
                                        items={rowMenuItems(actions, row, id)}
                                      />
                                    )
                                  ) : identity && groupTree !== undefined ? (
                                    <span className="flex min-w-0 items-center gap-2">
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        aria-label={
                                          groupTree.label ??
                                          t(groupTree.expanded ? 'collapseGroup' : 'expandGroup', { name })
                                        }
                                        onClick={() => onToggleGroup?.(row)}
                                        className="flex size-5 shrink-0 items-center justify-center rounded-sm text-foreground-tertiary outline-none hover:text-foreground focus-visible:focus-ring"
                                      >
                                        <Icon
                                          icon={ChevronRight}
                                          size="sm"
                                          className={cn('transition-transform', groupTree.expanded && 'rotate-90')}
                                        />
                                      </button>
                                      <span className="min-w-0 flex-1">{column.column.cell(row)}</span>
                                    </span>
                                  ) : identity && spaced ? (
                                    <span className="flex min-w-0 items-center gap-2">
                                      <span aria-hidden="true" data-tree-spacer="" className="size-5 shrink-0" />
                                      <span className="min-w-0 flex-1">{column.column.cell(row)}</span>
                                    </span>
                                  ) : (
                                    column.column.cell(row)
                                  )}
                                </Cell>
                              );
                              return tip === undefined ? (
                                cellNode
                              ) : (
                                <Tooltip
                                  key={keyOf(column)}
                                  content={tip.content}
                                  detail={tip.detail}
                                  purpose="label"
                                  disabled={controlCell === `${String(index)}:${String(columnIndex)}`}
                                >
                                  {cellNode}
                                </Tooltip>
                              );
                            })}
                          </tr>
                        );
                      })}
          </tbody>
        </table>
      </div>
      <RowContextMenu
        point={contextOpenId === null ? null : (contextMenu?.point ?? null)}
        items={contextRow === undefined ? [] : rowMenuItems(contextActions, contextRow, contextMenu?.rowId ?? '')}
        name={t('rowActions', { name: contextRow === undefined ? '' : rowName(contextRow) })}
        onClose={() => setContextMenu(null)}
        finalFocus={() => {
          if (contextMenu === null || contextMenu.seq !== openings.current) return false;
          return (contextIndex === undefined ? null : cellElement(contextIndex, contextMenu.column)) ?? true;
        }}
      />
      <div hidden>
        {descriptions.map((description) => (
          <span key={description.id} id={description.id}>
            {description.text}
          </span>
        ))}
      </div>
      {/* No count while the first rows load: "0 keywords" would be wrong */}
      {hideCountOnlyFooter && server === undefined && footerNote === undefined ? null : (
        <TableFooter countText={status === 'loading' ? null : footerCount} note={footerNote} server={server} />
      )}
    </div>
  );
}

interface HeaderContentProps<TRow> {
  column: DataTableColumn<TRow>;
  sortKey: SortKey | null;
  /** 1 or 2 when two keys sort the table. */
  sortIndex: number | null;
  onSort: (additive: boolean) => void;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  /** Where focus goes when the options menu closes: the header cell. */
  finalFocus: () => HTMLElement | true;
  items: MenuItemDef[];
  optionsLabel: string;
}

/** A column header: the label (a sort button when the column sorts), its sort state and its options menu. */
function HeaderContent<TRow>({
  column,
  sortKey,
  sortIndex,
  onSort,
  menuOpen,
  onMenuOpenChange,
  finalFocus,
  items,
  optionsLabel,
}: HeaderContentProps<TRow>): ReactElement {
  const text = (
    <span className={cn('truncate type-table-header', sortKey !== null && 'text-foreground')}>{column.header}</span>
  );
  // The mark is decoration: the header's text stays the column's name
  const label =
    column.headerIcon === undefined ? (
      text
    ) : (
      <span className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden="true" className="flex shrink-0 items-center">
          {column.headerIcon}
        </span>
        {text}
      </span>
    );
  const sortable = column.sortValue !== undefined;
  return (
    // The flex container occupies the available cell width inside <th>, so right-0 places the
    // options chevron wrapper at the cell's right edge without overlapping the sort button.
    <span className="group/header relative flex min-w-0 items-center gap-1">
      {sortable ? (
        <button
          type="button"
          tabIndex={-1}
          onClick={(event) => onSort(event.shiftKey)}
          className="flex min-w-0 items-center gap-1 rounded-sm"
        >
          {label}
          {sortKey === null ? null : (
            <Icon
              icon={sortKey.desc ? ArrowDownWideNarrow : ArrowUpNarrowWide}
              size="sm"
              className="shrink-0 text-foreground"
            />
          )}
          {sortIndex === null ? null : <span className="num type-micro text-foreground-tertiary">{sortIndex}</span>}
        </button>
      ) : (
        label
      )}
      {items.length === 0 ? null : (
        <span
          className={cn(
            'pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 bg-surface-subtle opacity-0 group-focus-within/header:pointer-events-auto group-focus-within/header:opacity-100 group-hover/header:pointer-events-auto group-hover/header:opacity-100',
            menuOpen && 'pointer-events-auto opacity-100',
          )}
        >
          <Menu
            open={menuOpen}
            onOpenChange={onMenuOpenChange}
            finalFocus={finalFocus}
            trigger={
              <IconButton icon={ChevronDown} size="icon-xs" variant="ghost" tabIndex={-1} label={optionsLabel} />
            }
            items={items}
          />
        </span>
      )}
    </span>
  );
}
