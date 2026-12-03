/**
 * The page's view models of the Site footprint routes. The API's own shapes are the generated schema
 * (`Schemas['Footprint...']`); `./wire.ts` turns each response into these models at the boundary, so a change of the
 * API fails typecheck there and nowhere else. The one interim part is the First-party report figures (WP-81 supplies
 * their API): the real First-party route returns the connection state of each source only.
 */

import type { Schemas } from '@/lib/api/types';

/** The platform choices the shared select lists. Only the first three have data in the source (WP-78 D-8). */
export const PLATFORM_CHOICES = ['all', 'chatgpt_web', 'google_ai_overview', 'gemini_web', 'google_ai_mode'] as const;
export type PlatformChoice = (typeof PLATFORM_CHOICES)[number];
/** The platforms a row can belong to. */
export type DataPlatform = 'chatgpt_web' | 'google_ai_overview';

/** Whose a cited page is: the brand in view, a competitor the project tracks, anyone else. */
export type SourceOwner = 'own' | 'competitor' | 'other';

/** The five states a page read can be in (WP-79 D-5). `ready` is the only one with numbers. */
export type FootprintState = 'ready' | 'disabled' | 'no_market' | 'market_unavailable' | 'no_read' | 'reading';

export type BrandKind = 'own' | 'competitor' | 'added';

export interface FootprintBrand {
  domain: string;
  kind: BrandKind;
  /** Whether a read is stored for this brand. */
  has_read: boolean;
  last_read_at: string | null;
  /** For a tracked competitor without a read: the count the own site's comparison already holds. */
  known_answers: number | null;
}

export interface FootprintBrandList {
  data: FootprintBrand[];
  /** How many brands were added on this page, against the limit. */
  added: number;
  limit: number;
}

export interface PlatformAvailability {
  platform: PlatformChoice;
  in_source: boolean;
  /** Why there is no data, when `in_source` is false. */
  reason: string | null;
}

export interface FootprintMarket {
  location: string;
  language: string;
  /** The sentence the market chip explains itself with. */
  why: string;
}

export interface StripMeasures {
  answers: number;
  /** `null` under All platforms: modeled demand of two algorithms is never added. */
  volume: number | null;
  volume_by_platform: { platform: DataPlatform; volume: number }[];
  pages: number;
  /** Share of the answers that cite the two most cited pages; `null` with no answers. */
  top_share: number | null;
  other_domains: number;
  seen_30d: number;
}

export interface MonthPoint {
  /** `YYYY-MM`. */
  month: string;
  platform: DataPlatform;
  answers: number;
  /** `null` when the provider gave none for the month. */
  volume: number | null;
}

export interface SourceMix {
  /** Source links that are yours, a tracked competitor's, anyone else's. */
  counts: { own: number; competitor: number; other: number };
  total: number;
  /** `null` with no links. */
  shares: { own: number; competitor: number; other: number } | null;
}

/** The keys of the source mix per platform, as the API names them. */
export type MixKey = 'google' | 'chat_gpt';

export interface SectionRow {
  label: string;
  answers: number;
  pages: number;
}

export interface DemandBand {
  platform: DataPlatform;
  /** Answers in each band: under 100, 100 to 999, 1,000 to 9,999, 10,000 or more. */
  counts: number[];
}

export interface LastSeenMonth {
  month: string;
  series: { platform: DataPlatform; answers: number }[];
}

export interface CoverageRow {
  engine: string;
  sample: string | null;
  search_console: string | null;
  bing: string | null;
  tracked: string | null;
}

export interface LastRead {
  at: string;
  /** The monthly read, or one someone asked for with Read now. */
  trigger: 'monthly' | 'manual';
  /** `null` when the read recorded none. */
  cost_usd: number | null;
  /** Rows stored against the provider's total, per platform. */
  rows: { platform: DataPlatform; stored: number; total: number }[];
}

export interface PageRow {
  id: string;
  url: string;
  path: string;
  title: string;
  domain: string;
  owner: SourceOwner;
  answers: number;
  /** `null` under All platforms. */
  volume: number | null;
  first_seen: string | null;
  last_seen: string | null;
  platforms: DataPlatform[];
}

export interface PromptRow {
  id: string;
  platform: DataPlatform;
  query: string;
  /** The prompt's own modeled volume: a prompt belongs to one platform, so it has one under every choice. */
  volume: number | null;
  /** Pages of the brand that this answer cites. */
  pages_cited: number;
  sources: number;
  first_seen: string | null;
  last_seen: string | null;
  /** The searches ChatGPT ran; `null` for Google AI Overview, which has none. */
  fanout: string[] | null;
}

export interface CoDomainRow {
  domain: string;
  owner: SourceOwner;
  answers: number;
  volume: number | null;
}

export interface FootprintOverview {
  brand: string;
  platform: PlatformChoice;
  state: FootprintState;
  /** The reason of a state other than `ready`, as a sentence. */
  state_reason: string | null;
  market: FootprintMarket;
  availability: PlatformAvailability[];
  strip: StripMeasures | null;
  /** Rows stored and the provider's total, for "Showing 82 of 82". */
  sample: { stored: number; total: number } | null;
  trend: MonthPoint[];
  source_mix: SourceMix | null;
  /** Under All platforms only: the mix of each platform, keyed `google` and `chat_gpt`; `null` under one platform. */
  source_mix_by_platform: Partial<Record<MixKey, SourceMix>> | null;
  sections: SectionRow[];
  demand_bands: DemandBand[];
  last_seen_months: LastSeenMonth[];
  answers_by_platform: { platform: DataPlatform; answers: number }[];
  coverage: CoverageRow[];
  last_read: LastRead | null;
  top_pages: PageRow[];
  co_domains: CoDomainRow[];
  top_prompts: PromptRow[];
  /** The count already known for a brand without a read. */
  known_answers: number | null;
}

export interface OffsetPageInfo {
  offset: number;
  limit: number;
  total: number;
}

export type PagesScope = 'own' | 'cited-with';
export type FootprintPageList = {
  data: PageRow[];
  page: OffsetPageInfo;
  scope: PagesScope;
  /** The rows of the other list for the same platform and brand, whatever the search says. */
  other_total: number | null;
};
export type FootprintPromptList = { data: PromptRow[]; page: OffsetPageInfo };

export interface FootprintPageDetail {
  page: PageRow;
  prompts: PromptRow[];
}

export interface PromptSource {
  url: string;
  title: string;
  domain: string;
  owner: SourceOwner;
}

export interface FootprintPromptDetail {
  prompt: PromptRow;
  /** The excerpt the provider stores, cut by the provider. */
  excerpt: string;
  sources: PromptSource[];
}

export interface CompetitorRow {
  domain: string;
  owner: 'own' | 'competitor';
  answers: number;
  volume: number | null;
}

export interface FootprintCompetition {
  brand: string;
  competitors: CompetitorRow[];
  co_domains: CoDomainRow[];
}

/**
 * One first-party source as the route returns it (`Schemas['FootprintFirstPartySource']`), with the figures of its report
 * when there are any. Interim (WP-81 supplies the real report API): the real route has no `report`, so the page then shows
 * the state and its detail only; the mock returns sample figures, marked `sample`, so the page is built in full.
 */
export type FirstPartySource<Report> = Schemas['FootprintFirstPartySource'] & { report?: Report | null };
export interface FootprintFirstParty {
  brand: string;
  /** `own_site_only` for any brand other than the project's own site. */
  state: 'ok' | 'own_site_only';
  search_console: FirstPartySource<SearchConsoleReport>;
  bing: FirstPartySource<BingReport>;
}
/** What the First-party route returns, with the interim reports: the generated type is assignable to it. */
export type FirstPartyWire = Omit<Schemas['FootprintFirstParty'], 'search_console' | 'bing'> & {
  search_console: FirstPartySource<SearchConsoleReport>;
  bing: FirstPartySource<BingReport>;
};

/** A share of a whole, such as a country's share of the impressions (0 to 1). */
export interface ShareRow {
  label: string;
  share: number;
}

/** Search Console, generative AI report: impressions in Google AI Overview and Google AI Mode together. */
export interface SearchConsoleReport {
  sample: boolean;
  /** The day the data starts: Google does not backfill. */
  since: string;
  impressions: number;
  /** The 28 days before. */
  previous: number;
  countries: ShareRow[];
  devices: ShareRow[];
}

/** Bing Webmaster Tools, AI Performance: citations of the site's pages in Copilot and Bing AI answers. */
export interface BingReport {
  sample: boolean;
  citations: number;
  previous: number;
  /** A sample of the queries the AI used, with how many citations each led to. */
  queries: { query: string; citations: number }[];
  /** The pages cited most. */
  pages: { url: string; citations: number }[];
}

export interface RefreshEstimate {
  brand: string;
  /** The worst-case cost of one read now. */
  estimate_usd: number;
  /** What is left of the month's budget; `null` when no budget row limits it. */
  budget_left_usd: number | null;
  /** Why a read cannot start now (a gate of the API, such as `budget`), or `null`. */
  blocked: string | null;
}

export interface RefreshBody {
  brand?: string;
  confirm_estimate_usd: number;
}

export interface AddBrandBody {
  domain: string;
}
