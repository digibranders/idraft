/**
 * Interim response types of the Site footprint routes (WP-78 section 3 and the WP-78 plan's data model).
 *
 * The generated schema (`lib/api/schema.ts`) has no footprint routes until WP-78 is merged and `pnpm gen:api` has run.
 * Until then these types stand in for `Schemas[...]`; each is named as the API's schema will be, so the swap is one
 * import per name. Nothing in the web code reads a field that is not declared here.
 */

/** The platform choices the shared select lists. Only the first three have data in the source (WP-78 D-8). */
export const PLATFORM_CHOICES = ['all', 'chatgpt_web', 'google_ai_overview', 'gemini_web', 'google_ai_mode'] as const;
export type PlatformChoice = (typeof PLATFORM_CHOICES)[number];
/** The platforms a row can belong to. */
export type DataPlatform = 'chatgpt_web' | 'google_ai_overview';

/** Whose a cited page is: the brand in view, a competitor the project tracks, anyone else. */
export type SourceOwner = 'own' | 'competitor' | 'other';

/** The five states a page read can be in (WP-79 D-5). `ready` is the only one with numbers. */
export type FootprintState = 'ready' | 'disabled' | 'market_unavailable' | 'no_read' | 'failed';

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
  volume: number;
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
  state: 'succeeded' | 'failed' | 'running';
  cost_usd: number;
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
  first_seen: string;
  last_seen: string;
  platforms: DataPlatform[];
}

export interface PromptRow {
  id: string;
  platform: DataPlatform;
  query: string;
  /** The prompt's own modeled volume: a prompt belongs to one platform, so it has one under every choice. */
  volume: number;
  /** Pages of the brand that this answer cites. */
  pages_cited: number;
  sources: number;
  first_seen: string;
  last_seen: string;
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
  platform: PlatformChoice;
  state: FootprintState;
  state_reason: string | null;
  competitors: CompetitorRow[];
  co_domains: CoDomainRow[];
}

export type ConnectionState = 'connected' | 'not_connected' | 'not_available';
export interface FootprintFirstParty {
  brand: string;
  /** `own_site_only` for any brand other than the project's own site. */
  state: 'ok' | 'own_site_only';
  search_console: FirstPartyConnection<SearchConsoleReport>;
  bing: FirstPartyConnection<BingReport>;
}

/**
 * One first-party report: its connection state against the real API, and its figures when the API returns them. Interim
 * shape (WP-81 supplies the real API): `report` is `null` until figures exist, and `sample` marks figures that are examples,
 * never real data, so the page labels them.
 */
export interface FirstPartyConnection<Report> {
  state: ConnectionState;
  checked_at: string;
  reason: string | null;
  report: Report | null;
}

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
  budget_left_usd: number;
  /** A read of this brand is queued or running. */
  active: boolean;
}

export interface RefreshBody {
  brand: string;
  confirm_estimate_usd: number;
}

export interface AddBrandBody {
  domain: string;
}

/**
 * The project setting of the paid read (WP-79 D-7). The cap and the spend are the budget row's, read here so the switch can say
 * what it allows. Interim route `GET` and `PATCH site-footprint/settings`: the API's plan puts the switch in `ProjectSettings`
 * (`site_footprint.enabled`), and the web moves to that when WP-78 is merged.
 */
export interface SiteFootprintSettings {
  enabled: boolean;
  /** The monthly cap of the budget row; `null` when none is set. */
  monthly_cap_usd: number | null;
  spent_usd: number;
}
export interface SiteFootprintSettingsPatch {
  enabled: boolean;
}
