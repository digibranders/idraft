'use client';

import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, type ReactElement } from 'react';

import type { ExportSpec } from './cann-export';
import { IconButton } from '@/components/ui/icon-button';
import { Menu } from '@/components/ui/menu';
import { toast } from '@/components/ui/toast';
import { csvBlob, downloadBlob } from '@/lib/csv/csv-write';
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

/** Saves the table in view as CSV, from the top bar, and says which rows the file holds and whether the page read them all. */
export function ExportButton({ spec }: { spec: ExportSpec | null }): ReactElement {
  const t = useTranslations('cannibalization');
  const save = (): void => {
    if (spec === null) return;
    try {
      downloadBlob(csvBlob(spec.build()), spec.fileName);
      const note =
        spec.truncated === null
          ? ''
          : t('export.truncatedKeywords', {
              read: formatInteger(spec.truncated.read),
              total: formatInteger(spec.truncated.total),
            });
      toast({
        type: 'success',
        title: t('export.done', { rows: spec.rows, file: spec.fileName }),
        description: note === '' ? undefined : note,
      });
    } catch {
      toast({ type: 'error', title: t('export.failedTitle'), description: t('export.failedDescription') });
    }
  };
  return (
    <Menu
      align="end"
      trigger={
        <IconButton
          icon={Download}
          iconSize="md"
          size="icon"
          label={t('toolbar.export')}
          tooltipSide="bottom"
          disabled={spec === null}
        />
      }
      items={[{ id: EXPORT_CSV, label: t('toolbar.exportCsv'), onSelect: save }]}
    />
  );
}
