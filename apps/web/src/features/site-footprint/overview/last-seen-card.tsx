'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { FILE, monthLabel, PLATFORM_ROLE } from './card-kit';
import { ColumnsCard } from './columns-card';
import type { TabContext } from '../tab-context';
import type { CategorySeries } from '@/lib/charts/category-chart';
import { messageKey } from '@/lib/site-footprint/message-key';

/** Answers by the month the sample last recorded them: how fresh the footprint is. */
export function LastSeenCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint');
  const months = context.overview.last_seen_months;
  const series = useMemo((): CategorySeries[] => {
    const platforms = [...new Set(months.flatMap((month) => month.series.map((entry) => entry.platform)))];
    return platforms.map((platform) => ({
      id: platform,
      name: t(`platforms.${messageKey(platform)}`),
      role: PLATFORM_ROLE[platform],
      values: months.map((month) => month.series.find((entry) => entry.platform === platform)?.answers ?? 0),
    }));
  }, [months, t]);
  return (
    <ColumnsCard
      title={t('overview.lastSeen.title')}
      what={t('overview.lastSeen.what')}
      how={t('overview.lastSeen.how')}
      summary={t('overview.lastSeen.summary', {
        first: monthLabel(months[0]?.month ?? ''),
        last: monthLabel(months.at(-1)?.month ?? ''),
      })}
      categories={months.map((month) => monthLabel(month.month))}
      categoryHeader={t('overview.month')}
      series={series}
      refetching={refetching}
      fileName={FILE.lastSeen}
    />
  );
}
