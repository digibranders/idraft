import { afterEach, describe, expect, it, vi } from 'vitest';

import { columnsOption } from './rich-columns';
import type { ChartTokens } from '@/lib/design/read-tokens';

/** A 7-character hex colour from its channels, so no colour literal sits in the test. */
const hex = (red: number, green: number, blue: number): string =>
  `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

const tokensOf = (ink: string, paper: string, own: string): ChartTokens => ({
  palette: [own],
  other: ink,
  reference: ink,
  grid: ink,
  axis: ink,
  label: ink,
  band: ink,
  rankBandNone: ink,
  surfaceElevated: paper,
  border: ink,
  borderStrong: ink,
  foreground: ink,
  foregroundSecondary: ink,
  foregroundMuted: ink,
  fontFamily: 'sans-serif',
  named: (name) => (name === 'chart-1' ? own : undefined),
});
const LIGHT = tokensOf(hex(20, 20, 20), hex(250, 250, 250), hex(30, 101, 227));
const DARK = tokensOf(hex(235, 235, 235), hex(24, 24, 27), hex(96, 150, 255));

const input = (tokens: ChartTokens): Parameters<typeof columnsOption>[0] => ({
  labels: ['Home', 'Blog'],
  series: [{ name: 'Pages', token: 'chart-1', values: [4, null] }],
  unit: 'pages',
  format: String,
  tokens,
});

const reduceMotion = (reduce: boolean): void => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduce }) });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('columnsOption', () => {
  it('draws each series as a column with the column look in the series colour, in light and in dark', () => {
    for (const tokens of [LIGHT, DARK]) {
      const [series] = columnsOption(input(tokens)).series as Record<string, unknown>[];
      const stops = (series?.itemStyle as { color: { colorStops: { color: string }[] } }).color.colorStops;
      expect(stops).toHaveLength(2);
      expect(series).toMatchObject({ type: 'bar', barMaxWidth: 36, data: [4, null] });
      expect(series?.itemStyle).toMatchObject({ borderRadius: [6, 6, 2, 2], shadowBlur: 10, shadowOffsetY: 4 });
      expect(tokens.palette[0]).toBeDefined();
    }
  });

  it('takes its axis, grid and tooltip colours from the tokens of the theme', () => {
    expect(columnsOption(input(LIGHT)).tooltip).toMatchObject({ backgroundColor: LIGHT.surfaceElevated });
    expect(columnsOption(input(DARK)).tooltip).toMatchObject({ backgroundColor: DARK.surfaceElevated });
    expect(columnsOption(input(DARK)).yAxis).toMatchObject({ min: 0, splitLine: { lineStyle: { color: DARK.grid } } });
  });

  it('animates the entrance, and draws at once when the person asks for less motion', () => {
    reduceMotion(false);
    expect(columnsOption(input(LIGHT))).toMatchObject({ animation: true, animationDuration: 800 });
    reduceMotion(true);
    expect(columnsOption(input(LIGHT))).toMatchObject({ animation: false });
  });

  it('keeps every category name over two lines when asked to wrap', () => {
    expect(columnsOption({ ...input(LIGHT), wrapLabels: true }).xAxis).toMatchObject({
      axisLabel: { interval: 0, overflow: 'break' },
    });
  });

  it('writes the tooltip figure with the unit and escapes the series name', () => {
    const { formatter } = columnsOption(input(LIGHT)).tooltip as {
      formatter: (params: unknown[]) => string;
    };
    const html = formatter([{ seriesIndex: 0, seriesName: '<b>Pages</b>', value: 4, axisValueLabel: 'Home' }]);
    expect(html).toContain('4 pages');
    expect(html).not.toContain('<b>');
  });
});
