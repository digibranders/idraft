'use client';

import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import type { ReactElement } from 'react';

import { Icon } from '@/components/ui/icon';
import { Tooltip } from '@/components/ui/tooltip';
import type { BoardColumn, BoardSort } from '@/components/app/table/board-table';
import { cn } from '@/lib/utils';

const HEADER =
  'sticky top-0 z-(--z-table-header) h-row-header border-b border-border bg-surface-subtle px-3 text-left align-middle font-normal not-last:border-r not-last:border-r-border-subtle';
const CELL = 'border-b border-border-subtle px-3';

export interface RetrievalTableProps<TRow> {
  caption: string;
  columns: readonly BoardColumn<TRow>[];
  rows: readonly TRow[];
  rowId: (row: TRow) => string;
  sort: BoardSort;
  onSortChange: (next: BoardSort) => void;
  busy: boolean;
}

/**
 * The table of a tab whose rows open nothing (no drawer in this version): the sortable headers and the look of the
 * board table, without its row button. A name sorts A to Z first, a number high to low first.
 */
export function RetrievalTable<TRow>({
  caption,
  columns,
  rows,
  rowId,
  sort,
  onSortChange,
  busy,
}: RetrievalTableProps<TRow>): ReactElement {
  const minWidth = columns.reduce((sum, column) => sum + (column.width ?? 280), 0);
  return (
    <div className="relative isolate min-h-0 flex-1 overflow-auto">
      <table
        aria-busy={busy ? true : undefined}
        className="table-fixed border-separate border-spacing-0 type-table"
        style={{ width: '100%', minWidth: `${String(minWidth)}px` }}
      >
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          {columns.map((column) => (
            <col key={column.id} style={column.width === null ? undefined : { width: `${String(column.width)}px` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => {
              const key = column.sortKey;
              const active = key !== undefined && sort.key === key;
              const label = (
                <span className={cn('truncate type-table-header', active && 'text-foreground')}>{column.header}</span>
              );
              const content =
                key === undefined ? (
                  <span className="flex min-w-0 items-center gap-1.5">{label}</span>
                ) : (
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-1 rounded-sm outline-none focus-visible:focus-ring"
                    onClick={() =>
                      onSortChange({
                        key,
                        dir: active ? (sort.dir === 'desc' ? 'asc' : 'desc') : key === 'name' ? 'asc' : 'desc',
                      })
                    }
                  >
                    {label}
                    {active ? (
                      <Icon
                        icon={sort.dir === 'asc' ? ArrowUpNarrowWide : ArrowDownWideNarrow}
                        size="sm"
                        className="shrink-0 text-foreground"
                      />
                    ) : null}
                  </button>
                );
              return (
                <th
                  key={column.id}
                  scope="col"
                  className={HEADER}
                  aria-sort={
                    key === undefined ? undefined : active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                  }
                >
                  {column.tip === undefined ? (
                    content
                  ) : (
                    <Tooltip content={column.tip} side="bottom">
                      {content}
                    </Tooltip>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowId(row)} className="h-row bg-surface hover:bg-surface-hover">
              {columns.map((column) => (
                <td key={column.id} className={CELL}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
