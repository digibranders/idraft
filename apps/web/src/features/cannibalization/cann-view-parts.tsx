'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import type { CannRead } from './cann-reads';
import type { BoardColumn, BoardResize } from '@/components/app/table/board-table';
import { widthsDiffer } from '@/components/app/table/board-widths';
import { useColumnWidths } from '@/components/app/table/use-column-widths';
import { InlineError } from '@/components/app/status/inline-error';

/** What the table panel shows when its read failed. */
export function ReadError({ read }: { read: CannRead<unknown> }): ReactElement {
  const t = useTranslations('cannibalization.states');
  return (
    <InlineError
      title={t('loadFailedTitle')}
      reason={t('loadFailedReason')}
      errorId={read.errorId}
      onRetry={read.retry}
      retrying={read.retrying}
      retryLabel={t('retry')}
    />
  );
}

/** The adjustable widths of one table: what its BoardTable takes, and the reset the panel shows while any differ. */
export function useCannWidths(
  tableId: string,
  columns: readonly Pick<BoardColumn<unknown>, 'id' | 'width' | 'least' | 'widest'>[],
): { resize: BoardResize; onResetWidths: (() => void) | undefined } {
  const t = useTranslations('cannibalization.widths');
  const { widths, setWidth, reset } = useColumnWidths(`cannibalization-${tableId}`);
  const resize = useMemo(
    (): BoardResize => ({
      widths,
      onChange: setWidth,
      label: (column) => t('separator', { column }),
      valueText: (count) => t('value', { count }),
    }),
    [widths, setWidth, t],
  );
  return { resize, onResetWidths: widthsDiffer(columns, widths) ? reset : undefined };
}
