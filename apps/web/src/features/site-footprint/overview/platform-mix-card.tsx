'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { PLATFORM_TOKEN, RING_ID } from './card-kit';
import { RingCard } from './ring-card';
import type { TabContext } from '../tab-context';
import { formatInteger, formatPercent } from '@/lib/format';
import { messageKey } from '@/lib/site-footprint/message-key';

/** Answers by platform: only under All platforms, where answers add up. */
export function PlatformMixCard({
  context,
  refetching,
}: {
  context: TabContext;
  refetching: boolean;
}): ReactElement | null {
  const t = useTranslations('siteFootprint.overview.platformMix');
  const root = useTranslations('siteFootprint');
  if (context.state.platform !== 'all') return null;
  const rows = context.overview.answers_by_platform;
  const total = rows.reduce((sum, row) => sum + row.answers, 0);
  const segments = rows.map((row) => ({
    id: row.platform,
    name: root(`platforms.${messageKey(row.platform)}`),
    token: PLATFORM_TOKEN[row.platform],
  }));
  return (
    <RingCard
      title={t('title')}
      what={t('what')}
      how={t('how')}
      summary={segments
        .map((segment, index) => `${segment.name}: ${formatInteger(rows[index]?.answers ?? 0)}`)
        .join(', ')}
      segments={segments}
      rings={[
        {
          id: RING_ID,
          label: t('title'),
          center: t('center', { count: total }),
          counts: rows.map((row) => row.answers),
        },
      ]}
      column={t('caption')}
      caption={t('caption')}
      none={root('measures.na')}
      tip={(segment, share, count) => t('tip', { name: segment.name, share, count })}
      formatShare={(value) => formatPercent(value, { decimals: 0 })}
      refetching={refetching}
    />
  );
}
