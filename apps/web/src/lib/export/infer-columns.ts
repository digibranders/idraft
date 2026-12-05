import type { ColumnKind, ExportColumn, ExportKpi, ExportSheet, ExportValue } from './workbook-types';
import type { CsvCell, CsvTable } from '@/lib/csv/csv-write';

const WEB_ADDRESS = /^https?:\/\//i;
const PERCENT = 100;

/**
 * The kind of a column that does not name its own, from what it holds: whole numbers, numbers, web addresses, else
 * text, and the first column the title of its row when it is text. A percent or a tag is never guessed: a table
 * that has one names its kinds itself.
 */
function kindOf(values: readonly CsvCell[], first: boolean): ColumnKind {
  const known = values.filter((value) => value !== null);
  if (known.length > 0 && known.every((value) => typeof value === 'number')) {
    return known.every((value) => Number.isInteger(value)) ? 'integer' : 'decimal';
  }
  if (known.length > 0 && known.every((value) => typeof value === 'string' && WEB_ADDRESS.test(value))) return 'url';
  return first ? 'title' : 'text';
}

/** The kinds a table names for some of its columns, by the place of the column; the others are read from the values. */
export type KindsByColumn = Readonly<Record<number, ColumnKind>>;

export const inferColumns = (table: CsvTable, kinds: KindsByColumn = {}): ExportColumn[] =>
  table.header.map((header, index) => ({
    header,
    kind:
      kinds[index] ??
      kindOf(
        table.rows.map((row) => row[index] ?? null),
        index === 0,
      ),
  }));

/**
 * A CSV value as the workbook holds it: a percent the CSV writes as 0 to 100 becomes a fraction, and a day or a
 * moment written as ISO text becomes a date. Text that is no date stays text.
 */
function valueOf(value: CsvCell, kind: ColumnKind, fractions: boolean): ExportValue {
  if (kind === 'percent' && typeof value === 'number') return fractions ? value : value / PERCENT;
  if ((kind === 'date' || kind === 'datetime') && typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value;
}

export interface SheetFromTableOptions {
  kpis?: readonly ExportKpi[];
  kinds?: KindsByColumn;
  /** The table already writes its percents as fractions (0.254), so they are kept as they are. */
  fractions?: boolean;
}

/** A table written for CSV as a sheet of a workbook: the kinds it names, the rest read from its values. */
export function sheetFromTable(name: string, table: CsvTable, options: SheetFromTableOptions = {}): ExportSheet {
  const columns = inferColumns(table, options.kinds);
  const converts = columns.some(({ kind }) => kind === 'percent' || kind === 'date' || kind === 'datetime');
  return {
    name,
    ...(options.kpis === undefined ? {} : { kpis: options.kpis }),
    columns,
    rows: converts
      ? table.rows.map((row) =>
          columns.map((column, index) => valueOf(row[index] ?? null, column.kind, options.fractions ?? false)),
        )
      : table.rows,
  };
}

/** The sum of a column of counts, the cells that are not known left out; null when none is known. */
export function sumOf(table: CsvTable, column: number): number | null {
  let sum: number | null = null;
  for (const row of table.rows) {
    const value = row[column];
    if (typeof value === 'number') sum = (sum ?? 0) + value;
  }
  return sum;
}
