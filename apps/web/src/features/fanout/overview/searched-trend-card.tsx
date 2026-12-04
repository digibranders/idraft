'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useMemo, type ReactElement } from 'react';

import type { TabContext } from '../tab-context';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import type { CategorySeries } from '@/lib/charts/category-chart';
import { formatChartDate, formatInteger, formatPercent } from '@/lib/format';

/** The name of the downloaded file, without its extension. */
const FILE_NAME = 'fanout-answers-that-ran-a-search';

const share = (value: number): string => formatPercent(value, { decimals: 0 });

/** The share of answers that ran a search, by week. A week with no answers is a gap, never 0%. */
export function SearchedTrendCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.trend');
  const { weeks } = context.overview;
  const categories = useMemo(() => weeks.map((week) => formatChartDate(week.week_start)), [weeks]);
  const series = useMemo(
    (): CategorySeries[] => [
      {
        id: 'searched',
        name: t('series'),
        role: { kind: 'brand' },
        values: weeks.map((week) => (week.answers > 0 ? week.answers_with_fanout / week.answers : null)),
      },
    ],
    [weeks, t],
  );
  const cellText = useCallback(
    (_id: string, index: number): string | null => {
      const week = weeks[index];
      return week === undefined || week.answers === 0
        ? null
        : t('cell', {
            share: share(week.answers_with_fanout / week.answers),
            k: formatInteger(week.answers_with_fanout),
            n: week.answers,
          });
    },
    [weeks, t],
  );
  const common = {
    kind: 'line' as const,
    variant: 'panel' as const,
    title: t('title'),
    height: 240 as const,
    info: { what: t('what'), how: t('how', { platform: context.platform }) },
    categoryHeader: t('week'),
    formatValue: share,
    cellText,
  };
  if (weeks.every((week) => week.answers === 0)) {
    return (
      <ChartFrame
        {...common}
        summary={t('emptyTitle')}
        categories={[]}
        series={[]}
        status="empty"
        empty={{ title: t('emptyTitle'), reason: t('emptyReason') }}
        keepHeaderWhenEmpty
      />
    );
  }
  return (
    <ChartFrame
      {...common}
      summary={t('summary', {
        platform: context.platform,
        first: categories[0] ?? '',
        last: categories.at(-1) ?? '',
      })}
      categories={categories}
      series={series}
      menu={{ fileName: FILE_NAME, png: true, csv: true }}
      status="ready"
    />
  );
}
