'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import type { ExportSpec } from './cann-export';
import type { TopBarMenuAction } from '@/components/app/shell/top-bar-actions';
import { toast } from '@/components/ui/toast';
import { csvBlob, downloadBlob } from '@/lib/csv/csv-write';
import { sheetFromTable, sumOf } from '@/lib/export/infer-columns';
import { saveWorkbook, workbookNameOf } from '@/lib/export/save-workbook';
import { useExportLabels, useExportWords } from '@/lib/export/use-export-words';
import { formatInteger } from '@/lib/format';

/**
 * Registers the table in view with the page, so the Export button in the toolbar can save it. The table clears it
 * when it is not showing rows (loading, empty, error) or goes away.
 */
export function useExportSpec(spec: ExportSpec | null, onChange: (spec: ExportSpec | null) => void): void {
  useEffect(() => {
    onChange(spec);
    return () => onChange(null);
  }, [spec, onChange]);
}

// A constant, not a literal in the JSX: the i18n rule reads strings there as visible text
const EXPORT_CSV = 'csv';
const EXPORT_XLSX = 'xlsx';
/** The places of the columns of the keyword table the workbook needs by name (`KEYWORD_COLUMNS`). */
const COLUMN = { keyword: 0, pages: 3, impressions: 4, clicks: 5, position: 6 } as const;

/** The Export action of the top bar: saves the table in view as CSV, and says which rows the file holds and whether the page read them all. */
export function useCannExport(spec: ExportSpec | null): TopBarMenuAction {
  const t = useTranslations('cannibalization');
  const words = useExportWords();
  const labels = useExportLabels();
  const save = async (format: typeof EXPORT_CSV | typeof EXPORT_XLSX): Promise<void> => {
    if (spec === null) return;
    try {
      const table = spec.build();
      if (format === EXPORT_CSV) downloadBlob(csvBlob(table), spec.fileName);
      else {
        const header = (column: number): string => table.header[column] ?? '';
        await saveWorkbook(
          {
            context: spec.context,
            words,
            sheets: [
              sheetFromTable(t('export.sheet'), table, {
                kinds: {
                  [COLUMN.pages]: 'list',
                  [COLUMN.impressions]: 'integer',
                  [COLUMN.clicks]: 'integer',
                  [COLUMN.position]: 'decimal',
                },
                kpis: [
                  { label: t('export.sheet'), value: table.rows.length },
                  { label: header(COLUMN.impressions), value: sumOf(table, COLUMN.impressions) },
                  { label: header(COLUMN.clicks), value: sumOf(table, COLUMN.clicks) },
                ],
              }),
            ],
          },
          workbookNameOf(spec.fileName),
        );
      }
      const note =
        spec.truncated === null
          ? ''
          : t('export.truncatedKeywords', {
              read: formatInteger(spec.truncated.read),
              total: formatInteger(spec.truncated.total),
            });
      toast({
        type: 'success',
        title: t('export.done', {
          rows: spec.rows,
          file: format === EXPORT_CSV ? spec.fileName : workbookNameOf(spec.fileName),
        }),
        description: note === '' ? undefined : note,
      });
    } catch {
      toast({ type: 'error', title: t('export.failedTitle'), description: t('export.failedDescription') });
    }
  };
  return {
    label: t('toolbar.export'),
    disabled: spec === null,
    items: [
      { id: EXPORT_XLSX, label: labels.xlsx, onSelect: () => void save(EXPORT_XLSX) },
      { id: EXPORT_CSV, label: t('toolbar.exportCsv'), onSelect: () => void save(EXPORT_CSV) },
    ],
  };
}
