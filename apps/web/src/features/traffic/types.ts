import type { Schemas } from '@/lib/api/types';

export type TrafficResponse = Schemas['TrafficResponse'];
export type TrafficValue = Schemas['TrafficValue'];
export type TrafficCounts = Schemas['TrafficCounts'];
export type TrafficGroup = Schemas['TrafficGroup'];
export type TrafficDay = Schemas['TrafficDay'];
export type TrafficMeta = Schemas['TrafficMeta'];

export const GROUPS = ['channel', 'source', 'landing_page'] as const;
export type TrafficGroupBy = (typeof GROUPS)[number];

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
