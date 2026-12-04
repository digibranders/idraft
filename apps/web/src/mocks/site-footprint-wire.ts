import { BUDGET_LEFT_USD, ESTIMATE_USD, SEARCH_CONSOLE_SAMPLE } from './site-footprint-fixture';
import { DATA_PLATFORMS, platformsOf, strip as stripOf, type RawRead } from './site-footprint-model';
import type { Schemas } from '@/lib/api/types';
import type {
  CoDomainRow,
  CompetitorRow,
  DataPlatform,
  FirstPartyWire,
  FootprintOverview,
  PageRow,
  PlatformChoice,
  PromptRow,
  SourceMix,
  SourceOwner,
} from '@/lib/site-footprint/types';

/**
 * From the counting model (view shaped rows) to the API's responses, each typed by the generated schema: a field the API
 * adds, renames or drops fails typecheck here, so the mocks cannot drift from the contract.
 */

type WirePlatform = Schemas['FootprintMonthPoint']['platform'];
const WIRE: Readonly<Record<DataPlatform, WirePlatform>> = { google_ai_overview: 'google', chatgpt_web: 'chat_gpt' };
export const wireOwner = (owner: SourceOwner): 'own' | 'competitor' | 'third' => (owner === 'other' ? 'third' : owner);

export const wirePage = (row: PageRow): Schemas['FootprintPageRowOut'] => ({
  id: row.id,
  url: row.url,
  path: row.path,
  title: row.title,
  domain: row.domain,
  owner: wireOwner(row.owner),
  answers: row.answers,
  volume: row.volume,
  first_seen: row.first_seen,
  last_seen: row.last_seen,
  platforms: row.platforms.map((platform) => WIRE[platform]),
});

export const wirePrompt = (row: PromptRow): Schemas['FootprintPromptRowOut'] => ({
  id: row.id,
  question: row.query,
  platforms: [WIRE[row.platform]],
  volume: row.volume,
  pages: row.pages_cited,
  sources: row.sources,
  first_seen: row.first_seen,
  last_seen: row.last_seen,
  fan_out: row.fanout,
});

export const wireDomain = (row: CoDomainRow): Schemas['FootprintDomainOut'] => ({
  domain: row.domain,
  owner: wireOwner(row.owner),
  answers: row.answers,
  volume: row.volume,
});

export const wireCompetitor = (row: CompetitorRow): Schemas['FootprintCompetitorOut'] => ({
  domain: row.domain,
  owner: row.owner,
  answers: row.answers,
  volume: row.volume,
});

const wireMix = (mix: SourceMix): Schemas['FootprintSourceMixOut'] => ({
  own: mix.counts.own,
  competitor: mix.counts.competitor,
  third: mix.counts.other,
  total: mix.total,
  shares: mix.shares === null ? null : [mix.shares.own, mix.shares.competitor, mix.shares.other],
});

type State = Schemas['FootprintOverview']['state'];

const GOOGLE_NOTE = "Google AI Overview data is available for 94 locations. It is read for the project's market.";
const CHATGPT_NOTE = 'The data source holds ChatGPT answers for the United States in English only.';
/** The market of the captured reads: Google AI Overview in India, English; ChatGPT in the United States, English. */
const MARKETS: Schemas['FootprintMarketOut'][] = [
  { platform: 'google', location_code: 2356, language_code: 'en', note: GOOGLE_NOTE, responses: null },
  { platform: 'chat_gpt', location_code: 2840, language_code: 'en', note: CHATGPT_NOTE, responses: null },
];

/** A decimal string of two places, as the API words an amount in dollars: `1.90`. */
export const money = (value: number): string => {
  const cents = Math.round(value * 100);
  return `${String(Math.trunc(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
};

/**
 * The overview route's body. `view` is the model's overview of a ready read, or `null` for a state without one; `read` is the
 * stored read it comes from, which holds the provider's totals per platform.
 */
export function wireOverview(input: {
  brand: Schemas['FootprintBrandRef'];
  platform: PlatformChoice;
  state: State;
  reason: string | null;
  knownAnswers: number | null;
  availability: FootprintOverview['availability'];
  read: RawRead | undefined;
  view: Omit<FootprintOverview, 'brand' | 'known_answers'> | null;
}): Schemas['FootprintOverview'] {
  const { view, read } = input;
  const totals =
    read === undefined
      ? []
      : DATA_PLATFORMS.map((platform) => ({
          platform,
          volume: stripOf(read, 'all').volume_by_platform.find((entry) => entry.platform === platform)?.volume ?? null,
        }));
  const choice = input.availability.find((entry) => entry.platform === input.platform);
  const answers = (platform: DataPlatform): number =>
    view?.answers_by_platform.find((entry) => entry.platform === platform)?.answers ?? 0;
  return {
    brand: input.brand,
    platform: input.platform,
    state: input.state,
    state_reason: input.reason,
    in_source: choice?.in_source ?? true,
    in_source_reason: choice?.reason ?? null,
    platforms: input.availability.map((entry) => ({
      engine: entry.platform,
      in_source: entry.in_source,
      reason: entry.reason,
    })),
    markets: MARKETS,
    estimate_usd: money(ESTIMATE_USD),
    known_answers: input.knownAnswers,
    // The mock never has a read that failed
    failed_read: null,
    strip:
      view?.strip == null
        ? null
        : {
            answers: view.strip.answers,
            answers_by_platform: Object.fromEntries(
              platformsOf(input.platform).map((platform) => [WIRE[platform], answers(platform)]),
            ),
            volume: view.strip.volume,
            volume_by_platform: Object.fromEntries(
              view.strip.volume_by_platform.map((entry) => [WIRE[entry.platform], entry.volume]),
            ),
            pages: view.strip.pages,
            top_share: view.strip.top_share,
            other_domains: view.strip.other_domains,
            seen_recently: view.strip.seen_30d,
          },
    monthly: (view?.trend ?? []).map((point) => {
      const [year = 0, month = 0] = point.month.split('-').map(Number);
      return { year, month, platform: WIRE[point.platform], answers: point.answers, volume: point.volume };
    }),
    source_mix: view?.source_mix == null ? null : wireMix(view.source_mix),
    source_mix_by_platform:
      view?.source_mix_by_platform == null
        ? null
        : Object.fromEntries(Object.entries(view.source_mix_by_platform).map(([key, mix]) => [key, wireMix(mix)])),
    sections: view?.sections ?? [],
    demand_bands: (view?.demand_bands ?? []).map((band) => ({ platform: WIRE[band.platform], counts: band.counts })),
    last_seen_months: (view?.last_seen_months ?? []).map((month) => ({
      month: month.month,
      series: Object.fromEntries(month.series.map((entry) => [WIRE[entry.platform], entry.answers])),
    })),
    coverage: view?.coverage ?? [],
    last_read:
      view?.last_read == null || read === undefined
        ? null
        : {
            id: `read-${read.site}`,
            trigger: 'monthly',
            finished_at: view.last_read.at,
            cost_usd: view.last_read.cost_usd === null ? null : money(view.last_read.cost_usd),
            platforms: view.last_read.rows.map((row) => ({
              platform: WIRE[row.platform],
              stored: row.stored,
              total: row.total,
              volume: totals.find((entry) => entry.platform === row.platform)?.volume ?? null,
            })),
          },
  };
}

export const wireEstimate = (brand: Schemas['FootprintBrandRef']): Schemas['FootprintRefreshEstimate'] => ({
  brand,
  estimate_usd: money(ESTIMATE_USD),
  headroom_usd: money(BUDGET_LEFT_USD),
  blocked: null,
});

/** What the real First-party route returns, plus the interim sample report of Search Console (WP-81 supplies the real one). */
export const wireFirstParty = (brand: Schemas['FootprintBrandRef']): FirstPartyWire =>
  brand.kind === 'own'
    ? {
        brand,
        search_console: {
          state: 'not_available_through_api',
          detail:
            'The generative AI report is in the Search Console product with an export; the Search Analytics API documents no way to read it.',
          report: SEARCH_CONSOLE_SAMPLE,
        },
        bing: {
          state: 'unknown',
          detail:
            'The Bing Webmaster API method list shows no AI Performance report; whether it is product only is not stated.',
        },
      }
    : {
        brand,
        search_console: {
          state: 'own_site_only',
          detail: "Search Console and Bing report on the project's own site only.",
        },
        bing: { state: 'own_site_only', detail: "Search Console and Bing report on the project's own site only." },
      };
