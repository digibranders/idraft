'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { FILE, PLATFORM_ROLE } from './card-kit';
import { ColumnsCard } from './columns-card';
import type { TabContext } from '../tab-context';
import type { CategorySeries } from '@/lib/charts/category-chart';
import { messageKey } from '@/lib/site-footprint/message-key';

const BANDS = ['under100', 'to999', 'to9999', 'from10000'] as const;

/** Answers in each band of modeled AI search volume, per platform. */
export function DemandBandsCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint');
  const { demand_bands: bands } = context.overview;
  const series = useMemo(
    (): CategorySeries[] =>
      bands.map((band) => ({
        id: band.platform,
        name: t(`platforms.${messageKey(band.platform)}`),
        role: PLATFORM_ROLE[band.platform],
        values: band.counts,
      })),
    [bands, t],
  );
  return (
    <ColumnsCard
      title={t('overview.bands.title')}
      what={t('overview.bands.what')}
      how={t('overview.bands.how')}
      summary={t('overview.bands.summary')}
      categories={BANDS.map((band) => t(`overview.bands.${band}`))}
      categoryHeader={t('overview.bands.header')}
      series={series}
      refetching={refetching}
      everyLabel
      fileName={FILE.bands}
    />
  );
}
