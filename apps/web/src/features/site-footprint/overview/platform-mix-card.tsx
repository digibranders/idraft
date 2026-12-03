'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { PLATFORM_TOKEN } from './card-kit';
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
    count: row.answers,
  }));
  return (
    <RingCard
      title={t('title')}
      what={t('what')}
      how={t('how')}
      summary={segments.map((segment) => `${segment.name}: ${formatInteger(segment.count)}`).join(', ')}
      segments={segments}
      center={t('center', { count: total })}
      column={t('caption')}
      caption={t('caption')}
      none={root('measures.na')}
      tip={(segment, value) => t('tip', { name: segment.name, share: value, count: segment.count })}
      formatShare={(value) => formatPercent(value, { decimals: 0 })}
      formatCount={formatInteger}
      refetching={refetching}
    />
  );
}
