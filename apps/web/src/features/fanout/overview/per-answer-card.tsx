'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { BarCard } from './bar-card';
import { countAndShare } from './share';
import type { TabContext } from '../tab-context';
import { formatInteger, formatPercent } from '@/lib/format';

/** The answers by how many fan-out queries each issued: the six buckets of the read, in order. */
export function PerAnswerCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.perAnswer');
  const { histogram, totals } = context.overview;
  const rows =
    totals.answers === 0
      ? []
      : histogram.map((bucket) => {
          const label = t(`buckets.${bucket.bucket === '5+' ? 'five' : (`n${bucket.bucket}` as const)}`);
          return {
            id: bucket.bucket,
            label,
            own: false,
            value: {
              kind: 'value' as const,
              value: bucket.answers,
              valueText: countAndShare(bucket.answers, totals.answers),
              contextText: null,
            },
            accessibleText: t('row', {
              label,
              count: bucket.answers,
              total: totals.answers,
              share: formatPercent(bucket.answers / totals.answers, { decimals: 0 }),
            }),
          };
        });
  return (
    <BarCard
      title={t('title')}
      meta={t('meta', { total: totals.answers, count: totals.answers })}
      what={t('what')}
      how={t('how', { platform: context.platform })}
      caption={t('title')}
      labelHeader={t('label')}
      valueHeader={t('value', { total: formatInteger(totals.answers) })}
      rows={rows}
      emptyTitle={t('emptyTitle')}
      emptyReason={t('emptyReason')}
    />
  );
}
