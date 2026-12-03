import { escapeHtml } from './category-chart';
import { chartMotion, columnLook } from './rich-style';
import type { ChartTokens } from '@/lib/design/read-tokens';

/**
 * Column charts in the column look of docs/design-system/15-data-visualization.md section 1a: solid at the top, fading to 70
 * percent at the base, a 6 px top radius and a soft shadow (10 px blur, 4 px down) in the column's own colour. Stacked
 * columns stay flat (`columnLook` in `rich-style.ts`); the exact numbers belong in a table beside the chart, because a colour never carries a number alone.
 */

export interface ColumnSeries {
  name: string;
  /** The colour token without the dashes: "chart-1", "seq-6". */
  token: string;
  values: readonly (number | null)[];
}

export interface ColumnsInput {
  labels: readonly string[];
  series: readonly ColumnSeries[];
  /** What one column counts, written after the figure in the tooltip ("pages"). */
  unit: string;
  /** Writes the axis labels and the tooltip figure. */
  format: (value: number) => string;
  tokens: ChartTokens;
  /** Keeps every category name and breaks a long one over two lines: for few columns. */
  wrapLabels?: boolean | undefined;
}

export function columnsOption({
  labels,
  series,
  unit,
  format,
  tokens,
  wrapLabels = false,
}: ColumnsInput): Record<string, unknown> {
  const colorOf = (token: string): string => tokens.named?.(token) ?? tokens.other;
  const label = { color: tokens.label, fontSize: 12, fontFamily: tokens.fontFamily };
  return {
    ...chartMotion(),
    textStyle: label,
    grid: { left: 48, right: 12, top: 12, bottom: wrapLabels ? 40 : 28, outerBoundsMode: 'none' },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { show: true, lineStyle: { color: tokens.axis, width: 1 } },
      axisTick: { show: false },
      axisLabel: wrapLabels
        ? { ...label, interval: 0, hideOverlap: false, width: 64, overflow: 'break', lineHeight: 14 }
        : { ...label, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      min: 0,
      minInterval: 1,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...label, formatter: (value: number) => format(value) },
      splitLine: { show: true, lineStyle: { color: tokens.grid, type: 'dashed', width: 1 } },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', lineStyle: { color: tokens.borderStrong, width: 1 } },
      confine: true,
      borderRadius: 8,
      extraCssText: 'box-shadow: var(--shadow-popover);',
      backgroundColor: tokens.surfaceElevated,
      borderColor: tokens.border,
      borderWidth: 1,
      padding: [6, 8],
      textStyle: { color: tokens.foreground, fontSize: 13, fontFamily: tokens.fontFamily },
      formatter: (
        params: readonly { seriesIndex?: number; seriesName?: string; value?: unknown; axisValueLabel?: string }[],
      ) => {
        const rows = params.map((param) => {
          const entry = series[param.seriesIndex ?? -1];
          const value = typeof param.value === 'number' ? `${format(param.value)} ${unit}` : '';
          return `<div style="display:flex;gap:8px;align-items:center"><span style="width:8px;height:8px;border-radius:50%;background:${escapeHtml(colorOf(entry?.token ?? ''))}"></span><span style="color:${escapeHtml(tokens.foregroundSecondary)}">${escapeHtml(param.seriesName ?? '')}</span><span style="margin-left:auto;font-variant-numeric:tabular-nums">${escapeHtml(value)}</span></div>`;
        });
        return `<div style="font-size:14px;line-height:20px;font-weight:600;margin-bottom:4px">${escapeHtml(params[0]?.axisValueLabel ?? '')}</div>${rows.join('')}`;
      },
    },
    series: series.map((entry) => ({
      name: entry.name,
      type: 'bar',
      barMaxWidth: 36,
      barGap: '12%',
      data: entry.values,
      itemStyle: columnLook(colorOf(entry.token)),
      emphasis: { focus: 'series' },
    })),
  };
}
