import { afterEach, describe, expect, it, vi } from 'vitest';

import { categoryChartOption, seriesColor, seriesColorVar, valueAt, type CategorySeries } from './category-chart';
import type { ChartTokens } from '@/lib/design/read-tokens';

// Stand-ins named after their tokens: the builder only passes colours through
const TOKENS: ChartTokens = {
  palette: ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6'],
  other: 'chart-other',
  reference: 'chart-reference',
  grid: 'chart-grid',
  axis: 'chart-axis',
  label: 'chart-label',
  band: 'chart-band',
  rankBandNone: 'chart-rank-band-none',
  surfaceElevated: 'surface-elevated',
  border: 'border',
  borderStrong: 'border-strong',
  foreground: 'foreground',
  foregroundSecondary: 'foreground-secondary',
  foregroundMuted: 'foreground-muted',
  fontFamily: 'GeistSans',
};

const SERIES: CategorySeries[] = [
  { id: 'own', name: 'You', role: { kind: 'brand' }, values: [10, null, 30] },
  { id: 'hubspot', name: 'hubspot.com', role: { kind: 'palette', index: 3 }, values: [5, 6, 7] },
  { id: 'previous', name: 'Previous period', role: { kind: 'reference' }, values: [8, 9, 10] },
];

const option = (kind: 'line' | 'bar', hidden: ReadonlySet<string> = new Set()): Record<string, unknown> =>
  categoryChartOption({
    kind,
    categories: ['Jul', 'Aug', 'Sep'],
    series: SERIES,
    hidden,
    patterns: false,
    tokens: TOKENS,
    formatValue: (value) => String(value),
  });

describe('categoryChartOption', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('animates the entrance unless the person asked for less motion, inside the fixed grid padding', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    expect(option('line')).toMatchObject({ animation: true, grid: { right: 56, top: 8 } });
    expect(option('bar')).toMatchObject({ animation: true, grid: { right: 16, top: 8 } });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    expect(option('line')).toMatchObject({ animation: false });
  });

  it('draws the data lines smooth with a fade and no glow, with their latest value, and the reference line plain and dashed', () => {
    const { series } = option('line') as { series: Record<string, unknown>[] };
    expect(series[0]).toMatchObject({
      smooth: 0.3,
      lineStyle: { width: 3 },
      areaStyle: {},
      endLabel: { show: true },
    });
    expect(series[0]?.lineStyle).not.toHaveProperty('shadowBlur');
    const label = (series[0]?.endLabel as { formatter: (param: { value: unknown }) => string }).formatter;
    expect(label({ value: 30 })).toBe('30');
    expect(label({ value: null })).toBe('');
    expect(series[2]).toMatchObject({ lineStyle: { width: 2, type: [4, 4] }, endLabel: { show: false } });
    expect(series[2]).not.toHaveProperty('areaStyle');
  });

  it('makes room for the axis labels whatever their width, so a label of five digits is not cut at the edge', () => {
    // The padding is the outer edge of the labels: the chart shrinks its plot until they fit inside it
    expect(option('line').grid).toMatchObject({ outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' });
    expect(option('bar').grid).toMatchObject({ outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' });
  });

  it('colours series by role, dashes the reference, keeps gaps, and leaves hidden series out', () => {
    const series = option('line', new Set(['hubspot'])).series as Record<string, unknown>[];
    expect(series.map((entry) => entry.id)).toEqual(['own', 'previous']);
    expect(series[0]).toMatchObject({ color: 'chart-1', data: [10, null, 30], connectNulls: false, symbol: 'circle' });
    expect(series[1]).toMatchObject({ color: 'chart-reference', lineStyle: { type: [4, 4] } });
  });

  it('caps bars at 24 px', () => {
    const [first] = option('bar').series as Record<string, unknown>[];
    expect(first).toMatchObject({ type: 'bar', barMaxWidth: 24 });
  });

  it('stacks bars into one column per category, rounding only the top of each', () => {
    const stacked = categoryChartOption({
      kind: 'bar',
      stacked: true,
      categories: ['Oct 1', 'Oct 2'],
      series: [
        { id: 'a', name: 'A', role: { kind: 'palette', index: 2 }, values: [1, 2] },
        { id: 'b', name: 'B', role: { kind: 'palette', index: 3 }, values: [3, 4] },
      ],
      hidden: new Set(),
      patterns: false,
      tokens: TOKENS,
      formatValue: String,
    });
    expect(stacked.series).toMatchObject([
      { stack: 'total', itemStyle: { borderRadius: [0, 0, 0, 0] } },
      { stack: 'total', itemStyle: { borderRadius: [2, 2, 0, 0] } },
    ]);
  });

  it('rounds the top of the last series that is shown when a stacked series is hidden', () => {
    const stacked = categoryChartOption({
      kind: 'bar',
      stacked: true,
      categories: ['Oct 1'],
      series: [
        { id: 'a', name: 'A', role: { kind: 'palette', index: 2 }, values: [1] },
        { id: 'b', name: 'B', role: { kind: 'palette', index: 3 }, values: [3] },
      ],
      hidden: new Set(['b']),
      patterns: false,
      tokens: TOKENS,
      formatValue: String,
    });
    expect(stacked.series).toMatchObject([{ id: 'a', stack: 'total', itemStyle: { borderRadius: [2, 2, 0, 0] } }]);
  });

  it('leaves bars side by side and each rounded when not stacked', () => {
    expect(option('bar').series).toMatchObject([
      { itemStyle: { borderRadius: [2, 2, 0, 0] } },
      { itemStyle: { borderRadius: [2, 2, 0, 0] } },
      { itemStyle: { borderRadius: [2, 2, 0, 0] } },
    ]);
    expect(option('bar').series).not.toContainEqual(expect.objectContaining({ stack: expect.anything() }));
  });
});

describe('a provisional series', () => {
  it('is drawn dotted in the brand colour, with no tint and no end label', () => {
    const built = categoryChartOption({
      kind: 'line',
      categories: ['Jul', 'Aug', 'Sep'],
      series: [
        { id: 'own', name: 'You', role: { kind: 'brand' }, values: [10, 20, null] },
        { id: 'fresh', name: 'Fresh, may still change', role: { kind: 'provisional' }, values: [null, 20, 30] },
      ],
      hidden: new Set(),
      patterns: false,
      tokens: TOKENS,
      formatValue: (value) => String(value),
    });
    const [, fresh] = built['series'] as Record<string, unknown>[];
    expect(fresh).toMatchObject({ id: 'fresh', lineStyle: { width: 2, type: [1, 3] }, endLabel: { show: false } });
    expect(fresh).not.toHaveProperty('areaStyle');
    expect(seriesColor({ kind: 'provisional' }, TOKENS)).toBe('chart-1');
    expect(seriesColorVar({ kind: 'provisional' })).toBe('var(--chart-1)');
  });
});

describe('series colours', () => {
  it('give the brand chart-1 and a competitor its stored index', () => {
    expect(seriesColor({ kind: 'palette', index: 3 }, TOKENS)).toBe('chart-3');
    expect(seriesColorVar({ kind: 'brand' })).toBe('var(--chart-1)');
    expect(seriesColorVar({ kind: 'other' })).toBe('var(--chart-other)');
  });
});

describe('the tooltip of a category with no value', () => {
  type Params = { axisValueLabel: string; seriesName: string; value: unknown; color: string }[];
  const formatter = (kind: 'line' | 'bar'): ((params: Params) => string) =>
    (option(kind)['tooltip'] as { formatter: (params: Params) => string }).formatter;

  it('has no tooltip at all when no series has a value there, so a date never shows alone', () => {
    const params: Params = [
      { axisValueLabel: 'Aug', seriesName: 'You', value: null, color: 'c' },
      { axisValueLabel: 'Aug', seriesName: 'hubspot.com', value: undefined, color: 'c' },
    ];
    expect(formatter('line')(params)).toBe('');
    expect(formatter('bar')(params)).toBe('');
  });

  it('lists only the series that have a value in the category', () => {
    const text = formatter('line')([
      { axisValueLabel: 'Sep', seriesName: 'You', value: 30, color: 'c' },
      { axisValueLabel: 'Sep', seriesName: 'hubspot.com', value: null, color: 'c' },
    ]);
    expect(text).toContain('Sep');
    expect(text).toContain('You');
    expect(text).not.toContain('hubspot.com');
  });
});

describe('a series that joins another', () => {
  const joined: CategorySeries[] = [
    { id: 'own', name: 'Final', role: { kind: 'brand' }, values: [10, 20, null] },
    { id: 'fresh', name: 'Fresh, may still change', role: { kind: 'provisional' }, values: [null, 20, 30], joinsAt: 1 },
  ];
  const built = (): Record<string, unknown> =>
    categoryChartOption({
      kind: 'line',
      categories: ['Jul', 'Aug', 'Sep'],
      series: joined,
      hidden: new Set(),
      patterns: false,
      tokens: TOKENS,
      formatValue: (value) => String(value),
    });
  type Params = {
    axisValueLabel: string;
    seriesId: string;
    dataIndex: number;
    seriesName: string;
    value: unknown;
    color: string;
  }[];

  it('has no value at its joining day', () => {
    expect(valueAt(joined[1] as CategorySeries, 1)).toBeNull();
    expect(valueAt(joined[1] as CategorySeries, 2)).toBe(30);
    expect(valueAt(joined[0] as CategorySeries, 1)).toBe(20);
  });

  it('draws no marker at its joining day and keeps the others', () => {
    const [, fresh] = built()['series'] as { symbol: (value: unknown, params: { dataIndex: number }) => string }[];
    expect(fresh?.symbol(20, { dataIndex: 1 })).toBe('none');
    expect(fresh?.symbol(30, { dataIndex: 2 })).toBe('circle');
  });

  it('is left out of the tooltip at its joining day, so a final value is not called fresh', () => {
    const formatter = (built()['tooltip'] as { formatter: (params: Params) => string }).formatter;
    const aug = formatter([
      { axisValueLabel: 'Aug', seriesId: 'own', dataIndex: 1, seriesName: 'Final', value: 20, color: 'c' },
      {
        axisValueLabel: 'Aug',
        seriesId: 'fresh',
        dataIndex: 1,
        seriesName: 'Fresh, may still change',
        value: 20,
        color: 'c',
      },
    ]);
    expect(aug).toContain('Final');
    expect(aug).not.toContain('Fresh');
    const sep = formatter([
      {
        axisValueLabel: 'Sep',
        seriesId: 'fresh',
        dataIndex: 2,
        seriesName: 'Fresh, may still change',
        value: 30,
        color: 'c',
      },
    ]);
    expect(sep).toContain('Fresh, may still change');
  });
});
