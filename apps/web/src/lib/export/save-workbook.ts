import { buildWorkbook } from './build-workbook';
import { readWorkbookColors } from './export-colors';
import type { ExportBook } from './workbook-types';
import { downloadBlob } from '@/lib/csv/csv-write';

/** Writes the workbook with the colors of the light theme and hands it to the browser under `name`. */
export async function saveWorkbook(book: ExportBook, name: string): Promise<void> {
  downloadBlob(await buildWorkbook(book, readWorkbookColors()), name);
}

/** The name of the workbook that goes with a CSV file: the same name with the other ending. */
export const workbookNameOf = (csvName: string): string => csvName.replace(/\.csv$/i, '') + '.xlsx';
