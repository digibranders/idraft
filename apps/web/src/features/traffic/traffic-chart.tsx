'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { channelChart } from './traffic-chart-model';
import type { TrafficDay } from './types';
import { ChartFrame, type ChartNotice } from '@/components/app/chart/chart-frame';
import { formatChartDate, formatDateRange, formatInteger } from '@/lib/format';

export interface TrafficChartProps {
  points: readonly TrafficDay[];
  from: string;
  to: string;
  /** The property's current day when the points hold it as not finished; null otherwise. */
  partialDate: string | null;
  status: 'loading' | 'ready' | 'refetching';
}

const formatVisits = (value: number): string => formatInteger(value);

/**
 * The daily chart of the page: visits per day as stacked columns, one segment for each of the five channels with the
 * most visits and one for the others. The last column may be the property's current day, which Google Analytics may
 * still change: its date ends with "(so far)" (in the chart, its table view and the CSV), and the notice on the meta
 * line says "Today so far, may still change". Columns, not lines, because the
 * `provisional` role is a dotted brand-colour line and cannot carry five channel colours. A day with no row is a gap.
 */
export function TrafficChart({ points, from, to, partialDate, status }: TrafficChartProps): ReactElement {
  const t = useTranslations('traffic.chart');
  const chart = useMemo(
    () => channelChart(points, { from, to }, partialDate, t('other')),
    [points, from, to, partialDate, t],
  );
  const categories = useMemo(
    () =>
      chart.days.map((day, position) =>
        position === chart.partialIndex ? t('soFar', { date: formatChartDate(day) }) : formatChartDate(day),
      ),
    [chart, t],
  );
  const empty = chart.series.length === 0;
  const notice: ChartNotice | undefined =
    chart.partialIndex === null || partialDate === null ? undefined : { kind: 'partial', text: t('partialNotice') };
  const common = {
    kind: 'bar' as const,
    stacked: true,
    variant: 'panel' as const,
    title: t('title'),
    meta: formatDateRange(from, to),
    notice,
    height: 140 as const,
    menu: { fileName: t('fileName'), png: true, csv: true },
    summary: t('summary', { days: chart.days.length, channels: chart.channels }),
    categories,
    categoryHeader: t('day'),
    series: chart.series,
    formatValue: formatVisits,
  };
  if (status === 'loading') return <ChartFrame {...common} status="loading" />;
  if (empty) {
    return <ChartFrame {...common} status="empty" empty={{ title: t('emptyTitle'), reason: t('emptyReason') }} />;
  }
  return <ChartFrame {...common} status={status} />;
}
