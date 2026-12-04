'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { BarCard } from './bar-card';
import { countAndShare } from './share';
import type { TabContext } from '../tab-context';
import { formatInteger, formatPercent } from '@/lib/format';

/** Answers that ran a search, and of those the ones that retrieved and the ones that cited your site. */
export function OwnFunnelCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.funnel');
  const { totals } = context.overview;
  const searched = totals.answers_with_fanout;
  const row = (id: 'searched' | 'retrieved' | 'cited', count: number, own: boolean) => ({
    id,
    label: t(`${id}.label`),
    own,
    value: {
      kind: 'value' as const,
      value: count,
      valueText: id === 'searched' ? formatInteger(count) : countAndShare(count, searched),
      contextText: null,
    },
    accessibleText: t(`${id}.row`, {
      count,
      total: id === 'searched' ? totals.answers : searched,
      share: formatPercent(count / (id === 'searched' ? totals.answers : searched), { decimals: 0 }),
    }),
  });
  const rows =
    searched === 0
      ? []
      : [
          row('searched', searched, false),
          row('retrieved', totals.own_retrieved, true),
          row('cited', totals.own_cited, true),
        ];
  return (
    <BarCard
      title={t('title')}
      meta={t('meta')}
      what={t('what')}
      how={t('how', { platform: context.platform })}
      caption={t('title')}
      labelHeader={t('label')}
      valueHeader={t('value')}
      rows={rows}
      max={searched}
      emptyTitle={t('emptyTitle')}
      emptyReason={t('emptyReason', { platform: context.platform })}
    />
  );
}
