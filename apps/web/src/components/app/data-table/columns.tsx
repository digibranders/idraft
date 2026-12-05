import type { ReactElement, ReactNode } from 'react';

import type { CellTip, ColumnGroup, ColumnPriority, DataTableColumn } from './types';
import { CopyButton } from '@/components/app/cells/copy-button';
import { CollectionStatusIcon, type CollectionStatus } from '@/components/app/status/collection-progress';
import { Badge } from '@/components/ui/badge';
import { Truncate } from '@/components/ui/truncate';
import {
  EMPTY_VALUE,
  formatCurrency,
  formatDuration,
  formatInteger,
  formatTableDate,
  formatFullDateTime,
  formatLogDateTime,
  formatTableDateTime,
} from '@/lib/format';
import { COLUMN_TYPES, type ColumnType } from '@/lib/tables/column-types';
import { cn } from '@/lib/utils';

/**
 * The column helpers of 25-component-inventory.md section 7.13: each fixes its type's width, alignment,
 * default sort direction and cell, so a screen names only the header, the priority and the values.
 */

/** What a cell shows for a value that is missing (12-tables.md section 7.3): never an empty cell. */
export interface UnknownValue {
  label: string;
  tooltip?: string | undefined;
}

interface Options {
  header: string;
  headerTooltip?: string | undefined;
  /** A mark before the header label and beside the name in the column chooser (a platform's logo). */
  headerIcon?: ReactNode;
  priority?: ColumnPriority | undefined;
  /** The screen's default width, kept between the type's minimum and maximum. */
  width?: number | undefined;
  /**
   * The narrowest the column may be squeezed to, where its header needs more than its type's minimum: a long
   * capital label ("PRIORITY" in a count column, which also holds the 60 px "KD").
   */
  minWidth?: number | undefined;
  defaultVisible?: boolean | undefined;
  /** The group header over this column and its adjacent neighbours with the same group (`columnGroups` on the table). */
  group?: ColumnGroup | undefined;
  /** Whether the column sorts; on by default for the types that sort. */
  sortable?: boolean | undefined;
  /** Its cells hold `CELL_CONTROL` controls (a screen's own `cell` with a copy button or a link). */
  hasControls?: boolean | undefined;
}

const clampWidth = (type: ColumnType, width: number | undefined, minWidth: number | undefined): number | undefined => {
  if (width === undefined) return undefined;
  const spec = COLUMN_TYPES[type];
  return Math.min(spec.max, Math.max(minWidth ?? spec.min, width));
};

function base<TRow>(
  id: string,
  type: ColumnType,
  options: Options,
  cell: (row: TRow) => ReactNode,
  sortValue: ((row: TRow) => string | number | null) | undefined,
  cellTip?: ((row: TRow) => CellTip | undefined) | undefined,
): DataTableColumn<TRow> {
  return {
    id,
    type,
    header: options.header,
    headerTooltip: options.headerTooltip,
    headerIcon: options.headerIcon,
    cellTip,
    hasControls: options.hasControls,
    group: options.group,
    priority: options.priority ?? 1,
    width: clampWidth(type, options.width, options.minWidth),
    minWidth: options.minWidth,
    defaultVisible: options.defaultVisible ?? true,
    sortValue: options.sortable === false ? undefined : sortValue,
    cell,
  };
}

/** A missing value: `Not known`, or the column's own word for it, in tertiary text. Its reason is the cell's tooltip. */
function Unknown({ value, className }: { value: UnknownValue; className?: string | undefined }): ReactElement {
  return <span className={cn('text-foreground-tertiary', className)}>{value.label}</span>;
}

/** A marker before a value in one cell: the pair wraps (the marker above the value) before it spills over. */
function Marked({ marker, children }: { marker: ReactNode; children: ReactNode }): ReactElement {
  return (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5">
      {marker}
      {children}
    </span>
  );
}

/** The tooltip of a cell that shows a missing value: the reason, when the column gives one. */
const reasonTip = (value: UnknownValue | undefined): CellTip | undefined =>
  value?.tooltip === undefined ? undefined : { content: value.tooltip };

const NOT_AVAILABLE: UnknownValue = { label: EMPTY_VALUE };

export const col = {
  /**
   * The identity column: the row header, flexible width, pinned left, never hidden. With `copy` a copy button
   * for the text lies over the end of the cell, drawn on row hover and focus (12-tables.md section 6), and the
   * cell is named by the text alone, not by the button's name too.
   */
  keyword<TRow>(
    id: string,
    text: (row: TRow) => string,
    options: Options & {
      detail?: ((row: TRow) => string | undefined) | undefined;
      copy?: { label: (row: TRow) => string; announcement: string } | undefined;
      marker?: ((row: TRow) => ReactNode) | undefined;
      trailing?: ((row: TRow) => ReactNode) | undefined;
      /** Makes the cell a container, so `trailing` can show a part only from a width of the cell itself (`@sm:`). */
      containerQuery?: boolean | undefined;
    },
  ): DataTableColumn<TRow> {
    return {
      ...base(
        id,
        'keyword',
        options,
        (row) => {
          const value = text(row);
          // With a detail the cell's own tooltip shows the value and the detail
          const label =
            options.detail?.(row) === undefined ? (
              <Truncate text={value} className="text-foreground" />
            ) : (
              <span className="block min-w-0 truncate text-foreground">{value}</span>
            );
          const marker = options.marker?.(row);
          const trailing = options.trailing?.(row);
          if (
            options.copy === undefined &&
            (marker === null || marker === undefined) &&
            (trailing === null || trailing === undefined)
          ) {
            return label;
          }
          // `bg-inherit` hands the cell's own background (hover, selected) to the button's backing
          return (
            <span
              className={cn(
                'relative flex min-w-0 items-center justify-between gap-1.5 bg-inherit',
                options.containerQuery === true && '@container',
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {label}
                {marker !== undefined && marker !== null ? <span className="shrink-0">{marker}</span> : null}
              </span>
              {options.copy !== undefined && (
                <CopyButton text={value} label={options.copy.label(row)} announcement={options.copy.announcement} />
              )}
              {trailing !== undefined && trailing !== null ? <span className="shrink-0">{trailing}</span> : null}
            </span>
          );
        },
        (row) => text(row).toLocaleLowerCase(),
        (row) => {
          const detail = options.detail?.(row);
          // The value is the cell's name: its description is the detail alone
          return detail === undefined ? undefined : { content: text(row), detail, description: detail };
        },
      ),
      identity: true,
      cellLabel: options.copy === undefined && options.trailing === undefined ? undefined : text,
      hasControls: options.copy !== undefined || options.trailing !== undefined,
    };
  },

  /** Short text, such as a group path or tags, truncated with its full value on hover. */
  text<TRow>(
    id: string,
    value: (row: TRow) => string | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return base(
      id,
      'text',
      options,
      (row) => {
        const text = value(row);
        return text === null ? <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} /> : <Truncate text={text} />;
      },
      (row) => value(row)?.toLocaleLowerCase() ?? null,
      (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : undefined),
    );
  },

  /** An exact grouped count (`12,400`), left aligned in tabular figures. */
  count<TRow>(
    id: string,
    value: (row: TRow) => number | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return numeric(id, 'count', value, options, (number) => formatInteger(number));
  },

  /** How long something took, from milliseconds to its two largest units ("3 min 12 s"); sorts by the span. */
  duration<TRow>(
    id: string,
    milliseconds: (row: TRow) => number | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return numeric(id, 'count', milliseconds, options, formatDuration);
  },

  /** A search volume: as a count, sorted high to low first. */
  volume<TRow>(
    id: string,
    value: (row: TRow) => number | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return numeric(id, 'volume', value, options, (number) => formatInteger(number));
  },

  /**
   * A count with a graph beside it, sorted high to low first: the screen draws a known count's cell (the number and
   * its graph) and tooltip; a missing count shows the column's word for it, as a count column does.
   */
  volumeTrend<TRow>(
    id: string,
    value: (row: TRow) => number | null,
    options: Options & {
      unknown?: ((row: TRow) => UnknownValue) | undefined;
      known: (row: TRow, value: number) => ReactNode;
      knownTip?: ((row: TRow) => CellTip | undefined) | undefined;
    },
  ): DataTableColumn<TRow> {
    return base(
      id,
      'volumeTrend',
      options,
      (row) => {
        const number = value(row);
        return number === null ? (
          <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} />
        ) : (
          options.known(row, number)
        );
      },
      value,
      (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : options.knownTip?.(row)),
    );
  },

  /** A cost in US dollars, two decimals. */
  currency<TRow>(
    id: string,
    value: (row: TRow) => number | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return numeric(id, 'currency', value, options, (number) => formatCurrency(number));
  },

  /** A date in the project's time zone (`Sep 29`), newest first. The full time is the hover text, or shows with `withTime`. */
  date<TRow>(
    id: string,
    value: (row: TRow) => string | null,
    options: Options & {
      timeZone: string;
      secondary?: boolean | undefined;
      /** The time too (`Sep 29, 18:32`), for a log whose entries can share a day. */
      withTime?: boolean | undefined;
      /** What a row without a date shows; `Not known` when the column gives none. */
      unknown?: ((row: TRow) => UnknownValue) | undefined;
      /** A word before the date, such as a "Stale" marker; `null` for a row without one. */
      marker?: ((row: TRow) => ReactNode) | undefined;
      /** The tooltip of a row that has a date (a row without one explains itself through `unknown`). */
      cellTip?: ((row: TRow) => CellTip | undefined) | undefined;
    },
  ): DataTableColumn<TRow> {
    return base(
      id,
      'date',
      options,
      (row) => {
        const instant = value(row);
        const marker = options.marker?.(row) ?? null;
        // Beside a marker the value stays in one piece and the pair may wrap, the marker above it, rather than
        // spill into the next column of a table-fixed table, whose cells do not clip. Alone, a date may still
        // wrap at its space in a narrow column, as it always did.
        const kept = marker === null ? undefined : 'whitespace-nowrap';
        if (instant === null) {
          // A row with no date can still carry the marker (a keyword whose every check failed is stale)
          const unknown = <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} className={kept} />;
          return marker === null ? unknown : <Marked marker={marker}>{unknown}</Marked>;
        }
        const date = (
          <span
            className={cn('num', options.secondary === true && 'text-foreground-tertiary', kept)}
            title={options.withTime === true ? undefined : formatFullDateTime(instant, options.timeZone)}
          >
            {options.withTime === true
              ? formatLogDateTime(instant, options.timeZone)
              : formatTableDateTime(instant, options.timeZone)}
          </span>
        );
        return marker === null ? date : <Marked marker={marker}>{date}</Marked>;
      },
      (row) => {
        const instant = value(row);
        return instant === null ? null : Date.parse(instant);
      },
      (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : options.cellTip?.(row)),
    );
  },

  /**
   * A collection status: its glyph in the status color beside its word (17-empty-loading-error-states.md
   * section 4.1). Sorts by the word.
   */
  status<TRow>(
    id: string,
    value: (row: TRow) => { status: CollectionStatus; label: string } | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return base(
      id,
      'status',
      options,
      (row) => {
        const state = value(row);
        if (state === null) return <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} />;
        return (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <CollectionStatusIcon status={state.status} />
            <Truncate text={state.label} />
          </span>
        );
      },
      (row) => value(row)?.label.toLocaleLowerCase() ?? null,
      (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : undefined),
    );
  },

  /**
   * A rank: left aligned, best (lowest) first. The cell is the screen's, since what it shows depends on the
   * check (a number, `>20`, Pending, a failure); `sortValue` is the rank, or `null` for a keyword with none,
   * which sorts last both ways (12-tables.md sections 6 and 8).
   */
  rank<TRow>(id: string, sortValue: (row: TRow) => number | null, options: RichOptions<TRow>): DataTableColumn<TRow> {
    return rich(id, 'rank', sortValue, options);
  },

  /** A change in rank: left aligned, the biggest improvement first; `null` sorts last both ways. */
  rankDelta<TRow>(
    id: string,
    sortValue: (row: TRow) => number | null,
    options: RichOptions<TRow>,
  ): DataTableColumn<TRow> {
    return rich(id, 'rankDelta', sortValue, options);
  },

  /** A URL: left aligned, A to Z; `null` sorts last both ways. */
  url<TRow>(id: string, sortValue: (row: TRow) => string | null, options: RichOptions<TRow>): DataTableColumn<TRow> {
    return rich(id, 'url', sortValue, options);
  },

  /** SERP features: icon slots, left aligned (12-tables.md section 6, `SERPFeatureList`). */
  features<TRow>(
    id: string,
    sortValue: (row: TRow) => number | null,
    options: RichOptions<TRow>,
  ): DataTableColumn<TRow> {
    return rich(id, 'features', sortValue, options);
  },

  /** AI Overview: status and citation, left aligned (12-tables.md section 6, `AIOverviewStatus`). */
  aiOverview<TRow>(
    id: string,
    sortValue: (row: TRow) => number | string | null,
    options: RichOptions<TRow>,
  ): DataTableColumn<TRow> {
    return rich(id, 'aiOverview', sortValue, options);
  },

  /** Search volume trend sparkline: canvas, left aligned (15-data-visualization.md section 9). Never sorts. */
  sparkline<TRow>(id: string, options: RichOptions<TRow>): DataTableColumn<TRow> {
    return rich(id, 'sparkline', () => null, { ...options, sortable: false });
  },

  /** A competitor's organic rank, left aligned with color swatch (12-tables.md CompetitorCell). */
  competitor<TRow>(id: string, options: RichOptions<TRow>): DataTableColumn<TRow> {
    return rich(id, 'competitor', () => null, { ...options, sortable: false });
  },

  /** A neutral badge, such as an intent. */
  badge<TRow>(
    id: string,
    value: (row: TRow) => { label: string; detail?: string | undefined } | null,
    options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  ): DataTableColumn<TRow> {
    return base(
      id,
      'badge',
      options,
      (row) => {
        const badge = value(row);
        if (badge === null) return <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} />;
        // A long label ends in an ellipsis inside the cell (the badge is a block for that, 22 px high with the text
        // centered), and the detail ("+2") keeps its place
        const label = (
          <Badge className="block min-w-0 shrink truncate pt-0.5" data-truncate="">
            {badge.label}
          </Badge>
        );
        return badge.detail === undefined ? (
          <span className="flex min-w-0">{label}</span>
        ) : (
          <span className="flex min-w-0 items-center gap-1">
            {label}
            <span className="shrink-0 type-label">{badge.detail}</span>
          </span>
        );
      },
      (row) => value(row)?.label.toLocaleLowerCase() ?? null,
      (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : undefined),
    );
  },
};

/** The options of a column whose cell and tooltip the screen builds, since they depend on more than one value. */
interface RichOptions<TRow> extends Options {
  /** The cell's content. */
  cell: (row: TRow) => ReactNode;
  /** The cell's tooltip and description; the table puts it on the cell that holds the focus. */
  cellTip?: ((row: TRow) => CellTip | undefined) | undefined;
}

function rich<TRow>(
  id: string,
  type: Extract<ColumnType, 'rank' | 'rankDelta' | 'url' | 'features' | 'aiOverview' | 'sparkline' | 'competitor'>,
  sortValue: (row: TRow) => string | number | null,
  options: RichOptions<TRow>,
): DataTableColumn<TRow> {
  return base(id, type, options, options.cell, sortValue, options.cellTip);
}

function numeric<TRow>(
  id: string,
  type: Extract<ColumnType, 'count' | 'volume' | 'currency'>,
  value: (row: TRow) => number | null,
  options: Options & { unknown?: ((row: TRow) => UnknownValue) | undefined },
  format: (value: number) => string,
): DataTableColumn<TRow> {
  return base(
    id,
    type,
    options,
    (row) => {
      const number = value(row);
      return number === null ? (
        <Unknown value={options.unknown?.(row) ?? NOT_AVAILABLE} />
      ) : (
        <span className="num">{format(number)}</span>
      );
    },
    value,
    (row) => (value(row) === null ? reasonTip(options.unknown?.(row)) : undefined),
  );
}
