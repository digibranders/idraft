import type { FootprintOverview, FootprintState, PlatformChoice } from '@/lib/site-footprint/types';

/** What the page body shows instead of a table: one of the four states of WP-79 D-5, or "No data for this platform" (D-9). */
export type PageState = Exclude<FootprintState, 'ready'> | 'no_data';

/**
 * The state of the page for the read in view, chosen before any table. The API says a platform has no data
 * (`availability`), never the browser. `null` is `ready`: the tabs show their tables.
 */
export function pageStateOf(overview: FootprintOverview, platform: PlatformChoice): PageState | null {
  if (overview.state !== 'ready') return overview.state;
  const choice = overview.availability.find((entry) => entry.platform === platform);
  return choice !== undefined && !choice.in_source ? 'no_data' : null;
}
