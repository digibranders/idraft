'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RingCard, type RingInput } from './ring-card';
import { MIX_KEY, PLATFORM_ORDER, RING_ID } from './card-kit';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import { formatInteger, formatPercent } from '@/lib/format';
import { messageKey } from '@/lib/site-footprint/message-key';
import type { SourceMix } from '@/lib/site-footprint/types';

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
    { id: 'own', name: t('yours', { own: String(context.own), domain: context.brand }), token: 'chart-1' },
    { id: 'competitor', name: t('competitor'), token: 'chart-4' },
    { id: 'other', name: t('other'), token: 'chart-bar-neutral' },
  ];
  const countsOf = (m: SourceMix): number[] => [m.counts.own, m.counts.competitor, m.counts.other];
  const shareOf = (m: SourceMix): string | null =>
    m.shares === null ? null : formatPercent(m.shares.own, { decimals: 0 });
  // Under All platforms the two platforms are two rings, each with its own share in the middle
  const split = context.overview.source_mix_by_platform;
  const byPlatform = PLATFORM_ORDER.flatMap((platform) => {
    const key = MIX_KEY[platform];
    const m = split?.[key];
    return m === undefined ? [] : [{ platform, mix: m }];
  });
  const loneShare = shareOf(mix);
  const loneCenter =
    loneShare === null
      ? root('measures.na')
      : context.own
        ? t('center', { share: loneShare })
        : t('centerOther', { share: loneShare, domain: site });
  const rings: RingInput[] =
    byPlatform.length > 1
      ? byPlatform.map(({ platform, mix: m }) => {
          const name = root(`platforms.${messageKey(platform)}`);
          return {
            id: platform,
            label: name,
            center: shareOf(m) ?? root('measures.na'),
            counts: countsOf(m),
            icon: <EngineLogo engine={platform} name={name} nameDisplay="visually-hidden" />,
          };
        })
      : [
          {
            id: RING_ID,
            label: t('title'),
            center: loneCenter,
            counts: countsOf(mix),
          },
        ];
  return (
    <RingCard
      title={t('title')}
      what={t('what')}
      how={t('how')}
      summary={rings
        .map((ring) =>
          segments.map((segment, index) => `${segment.name}: ${formatInteger(ring.counts[index] ?? 0)}`).join(', '),
        )
        .join('; ')}
      segments={segments}
      rings={rings}
      column={t('column')}
      caption={t('caption')}
      none={t('none')}
      tip={(segment, share, count) => t('tip', { name: segment.name, share, count })}
      formatShare={(value) => formatPercent(value, { decimals: 0 })}
      refetching={refetching}
    />
  );
}
