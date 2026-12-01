import type { MetricKey, SeriesPoint } from './types';

export interface ChartSeries {
  /** Every day of the chart: the period, then the fresh days after it. */
  categories: string[];
  /** The final days; a fresh day is a gap. */
  current: (number | null)[];
  /** The fresh days, joined to the last final day so the line is not broken; null without a fresh day. */
  fresh: (number | null)[] | null;
  /** The index of the final day the fresh line starts from, which is drawn on both lines but is not a fresh day; null when there is none. */
  freshJoinsAt: number | null;
  /** The compared period by day number, lined up with the final days; `null` when it is not compared. */
  previous: (number | null)[] | null;
}

/** A day's value of a metric; `null` is a gap in the line, never 0 (no impressions means no CTR and no position). */
function valueOf(point: SeriesPoint, metric: MetricKey): number | null {
  switch (metric) {
    case 'clicks':
    case 'impressions':
      return point[metric];
    case 'ctr':
      return point.impressions > 0 ? point.clicks / point.impressions : null;
    case 'position':
      return point.position;
  }
}

/** The lines of one metric: the compared period lines up with the final days and is padded or cut to their length. */
export function chartOf(
  series: readonly SeriesPoint[],
  previous: readonly SeriesPoint[] | null,
  metric: MetricKey,
): ChartSeries {
  // The API sends the fresh days last, after every final day of the period
  const finalCount = series.filter((point) => !point.provisional).length;
  const values = series.map((point) => valueOf(point, metric));
  return {
    categories: series.map((point) => point.date),
    current: values.map((value, index) => (index < finalCount ? value : null)),
    fresh: finalCount === series.length ? null : values.map((value, index) => (index >= finalCount - 1 ? value : null)),
    freshJoinsAt: finalCount === series.length || finalCount === 0 ? null : finalCount - 1,
    previous:
      // The API sends an empty list, not null, when the period is not compared or has nothing to compare with
      previous === null || previous.length === 0
        ? null
        : series.map((_, index) => {
            const point = index < finalCount ? previous[index] : undefined;
            return point === undefined ? null : valueOf(point, metric);
          }),
  };
}
