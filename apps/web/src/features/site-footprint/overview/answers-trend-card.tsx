'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { FILE, monthLabel, monthsOf, PLATFORM_ROLE } from './card-kit';
import { ColumnsCard } from './columns-card';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import type { CategorySeries } from '@/lib/charts/category-chart';
import { messageKey } from '@/lib/site-footprint/message-key';

/** Answers citing the brand by month, one series per platform of the scope: the sample is noisy, which the card says. */
export function AnswersTrendCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint');
  const { overview } = context;
  const months = useMemo(() => monthsOf(overview.trend), [overview.trend]);
  const series = useMemo(
    (): CategorySeries[] =>
      [...new Set(overview.trend.map((point) => point.platform))].map((platform) => ({
        id: platform,
        name: t(`platforms.${messageKey(platform)}`),
        role: PLATFORM_ROLE[platform],
        values: months.map(
          (month) =>
            overview.trend.find((point) => point.month === month && point.platform === platform)?.answers ?? null,
        ),
      })),
    [overview.trend, months, t],
  );
  const site = siteOf(context.brand, context.ownSite, t);
  return (
    <ColumnsCard
      title={t('overview.trend.title', { subject: context.subject })}
      what={t('overview.trend.what', { site })}
      how={t('overview.thinMonths')}
      summary={t('overview.trend.summary', {
        site,
        first: monthLabel(months[0] ?? ''),
        last: monthLabel(months.at(-1) ?? ''),
      })}
      categories={months.map(monthLabel)}
      categoryHeader={t('overview.month')}
      series={series}
      refetching={refetching}
      fileName={FILE.trend}
    />
  );
}
