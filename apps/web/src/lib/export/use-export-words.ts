'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import type { ExportWords } from './workbook-types';

/** The words a workbook writes by itself (the About sheet, the note of a sheet that holds the first rows only). */
export function useExportWords(): ExportWords {
  const t = useTranslations('exports');
  return useMemo(
    () => ({
      about: t('about'),
      sheet: t('sheet'),
      rows: t('rows'),
      notes: [t('notKnown'), t('times')],
      capped: (shown, total) => t('capped', { shown, total }),
    }),
    [t],
  );
}
