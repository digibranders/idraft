import type { Schemas } from '@/lib/api/types';

export type TrafficResponse = Schemas['TrafficResponse'];
export type TrafficValue = Schemas['TrafficValue'];
export type TrafficCounts = Schemas['TrafficCounts'];
export type TrafficGroup = Schemas['TrafficGroup'];
export type TrafficDay = Schemas['TrafficDay'];
export type TrafficMeta = Schemas['TrafficMeta'];

export const GROUPS = ['channel', 'source', 'landing_page'] as const;
export type TrafficGroupBy = (typeof GROUPS)[number];

/** The periods the page offers, in days ending today: the first pull stores 90 and the route allows 92. */
export const PERIOD_DAYS = [7, 28, 90] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];
export const DEFAULT_DAYS: PeriodDays = 28;
export const DEFAULT_GROUP: TrafficGroupBy = 'channel';

/**
 * The most groups one table asks for: `PlainTable` is for a dozen rows at most (decision P15), and eight keep the
 * table's header and its first rows on a 1280 by 720 screen without scrolling.
 */
export const ROW_LIMIT = 8;

export interface TrafficProject {
  id: string;
  slug: string;
  name: string;
  timeZone: string;
  host: string | null;
}
