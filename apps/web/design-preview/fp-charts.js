/* global window, echarts */
/**
 * Column charts of the Site footprint page, in the rich style of the AI visibility Overview (aiov-rich.js): rounded
 * columns that fade toward the axis, a soft shadow, entrance motion that stops for people who ask for less. Colors come
 * from the chart tokens, so light and dark both work. The page gives every chart its numbers as a table beside it.
 */
import { formatInteger } from './vendor/format/number.js';

const charts = window.PreviewCharts;

const fade = (token, from, to) =>
  new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: charts.token(token, from) },
    { offset: 1, color: charts.token(token, to) },
  ]);

/**
 * Columns over `labels`. `series`: `{ name, token, values }`; several series stand side by side, or stack with `stacked`.
 * `unit` names what a column counts in the tooltip; `format` writes the axis and the tooltip figure; `wrapLabels` keeps every
 * category name and breaks a long one over two lines, for few columns.
 */
export function columnsOption({ labels, series, stacked = false, unit = 'answers', format = formatInteger, wrapLabels = false }) {
  const axes = charts.axisTheme();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    animation: !reduced,
    animationDuration: 800,
    animationDurationUpdate: 400,
    animationEasing: 'cubicOut',
    grid: { left: 48, right: 12, top: 12, bottom: wrapLabels ? 40 : 28, outerBoundsMode: 'none' },
    xAxis: { type: 'category', data: labels, ...axes.x, axisLabel: { ...axes.x.axisLabel, ...(wrapLabels ? { interval: 0, hideOverlap: false, width: 64, overflow: 'break', lineHeight: 14 } : { hideOverlap: true }) } },
    yAxis: { type: 'value', min: 0, minInterval: 1, ...axes.y, axisLabel: { ...axes.y.axisLabel, formatter: (value) => format(value) } },
    tooltip: charts.tooltipTheme((list) =>
      list.map((param) => ({ color: charts.token(series[param.seriesIndex].token), name: param.seriesName, value: `${format(param.value ?? 0)} ${unit}` })),
    ),
    series: series.map((entry) => ({
      name: entry.name,
      type: 'bar',
      stack: stacked ? 'total' : undefined,
      barMaxWidth: 36,
      barGap: '12%',
      data: entry.values,
      itemStyle: {
        color: fade(entry.token, 1, 0.7),
        borderRadius: stacked ? 4 : [6, 6, 2, 2],
        borderColor: stacked ? charts.token('surface') : undefined,
        borderWidth: stacked ? 1.5 : 0,
        shadowColor: charts.token(entry.token, 0.35),
        shadowBlur: 10,
        shadowOffsetY: 4,
      },
      emphasis: { focus: 'series' },
    })),
  };
}
