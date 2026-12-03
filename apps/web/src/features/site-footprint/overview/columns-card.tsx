'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { frameStatus } from './card-kit';
import { ChartFrame, type ChartHeight } from '@/components/app/chart/chart-frame';
import type { CategorySeries } from '@/lib/charts/category-chart';
import { formatInteger } from '@/lib/format';

export interface ColumnsCardProps {
  title: string;
  what: string;
  how: string;
  /** What the chart shows, for people who cannot see it. */
  summary: string;
  categories: readonly string[];
  /** The first column of the Table view, which is also the chart's text alternative. */
  categoryHeader: string;
  series: readonly CategorySeries[];
  height?: ChartHeight;
  refetching: boolean;
  fileName: string;
}

/**
 * A column chart of the page in the flat style of docs 15, through the frame: the chart is a canvas described by its summary,
 * and its Table view is the version for a screen reader. Four cards use it; the style port of WP-80 changes this file.
 */
export function ColumnsCard(props: ColumnsCardProps): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  if (props.categories.length === 0) {
    return (
      <ChartFrame
        kind="bar"
        variant="panel"
        title={props.title}
        height={props.height ?? 180}
        info={{ what: props.what, how: props.how }}
        summary={props.summary}
        categories={[]}
        categoryHeader={props.categoryHeader}
        series={[]}
        formatValue={formatInteger}
        status="empty"
        empty={{ title: t('noMonthsTitle'), reason: t('noMonthsReason') }}
      />
    );
  }
  return (
    <ChartFrame
      kind="bar"
      variant="panel"
      title={props.title}
      height={props.height ?? 180}
      info={{ what: props.what, how: props.how }}
      summary={props.summary}
      categories={props.categories}
      categoryHeader={props.categoryHeader}
      series={props.series}
      formatValue={formatInteger}
      menu={{ fileName: props.fileName, png: true, csv: true }}
      {...frameStatus(props.refetching)}
    />
  );
}
