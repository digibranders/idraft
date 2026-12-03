import type { SeriesRole } from '@/lib/charts/category-chart';
import { formatMonth } from '@/lib/format';
import type { DataPlatform, MixKey } from '@/lib/site-footprint/types';

/**
 * What the Overview cards share (WP-79 D-10). Each card is its own file so the style port of WP-80 touches one place; the
 * helpers here carry no style: they map a platform to its series colour and a month to its label.
 */

/** One colour per platform on every card, as the AI visibility pages give their platforms. */
export const PLATFORM_ROLE: Readonly<Record<DataPlatform, SeriesRole>> = {
  chatgpt_web: { kind: 'palette', index: 2 },
  google_ai_overview: { kind: 'palette', index: 4 },
};
/** The order the platforms are drawn in: Google AI Overview, then ChatGPT. */
export const PLATFORM_ORDER: readonly DataPlatform[] = ['google_ai_overview', 'chatgpt_web'];
/** The key of each platform in the API's source mix per platform. */
export const MIX_KEY: Readonly<Record<DataPlatform, MixKey>> = {
  google_ai_overview: 'google',
  chatgpt_web: 'chat_gpt',
};
/** The same colours as ring tokens (the token name without the dashes). */
export const PLATFORM_TOKEN: Readonly<Record<DataPlatform, string>> = {
  chatgpt_web: 'chart-2',
  google_ai_overview: 'chart-4',
};

/** The names of the downloaded files, without their extension. */
export const FILE = {
  trend: 'site-footprint-answers-by-month',
  bands: 'site-footprint-volume-bands',
  lastSeen: 'site-footprint-last-seen',
  volume: 'site-footprint-volume',
} as const;

/** The id of the one ring of a ring card. */
export const RING_ID = 'ring';

/** "Aug 2025" for `2025-08`. */
export function monthLabel(month: string): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  return formatMonth(year, number);
}

/** The months of every series, in order, once: the categories of a chart that draws several platforms. */
export const monthsOf = (rows: readonly { month: string }[]): string[] =>
  [...new Set(rows.map((row) => row.month))].sort();

/** The frame state of a card: its chart while the overview refetches, ready otherwise. */
export const frameStatus = (refetching: boolean): { status: 'ready' | 'refetching' } => ({
  status: refetching ? 'refetching' : 'ready',
});
