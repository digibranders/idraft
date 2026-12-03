import { z } from 'zod';

import cleanstartRead from './site-footprint-reads/cleanstart.json';
import eventusRead from './site-footprint-reads/eventussecurity.json';
import type { RawRead } from './site-footprint-model';
import type { BrandKind, SearchConsoleReport } from '@/lib/site-footprint/types';

/**
 * The Site footprint fixtures (WP-79): two real reads of the provider's LLM Mentions data, captured for the design
 * preview (eventussecurity.com on 2026-12-02, cleanstart.com on 2026-12-03). The numbers the screen shows from them
 * equal the preview's. The shape is the interim one of `lib/site-footprint/types.ts`.
 */

const RAW_PLATFORM = z.enum(['google', 'chat_gpt']);
/** The shape of a stored read, checked once when the module loads instead of cast at each use. */
const READ_SHAPE = z.object({
  site: z.string(),
  fetched: z.string(),
  cost: z.number(),
  locations: z.number(),
  coverage: z.record(z.string(), z.object({ platforms: z.array(z.string()), responses: z.number() })),
  totals: z.object({ google: z.number(), chat_gpt: z.number() }).partial().optional(),
  history: z.object({
    google: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])),
    chat_gpt: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])),
  }),
  prompts: z.array(
    z.object({
      id: z.string(),
      p: RAW_PLATFORM,
      q: z.string(),
      v: z.number(),
      f: z.string(),
      l: z.string(),
      a: z.string(),
      s: z.array(z.tuple([z.string(), z.string()])),
      fo: z.array(z.string()).optional(),
    }),
  ),
  competitors: z.array(z.tuple([z.string(), z.number(), z.number()])),
});

export const OWN_READ: RawRead = READ_SHAPE.parse(eventusRead);
export const ADDED_READ: RawRead = READ_SHAPE.parse(cleanstartRead);

/** The project's own site: the brand the page opens on, and the one Search Console and Bing report on. */
export const OWN_SITE = OWN_READ.site;
/** Reads by brand domain. A brand not in this list has no read. */
export const READS: Readonly<Record<string, RawRead>> = { [OWN_READ.site]: OWN_READ, [ADDED_READ.site]: ADDED_READ };

export interface SeedBrand {
  domain: string;
  kind: BrandKind;
}
/** The brands before anyone changes the list: the own site, the three tracked competitors, one added brand. */
export const SEED_BRANDS: readonly SeedBrand[] = [
  { domain: OWN_SITE, kind: 'own' },
  ...OWN_READ.competitors
    .filter(([domain]) => domain !== OWN_SITE)
    .map(([domain]): SeedBrand => ({ domain, kind: 'competitor' })),
  { domain: ADDED_READ.site, kind: 'added' },
];

/** At most this many brands can be added on the page (WP-78 D-7). */
export const ADDED_LIMIT = 5;
/** The worst-case cost of one read and the budget left, in US dollars (WP-78 D-4: $0.10 a call plus $0.001 a row requested). */
export const ESTIMATE_USD = 1.9;
export const BUDGET_LEFT_USD = 24.1;
/** The monthly cap of the budget row of this job type, in US dollars. */
export const BUDGET_CAP_USD = 25;

/**
 * Search Console's AI report in the shape WP-81 will return, with the figures of the design preview's sample. They are examples:
 * `sample` is true, and the page says so. The real API returns none until WP-81.
 */
export const SEARCH_CONSOLE_SAMPLE: SearchConsoleReport = {
  sample: true,
  since: '2026-05-18',
  impressions: 41_820,
  previous: 36_410,
  countries: [
    { label: 'India', share: 0.61 },
    { label: 'United States', share: 0.14 },
    { label: 'United Arab Emirates', share: 0.07 },
    { label: 'United Kingdom', share: 0.05 },
  ],
  devices: [
    { label: 'Mobile', share: 0.68 },
    { label: 'Desktop', share: 0.3 },
    { label: 'Tablet', share: 0.02 },
  ],
};
