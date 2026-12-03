'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { FILE, monthLabel, monthsOf, PLATFORM_ROLE } from './card-kit';
import { ColumnsCard } from './columns-card';
import type { TabContext } from '../tab-context';
import type { CategorySeries } from '@/lib/charts/category-chart';
import type { DataPlatform } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/**
 * Modeled AI search volume by month, one chart per platform each on its own scale (WP-79 D-10): the two platforms model
 * volume differently, so a shared axis would let one flatten the other, and a sum would mean nothing.
 */
export function VolumeTrendCards({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint');
  const { overview } = context;
  const platforms = useMemo(() => [...new Set(overview.trend.map((point) => point.platform))], [overview.trend]);
  return (
    <>
      {platforms.map((platform) => (
        <VolumeCard
          key={platform}
          platform={platform}
          context={context}
          refetching={refetching}
          name={t(`platforms.${messageKey(platform)}`)}
        />
      ))}
    </>
  );
}

function VolumeCard({
  platform,
  context,
  refetching,
  name,
}: {
  platform: DataPlatform;
  context: TabContext;
  refetching: boolean;
  name: string;
}): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const rows = useMemo(
    () => context.overview.trend.filter((point) => point.platform === platform),
    [context.overview.trend, platform],
  );
  const months = useMemo(() => monthsOf(rows), [rows]);
  const series = useMemo(
    (): CategorySeries[] => [
      {
        id: platform,
        name,
        role: PLATFORM_ROLE[platform],
        values: months.map((month) => rows.find((row) => row.month === month)?.volume ?? null),
      },
    ],
    [platform, name, months, rows],
  );
  return (
    <ColumnsCard
      title={t('volume.title', { platform: name })}
      what={t('volume.what')}
      how={`${t('volume.how')} ${t('thinMonths')}`}
      summary={t('volume.summary', {
        platform: name,
        first: monthLabel(months[0] ?? ''),
        last: monthLabel(months.at(-1) ?? ''),
      })}
      categories={months.map(monthLabel)}
      categoryHeader={t('month')}
      series={series}
      refetching={refetching}
      fileName={`${FILE.volume}-${platform}`}
    />
  );
}
