/** A value of an exported table: text, a number, a moment, or nothing (not known, never 0). */
export type ExportValue = string | number | Date | null;

/**
 * What a column holds, so a workbook can type, format, align and size it without reading its header
 * (docs/superpowers/specs/2026-12-05-excel-export-design.md section 4.4).
 */
export type ColumnKind =
  | 'title'
  | 'text'
  | 'url'
  | 'list'
  | 'tag'
  | 'integer'
  | 'decimal'
  | 'percent'
  | 'currency'
  | 'delta'
  | 'rank'
  | 'score'
  | 'date'
  | 'datetime';

export interface ExportColumn {
  /** The words of the header, from the message catalog. */
  header: string;
  kind: ColumnKind;
  /** A name over this column and the columns beside it that carry the same one: an engine over its three counts. */
  band?: string;
}

/** A figure of the strip above the table. A percent is a fraction: 0.254 is shown as 25.4%. */
export interface ExportKpi {
  label: string;
  /** Null leaves the tile empty: a figure that is not known is never 0. */
  value: number | null;
  kind?: 'integer' | 'decimal' | 'percent';
}

export interface ExportSheet {
  /** The name of the tab; the workbook cuts it to what a sheet name can hold and numbers a name that is taken. */
  name: string;
  /** The heading above the table; the name when left out. */
  title?: string;
  /** Up to six figures, as the page shows them above its table. */
  kpis?: readonly ExportKpi[];
  columns: readonly ExportColumn[];
  rows: readonly (readonly ExportValue[])[];
}

/** A line of facts above the table: what was exported, and how. */
export type ContextLine = readonly [label: string, value: string];

/** The words the workbook itself writes, from the message catalog (`exports`). */
export interface ExportWords {
  /** The name of the last sheet. */
  about: string;
  /** The headers of the table of sheets on it. */
  sheet: string;
  rows: string;
  /** The notes every workbook carries, one line each. */
  notes: readonly string[];
  /** What a sheet says when it holds the first rows only. */
  capped: (shown: number, total: number) => string;
}

export interface ExportBook {
  context: readonly ContextLine[];
  sheets: readonly ExportSheet[];
  words: ExportWords;
}

/** The file types of the Export menu. */
export type ExportFormat = 'xlsx' | 'csv';
