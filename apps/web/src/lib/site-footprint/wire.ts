import type {
  CoDomainRow,
  CompetitorRow,
  DataPlatform,
  FootprintBrand,
  FootprintBrandList,
  FootprintCompetition,
  FootprintFirstParty,
  FootprintMarket,
  FootprintOverview,
  FootprintPageDetail,
  FootprintPageList,
  FootprintPromptDetail,
  FootprintPromptList,
  FirstPartyWire,
  LastRead,
  PageRow,
  PlatformChoice,
  PromptRow,
  RefreshEstimate,
  SourceMix,
  SourceOwner,
  StripMeasures,
} from './types';
import type { Schemas } from '@/lib/api/types';
import { formatList } from '@/lib/format';

/**
 * From the API's responses (the generated schema) to the page's view models. Every field the page shows is read here, from
 * its generated type: a rename or a removal in the API is a type error in this file, not a blank on screen.
 */

type WirePlatform = Schemas['FootprintMonthPoint']['platform'];
const PLATFORM: Readonly<Record<WirePlatform, DataPlatform>> = {
  google: 'google_ai_overview',
  chat_gpt: 'chatgpt_web',
};
const platformOf = (platform: WirePlatform): DataPlatform => PLATFORM[platform];

const isWirePlatform = (key: string): key is WirePlatform => key === 'google' || key === 'chat_gpt';
const ownerOf = (owner: 'own' | 'competitor' | 'third'): SourceOwner => (owner === 'third' ? 'other' : owner);
const pad = (value: number): string => String(value).padStart(2, '0');

function mixOf(mix: Schemas['FootprintSourceMixOut']): SourceMix {
  const [own = 0, competitor = 0, other = 0] = mix.shares ?? [];
  return {
    counts: { own: mix.own, competitor: mix.competitor, other: mix.third },
    total: mix.total,
    shares: mix.shares === null ? null : { own, competitor, other },
  };
}

export function pageRowOf(row: Schemas['FootprintPageRowOut']): PageRow {
  return {
    id: row.id,
    url: row.url,
    path: row.path,
    title: row.title,
    domain: row.domain,
    owner: ownerOf(row.owner),
    answers: row.answers,
    volume: row.volume,
    first_seen: row.first_seen,
    last_seen: row.last_seen,
    platforms: row.platforms.map(platformOf),
  };
}

export function promptRowOf(row: Schemas['FootprintPromptRowOut']): PromptRow {
  const [platform] = row.platforms;
  return {
    id: row.id,
    // A prompt belongs to one platform
    platform: platformOf(platform ?? 'google'),
    query: row.question,
    volume: row.volume,
    pages_cited: row.pages,
    sources: row.sources,
    first_seen: row.first_seen,
    last_seen: row.last_seen,
    fanout: row.fan_out,
  };
}

const domainRowOf = (row: Schemas['FootprintDomainOut']): CoDomainRow => ({
  domain: row.domain,
  owner: ownerOf(row.owner),
  answers: row.answers,
  volume: row.volume,
});

export function pageListOf(list: Schemas['FootprintPageList']): FootprintPageList {
  return {
    data: list.data.map(pageRowOf),
    page: list.page,
    scope: list.meta.scope,
    other_total: list.meta.other_total ?? null,
  };
}

export function promptListOf(list: Schemas['FootprintPromptList']): FootprintPromptList {
  return { data: list.data.map(promptRowOf), page: list.page };
}

export const pageDetailOf = (detail: Schemas['FootprintPageDetail']): FootprintPageDetail => ({
  page: pageRowOf(detail.page),
  prompts: detail.prompts.map(promptRowOf),
});

export const promptDetailOf = (detail: Schemas['FootprintPromptDetail']): FootprintPromptDetail => ({
  prompt: promptRowOf(detail.prompt),
  excerpt: detail.excerpt,
  sources: detail.sources.map((source) => ({ ...source, owner: ownerOf(source.owner) })),
});

export function competitionOf(wire: Schemas['FootprintCompetition']): FootprintCompetition {
  const competitors = wire.competitors.flatMap((row): CompetitorRow[] =>
    row.owner === 'third' ? [] : [{ domain: row.domain, owner: row.owner, answers: row.answers, volume: row.volume }],
  );
  return { brand: wire.brand.domain, competitors, co_domains: wire.co_domains.map(domainRowOf) };
}

export function firstPartyOf(wire: FirstPartyWire): FootprintFirstParty {
  return {
    brand: wire.brand.domain,
    state: wire.search_console.state === 'own_site_only' ? 'own_site_only' : 'ok',
    search_console: wire.search_console,
    bing: wire.bing,
  };
}

export const brandOf = (row: Schemas['FootprintBrandRow']): FootprintBrand => ({
  domain: row.domain,
  kind: row.kind,
  has_read: row.state === 'ready',
  last_read_at: row.last_read_at,
  known_answers: row.answers,
});

export const brandListOf = (list: Schemas['FootprintBrandList']): FootprintBrandList => ({
  data: list.data.map(brandOf),
  added: list.added,
  limit: list.limit,
});

export function estimateOf(wire: Schemas['FootprintRefreshEstimate']): RefreshEstimate {
  return {
    brand: wire.brand.domain,
    estimate_usd: Number(wire.estimate_usd),
    budget_left_usd: wire.headroom_usd === null ? null : Number(wire.headroom_usd),
    blocked: wire.blocked,
  };
}

/** The locations the API names by code only, which the page knows without asking: the ChatGPT market and the sample's. */
const KNOWN_LOCATIONS: Readonly<Record<number, string>> = { 2356: 'India', 2840: 'United States' };
const WITH_ARTICLE: ReadonlySet<string> = new Set(['United States', 'United Kingdom']);

/** The place a market code stands for: the project's own default location when it is that, else a place the page knows. */
export interface LocationNames {
  /** The project's default location, which the Google market follows. */
  project: { id: number; name: string } | null;
}

export const unknownLocationCodes = (markets: Schemas['FootprintMarketOut'][], names: LocationNames): number[] =>
  markets
    .map((market) => market.location_code)
    .filter((code) => KNOWN_LOCATIONS[code] === undefined && names.project?.id !== code);

function locationName(code: number, names: LocationNames): string {
  if (names.project?.id === code) return names.project.name;
  return KNOWN_LOCATIONS[code] ?? `Location ${String(code)}`;
}

/** "India and the United States, English": the markets the choice draws, their places and their language. */
export function marketOf(
  markets: Schemas['FootprintMarketOut'][],
  choice: PlatformChoice,
  names: LocationNames,
): FootprintMarket {
  const drawn = markets.filter(
    (market) =>
      choice === 'all' ||
      (choice === 'google_ai_overview' && market.platform === 'google') ||
      (choice === 'chatgpt_web' && market.platform === 'chat_gpt'),
  );
  const places = [...new Set(drawn.map((market) => locationName(market.location_code, names)))];
  const wording =
    places.length > 1 ? places.map((place) => (WITH_ARTICLE.has(place) ? `the ${place}` : place)) : places;
  const languages = [...new Set(drawn.map((market) => market.language_code))];
  const language = new Intl.DisplayNames(['en'], { type: 'language' });
  return {
    location: formatList(wording),
    language: formatList(languages.map((code) => language.of(code) ?? code)),
    why: drawn.map((market) => market.note).join(' '),
  };
}

function lastReadOf(read: Schemas['FootprintLastRead']): LastRead {
  return {
    at: read.finished_at,
    trigger: read.trigger,
    cost_usd: read.cost_usd === null ? null : Number(read.cost_usd),
    rows: read.platforms.map((entry) => ({
      platform: platformOf(entry.platform),
      stored: entry.stored,
      total: entry.total,
    })),
  };
}

/** The cards of the Overview that other routes feed: the pages, the sites cited alongside and the prompts. */
export interface OverviewExtras {
  pages: Schemas['FootprintPageRowOut'][];
  coDomains: Schemas['FootprintDomainOut'][];
  prompts: Schemas['FootprintPromptRowOut'][];
}

export function overviewOf(
  wire: Schemas['FootprintOverview'],
  extras: OverviewExtras,
  names: LocationNames,
): FootprintOverview {
  const last = wire.last_read;
  const drawn = (platform: DataPlatform): boolean => {
    return (
      wire.platform === 'all' ||
      (wire.platform === 'chatgpt_web' && platform === 'chatgpt_web') ||
      (wire.platform === 'google_ai_overview' && platform === 'google_ai_overview')
    );
  };
  const rows = (last?.platforms ?? []).filter((entry) => drawn(platformOf(entry.platform)));
  const strip: StripMeasures | null =
    wire.strip === null
      ? null
      : {
          answers: wire.strip.answers,
          // Modeled demand of two platforms is never added: under All platforms the strip has none of its own
          volume: wire.strip.volume,
          volume_by_platform: Object.entries(wire.strip.volume_by_platform).flatMap(([key, volume]) =>
            isWirePlatform(key) ? [{ platform: platformOf(key), volume }] : [],
          ),
          pages: wire.strip.pages,
          top_share: wire.strip.top_share,
          other_domains: wire.strip.other_domains,
          seen_30d: wire.strip.seen_recently,
        };
  const byPlatform = Object.entries(wire.strip?.answers_by_platform ?? {}).flatMap(([key, answers]) =>
    isWirePlatform(key) ? [{ platform: platformOf(key), answers }] : [],
  );
  const split = wire.source_mix_by_platform;
  return {
    brand: wire.brand.domain,
    platform: wire.platform,
    state: wire.state,
    state_reason: wire.state_reason,
    market: marketOf(wire.markets, wire.platform, names),
    availability: wire.platforms.map((choice) => ({
      platform: choice.engine,
      in_source: choice.in_source,
      reason: choice.reason,
    })),
    strip,
    sample:
      last === null || rows.length === 0
        ? null
        : {
            stored: rows.reduce((sum, entry) => sum + entry.stored, 0),
            total: rows.reduce((sum, entry) => sum + entry.total, 0),
          },
    trend: wire.monthly.map((point) => ({
      month: `${String(point.year)}-${pad(point.month)}`,
      platform: platformOf(point.platform),
      answers: point.answers,
      volume: point.volume,
    })),
    source_mix: wire.source_mix === null ? null : mixOf(wire.source_mix),
    source_mix_by_platform:
      split === null
        ? null
        : Object.fromEntries(
            Object.entries(split).flatMap(([key, mix]) => (isWirePlatform(key) ? [[key, mixOf(mix)]] : [])),
          ),
    sections: wire.sections,
    demand_bands: wire.demand_bands.map((band) => ({ platform: platformOf(band.platform), counts: band.counts })),
    last_seen_months: wire.last_seen_months.map((month) => ({
      month: month.month,
      series: Object.entries(month.series).flatMap(([key, answers]) =>
        isWirePlatform(key) ? [{ platform: platformOf(key), answers }] : [],
      ),
    })),
    answers_by_platform: byPlatform,
    coverage: wire.coverage,
    last_read: last === null ? null : lastReadOf(last),
    top_pages: extras.pages.map(pageRowOf),
    co_domains: extras.coDomains.filter((row) => row.owner !== 'own').map(domainRowOf),
    top_prompts: extras.prompts.map(promptRowOf),
    known_answers: wire.known_answers,
  };
}
