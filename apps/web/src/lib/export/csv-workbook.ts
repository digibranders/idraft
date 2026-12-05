import { sheetFromTable } from './infer-columns';
import { saveWorkbook, workbookNameOf } from './save-workbook';
import type { ContextLine, ExportWords } from './workbook-types';
import { parseCsv } from '@/lib/csv/csv';
import { holdDownloads, type CsvCell, type CsvTable, type SavedFile } from '@/lib/csv/csv-write';

const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * A CSV file as a table with typed cells. A CSV holds text only, so a column is read as numbers when every cell it
 * has is one; an empty cell is nothing, and the apostrophe a writer put before a cell that looks like a formula is
 * taken off (the workbook writes it again).
 */
export function tableFromCsv(text: string): CsvTable {
  const [header = [], ...lines] = parseCsv(text);
  const numeric = header.map((_, column) => {
    const cells = lines.map((line) => line[column] ?? '').filter((cell) => cell !== '');
    return cells.length > 0 && cells.every((cell) => NUMBER.test(cell));
  });
  const rows = lines.map((line) =>
    header.map((_, column): CsvCell => {
      const cell = line[column] ?? '';
      if (cell === '') return null;
      if (numeric[column] === true) return Number(cell);
      return /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
    }),
  );
  return { header, rows };
}

/** `internal-links-pages.csv` as the name of its sheet: "Internal links pages". */
export function sheetNameOf(fileName: string): string {
  const words = fileName
    .replace(/\.csv$/i, '')
    .replaceAll(/[-_]+/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A CSV file a page made, as a workbook of one sheet with the count of its rows above the table. */
export async function saveCsvAsWorkbook(
  file: SavedFile,
  words: ExportWords,
  context: readonly ContextLine[] = [],
): Promise<void> {
  const table = tableFromCsv(await file.blob.text());
  await saveWorkbook(
    {
      context,
      words,
      sheets: [
        sheetFromTable(sheetNameOf(file.name), table, { kpis: [{ label: words.rows, value: table.rows.length }] }),
      ],
    },
    workbookNameOf(file.name),
  );
}

/**
 * Runs a page's CSV export and writes what it made as a workbook instead. An export that made no file (nothing to
 * export, and it said so itself) writes none.
 */
export async function exportAsWorkbook(run: () => Promise<void>, words: ExportWords): Promise<void> {
  for (const file of await holdDownloads(run)) await saveCsvAsWorkbook(file, words);
}
