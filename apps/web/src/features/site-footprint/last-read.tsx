'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { formatCurrency, formatTableDateTime } from '@/lib/format';
import type { LastRead as LastReadData } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/**
 * The line of the last read: when it ran, how it was started, what it cost and the rows stored against the provider's total, per
 * platform. The cost is the provider's, recorded after the read; the rows say whether the sample was cut.
 */
export function LastRead({ read, timeZone }: { read: LastReadData; timeZone: string }): ReactElement {
  const t = useTranslations('siteFootprint');
  const rows = read.rows
    .map((row) =>
      t('lastRead.rows', {
        platform: t(`platforms.${messageKey(row.platform)}`),
        stored: row.stored,
        total: row.total,
      }),
    )
    .join('; ');
  return (
    <p className="num type-meta">
      {t('lastRead.line', {
        date: formatTableDateTime(read.at, timeZone),
        trigger: t(`lastRead.triggers.${read.trigger}`),
        cost: read.cost_usd === null ? t('measures.na') : formatCurrency(read.cost_usd, { context: 'summary' }),
        rows,
      })}
    </p>
  );
}
