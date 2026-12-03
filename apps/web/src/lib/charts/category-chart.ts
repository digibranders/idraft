import { chartMotion, columnLook, flatPointer, withAlpha } from './rich-style';
import type { ChartTokens } from '@/lib/design/read-tokens';

/**
 * The ECharts option of a line or bar chart over categories (months, days), styled by the rules of
 * 15-data-visualization.md sections 3, 4 and 1a: entrance motion (off for reduced motion), a fixed outer padding that holds
 * the axis labels, horizontal dashed gridlines, an x axis line only, smooth 3 px lines with a fade and no glow, the
 * latest value written at the end of each line, markers on series of 60 points or fewer, bars at most 24 px wide. Colours come by role, never by position in the data.
 */

/** `brand` is `chart-1`; `palette` takes `chart-2` onward by its stored index; `reference` and `other` are dashed. */
export type SeriesRole =
  | { kind: 'brand' }
  | { kind: 'palette'; index: 2 | 3 | 4 | 5 | 6 }
  | { kind: 'reference' }
  | { kind: 'other' }
  /** Days that may still change: the brand colour, dotted (15-data-visualization.md, the Estimates row). */
  | { kind: 'provisional' };

export type CategoryValue = number | null | 'failed';

export interface CategorySeries {
  id: string;
  name: string;
  role: SeriesRole;
  /** One value per category; `null` is a gap, never a zero. */
  values: readonly CategoryValue[];
  /**
   * The index where this line starts from a point of another series, so the two are drawn joined. That point is
   * drawn but is not this series' day: no marker, no tooltip row, and an empty cell in the table and the CSV.
   */
  joinsAt?: number | undefined;
}

/** The value of a series that belongs to it at an index: its joining point is the other series' day, so it is a gap. */
export function valueAt(entry: CategorySeries, index: number): CategoryValue | undefined {
  return entry.joinsAt === index ? null : entry.values[index];
}

export interface CategoryChartInput {
  kind: 'line' | 'bar';
  categories: readonly string[];
  series: readonly CategorySeries[];
  /** Series the legend turned off; they keep their colour. */
  hidden: ReadonlySet<string>;
  /** Decal patterns on bars, for telling series apart without colour. */
  patterns: boolean;
  tokens: ChartTokens;
  /** Formats a value for the axis and the tooltip: "8,100". */
  formatValue: (value: number) => string;
  /** Bars of a category stack into one column (a total that means something, 15 section 4); lines ignore it. */
  stacked?: boolean | undefined;
}

/** Markers show on series this short or shorter (15 section 4). */
const MARKERS_UP_TO = 60;
/** Marker shapes after the brand's circle, so series differ without colour (20 section 12.2). */
const SYMBOLS = ['circle', 'rect', 'triangle', 'diamond', 'roundRect', 'pin'] as const;

/** The marker of a line by its role and its place in the chart's series: the brand's is always the circle. */
export function lineSymbolOf(role: SeriesRole, position: number): (typeof SYMBOLS)[number] {
  return role.kind === 'brand' || role.kind === 'provisional'
    ? 'circle'
    : (SYMBOLS[position % SYMBOLS.length] ?? 'circle');
}

/** The colour token of a role. */
export function seriesColor(role: SeriesRole, tokens: ChartTokens): string {
  if (role.kind === 'brand' || role.kind === 'provisional') return tokens.palette[0] ?? tokens.foreground;
  if (role.kind === 'palette') return tokens.palette[role.index - 1] ?? tokens.other;
  return role.kind === 'reference' ? tokens.reference : tokens.other;
}

/** The custom property of a role, for the React legend's swatches. */
export function seriesColorVar(role: SeriesRole): string {
  if (role.kind === 'brand' || role.kind === 'provisional') return 'var(--chart-1)';
  if (role.kind === 'palette') return `var(--chart-${String(role.index)})`;
  return role.kind === 'reference' ? 'var(--chart-reference)' : 'var(--chart-other)';
}

const dashOf = (role: SeriesRole): number[] | 'solid' =>
  role.kind === 'reference' ? [4, 4] : role.kind === 'other' ? [8, 4] : role.kind === 'provisional' ? [1, 3] : 'solid';

/** A plain-text tooltip line per series: no collected string reaches the tooltip as HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${String(character.codePointAt(0) ?? 0)};`);
}

export function categoryChartOption(input: CategoryChartInput): Record<string, unknown> {
  const { kind, categories, series, hidden, patterns, tokens, formatValue, stacked } = input;
  const shown = series.filter((entry) => !hidden.has(entry.id));
  const joins = new Map(series.map((entry) => [entry.id, entry.joinsAt]));
  // Axis labels in the page's font, 12 px, with tabular figures as type-label draws them
  const label = { color: tokens.label, fontSize: 12, fontFamily: tokens.fontFamily };
  return {
    ...chartMotion(),
    // Decal patterns only: the frame names and describes the chart, so ECharts writes no label of its own
    aria: { enabled: true, label: { enabled: false }, decal: { show: patterns } },
    // The padding bounds the axis labels too: the plot shrinks until the y labels ("30,000", "1.2M") and the
    // x labels fit inside it, so no width of label is cut at the card's edge
    grid: {
      left: 4,
      right: kind === 'line' ? 56 : 16,
      top: 8,
      bottom: 4,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    },
    textStyle: label,
    xAxis: {
      type: 'category',
      data: [...categories],
      boundaryGap: kind === 'bar',
      axisLine: { show: true, lineStyle: { color: tokens.axis, width: 1 } },
      axisTick: { show: false },
      axisLabel: label,
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...label, formatter: (value: number) => formatValue(value) },
      splitLine: { show: true, lineStyle: { color: tokens.grid, type: 'dashed', width: 1 } },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer:
        kind === 'bar'
          ? { type: 'shadow', lineStyle: { color: tokens.borderStrong, width: 1 } }
          : flatPointer(tokens.palette[0] ?? tokens.foreground),
      // Kept inside the chart, so a card that clips its content does not cut it off
      confine: true,
      borderRadius: 8,
      extraCssText: 'box-shadow: var(--shadow-popover);',
      backgroundColor: tokens.surfaceElevated,
      borderColor: tokens.border,
      borderWidth: 1,
      padding: [6, 8],
      textStyle: { color: tokens.foreground, fontSize: 13, fontFamily: tokens.fontFamily },
      formatter: (
        params: readonly {
          axisValueLabel?: string;
          seriesId?: string;
          dataIndex?: number;
          seriesName?: string;
          value?: unknown;
          color?: unknown;
        }[],
      ) => {
        const [first] = params;
        // A joining point belongs to the series it continues, so the joined series says nothing at it
        const own = params.filter(
          (param) =>
            typeof param.value === 'number' &&
            (param.dataIndex === undefined || joins.get(param.seriesId ?? '') !== param.dataIndex),
        );
        // A category no series has a value for says nothing: no tooltip, rather than a date alone
        if (own.length === 0) return '';
        const rows = own.map((param) => {
          const color = typeof param.color === 'string' ? param.color : tokens.other;
          const value = typeof param.value === 'number' ? formatValue(param.value) : '';
          return `<div style="display:flex;gap:8px;align-items:center"><span style="width:8px;height:8px;border-radius:50%;background:${color}"></span><span style="color:${tokens.foregroundSecondary}">${escapeHtml(param.seriesName ?? '')}</span><span style="margin-left:auto;font-variant-numeric:tabular-nums">${escapeHtml(value)}</span></div>`;
        });
        return `<div style="font-size:14px;line-height:20px;font-weight:600;margin-bottom:4px">${escapeHtml(first?.axisValueLabel ?? '')}</div>${rows.join('')}`;
      },
    },
    series: shown.map((entry) => {
      const color = seriesColor(entry.role, tokens);
      const position = series.indexOf(entry);
      const base = {
        id: entry.id,
        name: entry.name,
        data: entry.values.map((v) => (typeof v === 'number' ? v : null)),
        color,
      };
      if (kind === 'bar') {
        // In a stack only the series on top is rounded, so the column reads as one bar
        const top = stacked === true && entry === shown[shown.length - 1];
        return {
          ...base,
          type: 'bar',
          barMaxWidth: 24,
          barGap: '8%',
          ...(stacked === true ? { stack: 'total' } : {}),
          // Stacked columns stay flat; a plain column has the column look (fade and soft shadow)
          itemStyle: stacked === true ? { borderRadius: top ? [2, 2, 0, 0] : [0, 0, 0, 0] } : columnLook(color),
        };
      }
      // A provisional line is dotted the same way. A reference or aggregate line stays a quiet dashed 2 px line; the series of the data are smooth 3 px lines with a fade
      // under them and no glow, and the latest value written at their end
      const dashed =
        entry.role.kind === 'reference' || entry.role.kind === 'other' || entry.role.kind === 'provisional';
      return {
        ...base,
        type: 'line',
        smooth: 0.3,
        connectNulls: false,
        showSymbol: entry.values.length <= MARKERS_UP_TO,
        symbol:
          entry.joinsAt === undefined
            ? lineSymbolOf(entry.role, position)
            : (_value: unknown, { dataIndex }: { dataIndex: number }) =>
                dataIndex === entry.joinsAt ? 'none' : lineSymbolOf(entry.role, position),
        symbolSize: 8,
        itemStyle: { color, borderColor: tokens.surfaceElevated, borderWidth: 2 },
        lineStyle: dashed
          ? { width: 2, type: dashOf(entry.role), join: 'round' }
          : { width: 3, type: 'solid', join: 'round', cap: 'round', color },
        ...(dashed ? {} : { areaStyle: { color: withAlpha(color, shown.length > 1 ? 0.08 : 0.14) } }),
        emphasis: { focus: 'none', scale: 1.3 },
        endLabel: dashed
          ? { show: false }
          : {
              show: true,
              color,
              fontFamily: tokens.fontFamily,
              fontSize: 12,
              fontWeight: 600,
              distance: 8,
              formatter: ({ value }: { value?: unknown }) => (typeof value === 'number' ? formatValue(value) : ''),
            },
        labelLayout: { moveOverlap: 'shiftY' },
      };
    }),
  };
}
