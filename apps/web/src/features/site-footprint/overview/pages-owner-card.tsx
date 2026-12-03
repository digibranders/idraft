'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RingCard } from './ring-card';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { formatInteger, formatPercent } from '@/lib/format';

/** Whose pages the links of the sampled answers lead to: the brand, a competitor the project tracks, anyone else. */
export function PagesOwnerCard({
  context,
  refetching,
}: {
  context: TabContext;
  refetching: boolean;
}): ReactElement | null {
  const t = useTranslations('siteFootprint.overview.owner');
  const root = useTranslations('siteFootprint');
  const mix = context.overview.source_mix;
  if (mix === null) return null;
  const site = siteOf(context.brand, context.ownSite, root);
  const segments = [
    {
      id: 'own',
      name: t('yours', { own: String(context.own), domain: context.brand }),
      token: 'chart-1',
      count: mix.counts.own,
    },
    { id: 'competitor', name: t('competitor'), token: 'chart-4', count: mix.counts.competitor },
    { id: 'other', name: t('other'), token: 'chart-bar-neutral', count: mix.counts.other },
  ];
  const share = mix.shares === null ? null : formatPercent(mix.shares.own, { decimals: 0 });
  return (
    <RingCard
      title={t('title')}
      what={t('what')}
      how={t('how')}
      summary={segments.map((segment) => `${segment.name}: ${formatInteger(segment.count)}`).join(', ')}
      segments={segments}
      center={
        share === null
          ? root('measures.na')
          : context.own
            ? t('center', { share })
            : t('centerOther', { share, domain: site })
      }
      column={t('column')}
      caption={t('caption')}
      none={t('none')}
      tip={(segment, value) => t('tip', { name: segment.name, share: value, count: segment.count })}
      formatShare={(value) => formatPercent(value, { decimals: 0 })}
      formatCount={formatInteger}
      refetching={refetching}
    />
  );
}
