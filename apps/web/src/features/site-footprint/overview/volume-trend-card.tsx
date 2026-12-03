'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, type ReactElement } from 'react';

import { FILE, frameStatus, monthLabel, monthsOf, PLATFORM_ROLE } from './card-kit';
import type { TabContext } from '../tab-context';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Skeleton } from '@/components/ui/skeleton';
import { categoryChartOption, type CategorySeries } from '@/lib/charts/category-chart';
import { chartCsv } from '@/lib/charts/chart-csv';
import type { ChartTokens } from '@/lib/design/read-tokens';
import { formatInteger } from '@/lib/format';
import { messageKey } from '@/lib/site-footprint/message-key';

// ECharts loads on the client only, after the page, like the frame's own canvas (the same chunk)
const EChart = dynamic(() => import('@/components/app/chart/echart').then((module) => module.EChart), {
  ssr: false,
  loading: () => <Skeleton shape="block" className="h-full w-full" />,
});

const CHART_HEIGHT = 180;
const NO_HIDDEN: ReadonlySet<string> = new Set();

/**
 * Modeled AI search volume by month in one card, one chart per platform side by side, each on its own scale (WP-79 D-10):
 * the two platforms model volume differently, so a shared axis would let one flatten the other, and a sum would mean
 * nothing. The Table version holds both platforms' months and the CSV the same.
 */
export function VolumeTrendCards({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint');
  const overview = useTranslations('siteFootprint.overview');
  const { trend } = context.overview;
  const months = useMemo(() => monthsOf(trend), [trend]);
  const categories = useMemo(() => months.map(monthLabel), [months]);
  const series = useMemo(
    (): CategorySeries[] =>
      [...new Set(trend.map((point) => point.platform))].map((platform) => ({
        id: platform,
        name: t(`platforms.${messageKey(platform)}`),
        role: PLATFORM_ROLE[platform],
        values: months.map(
          (month) => trend.find((point) => point.month === month && point.platform === platform)?.volume ?? null,
        ),
      })),
    [trend, months, t],
  );
  const names = series.map((entry) => entry.name);
  const single = series.length === 1 ? series[0] : undefined;
  const title =
    single === undefined ? overview('volumeAll.title') : overview('volume.title', { platform: single.name });
  const summary =
    single === undefined
      ? overview('volumeAll.summary', {
          platforms: names.join(', '),
          first: monthLabel(months[0] ?? ''),
          last: monthLabel(months.at(-1) ?? ''),
        })
      : overview('volume.summary', {
          platform: single.name,
          first: monthLabel(months[0] ?? ''),
          last: monthLabel(months.at(-1) ?? ''),
        });
  const info = { what: overview('volume.what'), how: `${overview('volume.how')} ${overview('thinMonths')}` };
  const failed = useTranslations('chart')('failed');
  const columns = useMemo(
    (): readonly PlainColumn<number>[] => [
      { id: 'month', header: overview('month'), cell: (index) => categories[index] },
      ...series.map((entry): PlainColumn<number> => ({
        id: entry.id,
        header: entry.name,
        cell: (index) => {
          const value = entry.values[index];
          return value === null || value === undefined ? t('measures.na') : formatInteger(value);
        },
      })),
    ],
    [categories, series, overview, t],
  );

  if (categories.length === 0) {
    return (
      <ChartFrame
        kind="bar"
        variant="panel"
        title={title}
        height={CHART_HEIGHT}
        info={info}
        summary={summary}
        categories={[]}
        categoryHeader={overview('month')}
        series={[]}
        formatValue={formatInteger}
        status="empty"
        empty={{ title: overview('noMonthsTitle'), reason: overview('noMonthsReason') }}
      />
    );
  }
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={title}
      height={CHART_HEIGHT}
      loadingHeight={CHART_HEIGHT}
      info={info}
      summary={summary}
      body={
        <div className={series.length > 1 ? 'grid grid-cols-1 gap-4 md:grid-cols-2' : 'flex flex-col'}>
          {series.map((entry) => (
            <PlatformChart key={entry.id} entry={entry} categories={categories} heading={series.length > 1} />
          ))}
        </div>
      }
      table={
        <PlainTable
          caption={title}
          columns={columns}
          rows={categories.map((_, index) => index)}
          rowKey={(index) => String(index)}
          status="ready"
          errorState={null}
          emptyText={overview('noMonthsTitle')}
        />
      }
      menu={{
        fileName: FILE.volume,
        csv: chartCsv({
          categoryHeader: overview('month'),
          categories,
          series,
          cellText: undefined,
          failedText: failed,
        }),
      }}
      {...frameStatus(refetching)}
    />
  );
}

/** One platform's volume columns on their own scale, headed with the platform when several are drawn. */
function PlatformChart({
  entry,
  categories,
  heading,
}: {
  entry: CategorySeries;
  categories: readonly string[];
  heading: boolean;
}): ReactElement {
  const option = useCallback(
    (tokens: ChartTokens): Record<string, unknown> =>
      categoryChartOption({
        kind: 'bar',
        categories,
        series: [entry],
        hidden: NO_HIDDEN,
        patterns: false,
        tokens,
        formatValue: formatInteger,
      }),
    [categories, entry],
  );
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {heading ? (
        <span className="type-body-strong text-foreground">
          <EngineLogo engine={entry.id} name={entry.name} />
        </span>
      ) : null}
      <div role="img" aria-label={entry.name} style={{ height: CHART_HEIGHT }}>
        <EChart option={option} height={CHART_HEIGHT} />
      </div>
    </div>
  );
}
