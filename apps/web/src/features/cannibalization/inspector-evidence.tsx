'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useMemo, type ReactElement, type ReactNode } from 'react';

import { pageRefs, rankLines, roleOfLetter, type PageRef } from './cann-evidence';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import type { CannKeywordDetail } from '@/lib/api/types';
import type { CategorySeries } from '@/lib/charts/category-chart';
import type { ChartTokens } from '@/lib/design/read-tokens';
import { formatChartDate, formatInteger } from '@/lib/format';

export interface InspectorEvidenceProps {
  detail: CannKeywordDetail;
  days: number;
  /** The pages table, which writes and so knows the page's scope and permissions. */
  pages: ReactNode;
}

/** Evidence (docs/33 section 7.2): the pages table with its target button, then the rank of each page. */
export function InspectorEvidence({ detail, days, pages }: InspectorEvidenceProps): ReactElement {
  return (
    <>
      {pages}
      <RankByPage detail={detail} days={days} />
    </>
  );
}

const lineName = (page: PageRef): string => `${page.letter}: ${page.path}`;

/** Where a line's letter goes: its last rank, so the letter names the line without color. */
const lastRankIndex = (values: readonly (number | null)[]): number => values.findLastIndex((value) => value !== null);

function RankByPage({ detail, days }: { detail: CannKeywordDetail; days: number }): ReactElement | null {
  const t = useTranslations('cannibalization.inspector.rank');
  const { dates, lines } = useMemo(() => rankLines(detail, pageRefs(detail)), [detail]);
  const categories = useMemo(() => dates.map((date) => formatChartDate(date)), [dates]);
  const series = useMemo(
    (): CategorySeries[] =>
      lines.map((line) => ({
        id: line.page.id,
        name: lineName(line.page),
        role: roleOfLetter(line.page.letter),
        values: line.values,
      })),
    [lines],
  );
  const ranks = lines.flatMap((line) => line.values).filter((value): value is number => value !== null);
  const [low, high] = [Math.min(...ranks), Math.max(...ranks)];
  const extendOption = useCallback(
    (base: Record<string, unknown>, tokens: ChartTokens): Record<string, unknown> => {
      const baseSeries = Array.isArray(base.series) ? (base.series as Record<string, unknown>[]) : [];
      return {
        ...base,
        grid: { ...(base.grid as Record<string, unknown>), right: 28 },
        yAxis: {
          ...(base.yAxis as Record<string, unknown>),
          inverse: true,
          minInterval: 1,
          min: Math.max(1, low - 2),
          max: high + 2,
        },
        series: baseSeries.map((entry) => {
          const line = lines.find((candidate) => candidate.page.id === entry.id);
          if (line === undefined) return entry;
          const last = lastRankIndex(line.values);
          const data = Array.isArray(entry.data) ? (entry.data as (number | null)[]) : [];
          return {
            ...entry,
            smooth: false,
            areaStyle: undefined,
            lineStyle: { width: line.page.isPrimary ? 3 : 2, join: 'round' },
            endLabel: { show: false },
            // The letter at the end of each line names it, so the chart does not rely on color
            data: data.map((value, index) =>
              index === last
                ? {
                    value,
                    label: {
                      show: true,
                      position: 'right',
                      formatter: line.page.letter,
                      color: tokens.foreground,
                      fontFamily: tokens.fontFamily,
                      fontSize: 12,
                      fontWeight: 600,
                    },
                  }
                : value,
            ),
          };
        }),
      };
    },
    [lines, low, high],
  );
  if (lines.length === 0 || ranks.length === 0) return null;
  const summary = t('summary', {
    keyword: detail.keyword.keyword,
    days,
    pages: lines
      .map((line) =>
        t('page', { letter: line.page.letter, path: line.page.path, median: Math.round(line.page.median ?? 0) }),
      )
      .join(' '),
  });
  return (
    <section className="rounded-lg border border-border bg-surface px-4 pt-3 pb-4">
      <ChartFrame
        title={t('title')}
        variant="inspector"
        meta={t('meta')}
        kind="line"
        categories={categories}
        categoryHeader={t('header')}
        series={series}
        formatValue={formatInteger}
        extendOption={extendOption}
        legendMarkers
        height={180}
        summary={summary}
        status="ready"
      />
    </section>
  );
}
