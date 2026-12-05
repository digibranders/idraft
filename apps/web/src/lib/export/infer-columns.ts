import type { ColumnKind, ExportColumn, ExportKpi, ExportSheet } from './workbook-types';
import type { CsvCell, CsvTable } from '@/lib/csv/csv-write';

const WEB_ADDRESS = /^https?:\/\//i;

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

export const inferColumns = (table: CsvTable): ExportColumn[] =>
  table.header.map((header, index) => ({
    header,
    kind: kindOf(
      table.rows.map((row) => row[index] ?? null),
      index === 0,
    ),
  }));

/** A table written for CSV as a sheet of a workbook, until its export names the kinds of its columns. */
export const sheetFromTable = (name: string, table: CsvTable, kpis?: readonly ExportKpi[]): ExportSheet => ({
  name,
  ...(kpis === undefined ? {} : { kpis }),
  columns: inferColumns(table),
  rows: table.rows,
});
