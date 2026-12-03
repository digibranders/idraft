import type {
  CoDomainRow,
  CompetitorRow,
  CoverageRow,
  DataPlatform,
  MixKey,
  DemandBand,
  FootprintCompetition,
  FootprintOverview,
  FootprintPageDetail,
  FootprintPromptDetail,
  LastSeenMonth,
  MonthPoint,
  PageRow,
  PlatformAvailability,
  PlatformChoice,
  PromptRow,
  SectionRow,
  SourceMix,
  SourceOwner,
  StripMeasures,
} from '@/lib/site-footprint/types';

/**
 * The counting rules of the Site footprint routes, applied to one stored read of the provider's LLM Mentions data.
 * The model mirrors `design-preview/fp-data.js`, so the numbers equal the preview's; the API (WP-78 `domain/footprint.py`)
 * counts the same way. Pure: no request, no cookie, no clock.
 */

/** A read as the provider returned it, stored by `./site-footprint-reads/*.json`. `google` is Google AI Overview. */
export type RawPlatform = 'google' | 'chat_gpt';
export interface RawAnswer {
  id: string;
  p: RawPlatform;
  /** The prompt. */
  q: string;
  /** Modeled monthly AI search volume. */
  v: number;
  /** First and last day the sample saw the answer. */
  f: string;
  l: string;
  /** The excerpt of the answer. */
  a: string;
  /** Source links: url and title. */
  s: [string, string][];
  /** The searches ChatGPT ran. */
  fo?: string[] | undefined;
}
export interface RawRead {
  site: string;
  fetched: string;
  cost: number;
  locations: number;
  coverage: Record<string, { platforms: string[]; responses: number }>;
  /** The provider's totals, when it returned them; else the stored rows are the totals. */
  totals?: Partial<Record<RawPlatform, number | undefined>> | undefined;
  history: Record<RawPlatform, [number, number, number, number][]>;
  prompts: RawAnswer[];
  /** Tracked competitors with the answers that cite each, and their modeled volume. */
  competitors: [string, number, number][];
}

export const PLATFORM_OF: Record<RawPlatform, DataPlatform> = { google: 'google_ai_overview', chat_gpt: 'chatgpt_web' };
const RAW_OF: Record<DataPlatform, RawPlatform> = { google_ai_overview: 'google', chatgpt_web: 'chat_gpt' };
/** The platforms the source holds, in the order the charts draw them. */
export const DATA_PLATFORMS: readonly DataPlatform[] = ['google_ai_overview', 'chatgpt_web'];

const CHOICE_REASON =
  'The data provider holds Google AI Overview and ChatGPT answers only. Gemini and Google AI Mode are not in it.';
export const availabilityOf = (): PlatformAvailability[] => [
  { platform: 'all', in_source: true, reason: null },
  { platform: 'chatgpt_web', in_source: true, reason: null },
  { platform: 'google_ai_overview', in_source: true, reason: null },
  { platform: 'gemini_web', in_source: false, reason: CHOICE_REASON },
  { platform: 'google_ai_mode', in_source: false, reason: CHOICE_REASON },
];

/** The platforms a choice draws: both for All platforms, one for a platform of the source, none otherwise. */
export function platformsOf(choice: PlatformChoice): DataPlatform[] {
  if (choice === 'all') return [...DATA_PLATFORMS];
  return choice === 'chatgpt_web' || choice === 'google_ai_overview' ? [choice] : [];
}

const hostOf = (url: string): string => new URL(url).hostname.replace(/^www\./, '');
const pathOf = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}` || '/';
};
const isOwn = (site: string, domain: string): boolean => domain === site || domain.endsWith(`.${site}`);

/** The competitors a read counts as tracked: every one it lists except the site itself. */
const competitorDomains = (read: RawRead): string[] =>
  read.competitors.map(([domain]) => domain).filter((domain) => domain !== read.site);

export function ownerOf(read: RawRead, domain: string): SourceOwner {
  if (isOwn(read.site, domain)) return 'own';
  return competitorDomains(read).includes(domain.replace(/^www\./, '')) ? 'competitor' : 'other';
}

interface Source {
  url: string;
  title: string;
  domain: string;
  owner: SourceOwner;
}
const sourcesOf = (read: RawRead, answer: RawAnswer): Source[] =>
  answer.s.map(([url, title]) => ({ url, title, domain: hostOf(url), owner: ownerOf(read, hostOf(url)) }));

/** The answers a platform choice draws. */
const answersOf = (read: RawRead, choice: PlatformChoice): RawAnswer[] => {
  const raw = platformsOf(choice).map((platform) => RAW_OF[platform]);
  return read.prompts.filter((answer) => raw.includes(answer.p));
};
const answersOfPlatform = (read: RawRead, platform: DataPlatform): RawAnswer[] =>
  read.prompts.filter((answer) => answer.p === RAW_OF[platform]);

/** Modeled demand of two algorithms is never added: a row under All platforms has none. */
const volumeUnder = (choice: PlatformChoice, volume: number): number | null => (choice === 'all' ? null : volume);

const byAnswersThen = <Row extends { answers: number; volume: number | null }>(a: Row, b: Row): number =>
  b.answers - a.answers || (b.volume ?? 0) - (a.volume ?? 0);

/** The pages of the brand that answers cite, or, with `own` false, the pages of every other site in the same answers. */
export function pageRows(read: RawRead, choice: PlatformChoice, own: boolean): PageRow[] {
  const pages = new Map<string, PageRow>();
  const sums = new Map<string, number>();
  for (const answer of answersOf(read, choice)) {
    const platform = PLATFORM_OF[answer.p];
    for (const source of sourcesOf(read, answer)) {
      if ((source.owner === 'own') !== own) continue;
      const page = pages.get(source.url) ?? {
        id: source.url,
        url: source.url,
        path: pathOf(source.url),
        title: source.title,
        domain: source.domain,
        owner: source.owner,
        answers: 0,
        volume: 0,
        first_seen: answer.f,
        last_seen: answer.l,
        platforms: [],
      };
      page.answers += 1;
      if (!page.platforms.includes(platform)) page.platforms.push(platform);
      sums.set(source.url, (sums.get(source.url) ?? 0) + answer.v);
      if (page.first_seen === null || answer.f < page.first_seen) page.first_seen = answer.f;
      if (page.last_seen === null || answer.l > page.last_seen) page.last_seen = answer.l;
      pages.set(source.url, page);
    }
  }
  return [...pages.values()]
    .map((page) => ({ ...page, volume: volumeUnder(choice, sums.get(page.url) ?? 0) }))
    .sort((a, b) => byAnswersThen(a, b) || a.url.localeCompare(b.url));
}

/** The ids of the answers that cite each page of the brand, in the order of `pageRows`. */
function answerIdsByPage(read: RawRead, choice: PlatformChoice): Map<string, string[]> {
  const ids = new Map<string, string[]>();
  for (const answer of answersOf(read, choice)) {
    for (const source of sourcesOf(read, answer)) {
      if (source.owner === 'own') ids.set(source.url, [...(ids.get(source.url) ?? []), answer.id]);
    }
  }
  return ids;
}

/** A prompt belongs to one platform, so its modeled volume is its own under every choice, All platforms included. */
export function promptRow(read: RawRead, answer: RawAnswer): PromptRow {
  const sources = sourcesOf(read, answer);
  return {
    id: answer.id,
    platform: PLATFORM_OF[answer.p],
    query: answer.q,
    volume: answer.v,
    pages_cited: sources.filter((source) => source.owner === 'own').length,
    sources: sources.length,
    first_seen: answer.f,
    last_seen: answer.l,
    fanout: answer.p === 'chat_gpt' ? (answer.fo ?? []) : null,
  };
}

export const promptRows = (read: RawRead, choice: PlatformChoice): PromptRow[] =>
  answersOf(read, choice).map((answer) => promptRow(read, answer));

/** Domains cited in the answers of the brand: in how many of those answers each one appears. */
export function coDomainRows(read: RawRead, choice: PlatformChoice): CoDomainRow[] {
  const domains = new Map<string, CoDomainRow>();
  const sums = new Map<string, number>();
  for (const answer of answersOf(read, choice)) {
    const seen = new Set<string>();
    for (const source of sourcesOf(read, answer)) {
      if (seen.has(source.domain)) continue;
      seen.add(source.domain);
      const row = domains.get(source.domain) ?? { domain: source.domain, owner: source.owner, answers: 0, volume: 0 };
      row.answers += 1;
      sums.set(source.domain, (sums.get(source.domain) ?? 0) + answer.v);
      domains.set(source.domain, row);
    }
  }
  return [...domains.values()]
    .map((row) => ({ ...row, volume: volumeUnder(choice, sums.get(row.domain) ?? 0) }))
    .sort((a, b) => byAnswersThen(a, b) || a.domain.localeCompare(b.domain));
}

const daysBefore = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

export function strip(read: RawRead, choice: PlatformChoice): StripMeasures {
  const answers = answersOf(read, choice);
  const pages = pageRows(read, choice, true);
  const ids = answerIdsByPage(read, choice);
  const top = new Set(pages.slice(0, 2).flatMap((page) => ids.get(page.id) ?? []));
  const since = daysBefore(read.fetched, 30);
  return {
    answers: answers.length,
    volume: choice === 'all' ? null : answers.reduce((sum, answer) => sum + answer.v, 0),
    volume_by_platform: DATA_PLATFORMS.map((platform) => ({
      platform,
      volume: answersOfPlatform(read, platform).reduce((sum, answer) => sum + answer.v, 0),
    })),
    pages: pages.length,
    top_share: answers.length === 0 ? null : top.size / answers.length,
    other_domains: coDomainRows(read, choice).filter((row) => row.owner !== 'own').length,
    seen_30d: answers.filter((answer) => answer.l >= since).length,
  };
}

/** The answers and modeled volume the sample recorded per month, for each platform of the choice. */
export function trend(read: RawRead, choice: PlatformChoice): MonthPoint[] {
  return platformsOf(choice).flatMap((platform) =>
    read.history[RAW_OF[platform]].map(([year, month, answers, volume]) => ({
      month: `${String(year)}-${String(month).padStart(2, '0')}`,
      platform,
      answers,
      volume,
    })),
  );
}

export function sourceMix(read: RawRead, choice: PlatformChoice): SourceMix {
  const counts = { own: 0, competitor: 0, other: 0 };
  for (const answer of answersOf(read, choice)) {
    for (const source of sourcesOf(read, answer)) counts[source.owner] += 1;
  }
  const total = counts.own + counts.competitor + counts.other;
  return {
    counts,
    total,
    shares:
      total === 0
        ? null
        : { own: counts.own / total, competitor: counts.competitor / total, other: counts.other / total },
  };
}

/** Under All platforms: the mix of each platform that has answers. A single platform has no split. */
export function sourceMixByPlatform(read: RawRead, choice: PlatformChoice): Partial<Record<MixKey, SourceMix>> | null {
  if (choice !== 'all') return null;
  const mixes: Partial<Record<MixKey, SourceMix>> = {};
  for (const platform of DATA_PLATFORMS) {
    if (answersOfPlatform(read, platform).length > 0) mixes[RAW_OF[platform]] = sourceMix(read, platform);
  }
  return mixes;
}

/** The part of the site a page belongs to: its first two folders when it sits deeper than two, else its first; the host of a subdomain. */
export function sectionOf(site: string, url: string): string {
  const host = hostOf(url);
  if (host !== site) return host;
  const folders = new URL(url).pathname.split('/').filter(Boolean);
  return folders.length === 0 ? '/' : `/${folders.slice(0, folders.length > 2 ? 2 : 1).join('/')}/`;
}

export function sections(read: RawRead, choice: PlatformChoice): SectionRow[] {
  const parts = new Map<string, { answers: Set<string>; urls: Set<string> }>();
  for (const answer of answersOf(read, choice)) {
    for (const source of sourcesOf(read, answer)) {
      if (source.owner !== 'own') continue;
      const key = sectionOf(read.site, source.url);
      const part = parts.get(key) ?? { answers: new Set<string>(), urls: new Set<string>() };
      part.urls.add(source.url.split('#')[0] ?? source.url);
      part.answers.add(answer.id);
      parts.set(key, part);
    }
  }
  return [...parts.entries()]
    .map(([label, part]) => ({ label, answers: part.answers.size, pages: part.urls.size }))
    .sort((a, b) => b.answers - a.answers || a.label.localeCompare(b.label));
}

/** Upper bounds of the demand bands: under 100, 100 to 999, 1,000 to 9,999, 10,000 or more. */
const BAND_BELOW = [100, 1000, 10_000, Infinity] as const;
export function demandBands(read: RawRead, choice: PlatformChoice): DemandBand[] {
  return platformsOf(choice).map((platform) => {
    const counts: number[] = [0, 0, 0, 0];
    for (const answer of answersOfPlatform(read, platform)) {
      const at = BAND_BELOW.findIndex((below) => answer.v < below);
      counts[at] = (counts[at] ?? 0) + 1;
    }
    return { platform, counts };
  });
}

/** Answers by the month the sample last recorded them, from the first month with one to the last; a month with none is 0. */
export function lastSeenMonths(read: RawRead, choice: PlatformChoice): LastSeenMonth[] {
  const answers = answersOf(read, choice);
  const months = [...new Set(answers.map((answer) => answer.l.slice(0, 7)))].sort();
  const first = months[0];
  const last = months.at(-1);
  if (first === undefined || last === undefined) return [];
  const keys: string[] = [];
  let [year = 0, month = 1] = first.split('-').map(Number);
  for (;;) {
    const key = `${String(year)}-${String(month).padStart(2, '0')}`;
    if (key > last) break;
    keys.push(key);
    if (month === 12) {
      year += 1;
      month = 1;
    } else month += 1;
  }
  return keys.map((key) => ({
    month: key,
    series: platformsOf(choice).map((platform) => ({
      platform,
      answers: answersOfPlatform(read, platform).filter((answer) => answer.l.startsWith(key)).length,
    })),
  }));
}

/** Which source covers which platform. `tracked` is the project's own prompt tracking. */
export const COVERAGE: CoverageRow[] = [
  {
    engine: 'AI Overview',
    sample: 'India and 93 more locations',
    search_console: 'Impressions, shared with AI Mode',
    bing: null,
    tracked: 'Yes',
  },
  {
    engine: 'AI Mode',
    sample: null,
    search_console: 'Impressions, shared with AI Overview',
    bing: null,
    tracked: 'Yes',
  },
  { engine: 'ChatGPT', sample: 'United States, English only', search_console: null, bing: null, tracked: 'Yes' },
  { engine: 'Gemini', sample: null, search_console: null, bing: null, tracked: 'Yes' },
  { engine: 'Perplexity', sample: null, search_console: null, bing: null, tracked: 'When enabled' },
  { engine: 'Copilot', sample: null, search_console: null, bing: 'Citations and sample queries', tracked: null },
];

export const marketOf = (choice: PlatformChoice): { location: string; language: string; why: string } =>
  choice === 'chatgpt_web'
    ? {
        location: 'United States',
        language: 'English',
        why: 'The data provider holds ChatGPT answers for the United States in English only.',
      }
    : choice === 'google_ai_overview'
      ? {
          location: 'India',
          language: 'English',
          why: 'Google AI Overview data is available for 94 locations. This workspace is read for India.',
        }
      : {
          location: 'India and the United States',
          language: 'English',
          why: 'Google AI Overview is read for India and ChatGPT for the United States. Their answers are counted together, but their modeled demand is never added up.',
        };

/** The rows stored and the provider's total for each platform: the totals the provider returned, else the stored rows. */
export function lastRead(read: RawRead): NonNullable<FootprintOverview['last_read']> {
  return {
    at: `${read.fetched}T09:00:00Z`,
    trigger: 'monthly',
    cost_usd: read.cost,
    rows: DATA_PLATFORMS.map((platform) => {
      const stored = answersOfPlatform(read, platform).length;
      return { platform, stored, total: read.totals?.[RAW_OF[platform]] ?? stored };
    }),
  };
}

/** The tracked competitors with the answers that cite each in the same market, next to the brand itself. */
export const competitorRows = (read: RawRead): CompetitorRow[] =>
  read.competitors.map(([domain, answers, volume]) => ({
    domain,
    owner: domain === read.site ? 'own' : 'competitor',
    answers,
    volume,
  }));

const TOP_CARD_ROWS = 6;
const TOP_DOMAIN_ROWS = 8;

/** Everything the Overview shows for one read and platform choice. `state` and `brand` are the handler's to set. */
export function overviewOf(read: RawRead, choice: PlatformChoice): Omit<FootprintOverview, 'brand' | 'known_answers'> {
  const drawn = platformsOf(choice);
  if (drawn.length === 0) {
    return {
      platform: choice,
      state: 'ready',
      state_reason: CHOICE_REASON,
      market: marketOf(choice),
      availability: availabilityOf(),
      strip: null,
      sample: null,
      trend: [],
      source_mix: null,
      source_mix_by_platform: null,
      sections: [],
      demand_bands: [],
      last_seen_months: [],
      answers_by_platform: [],
      coverage: COVERAGE,
      last_read: lastRead(read),
      top_pages: [],
      co_domains: [],
      top_prompts: [],
    };
  }
  const stored = answersOf(read, choice).length;
  const total = drawn.reduce(
    (sum, platform) => sum + (lastRead(read).rows.find((row) => row.platform === platform)?.total ?? 0),
    0,
  );
  return {
    platform: choice,
    state: 'ready',
    state_reason: null,
    market: marketOf(choice),
    availability: availabilityOf(),
    strip: strip(read, choice),
    sample: { stored, total },
    trend: trend(read, choice),
    source_mix: sourceMix(read, choice),
    source_mix_by_platform: sourceMixByPlatform(read, choice),
    sections: sections(read, choice),
    demand_bands: demandBands(read, choice),
    last_seen_months: lastSeenMonths(read, choice),
    answers_by_platform: drawn.map((platform) => ({ platform, answers: answersOfPlatform(read, platform).length })),
    coverage: COVERAGE,
    last_read: lastRead(read),
    top_pages: pageRows(read, choice, true).slice(0, TOP_CARD_ROWS),
    co_domains: coDomainRows(read, choice)
      .filter((row) => row.owner !== 'own')
      .slice(0, TOP_DOMAIN_ROWS),
    top_prompts: promptRows(read, choice)
      .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0) || a.query.localeCompare(b.query))
      .slice(0, TOP_CARD_ROWS),
  };
}

/**
 * The competitor counts are read for Google AI Overview only: the own site's comparison is one call in the project's
 * market, and ChatGPT is a different one. A choice without Google answers no competitor rows.
 */
export function competitionOf(
  read: RawRead,
  choice: PlatformChoice,
): Pick<FootprintCompetition, 'competitors' | 'co_domains'> {
  const google = platformsOf(choice).includes('google_ai_overview');
  return { competitors: google ? competitorRows(read) : [], co_domains: coDomainRows(read, choice) };
}

/** Sorting and searching of a list, as the routes do: `-` before the key for descending; empty values last. */
export function sortRows<Row>(
  rows: readonly Row[],
  sort: string,
  keys: Record<string, (row: Row) => number | string | null>,
): Row[] {
  const desc = sort.startsWith('-');
  const key = keys[desc ? sort.slice(1) : sort];
  if (key === undefined) return [...rows];
  const direction = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = key(a);
    const right = key(b);
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
    return (
      (typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right))) * direction
    );
  });
}

export const PAGE_SORTS: Record<string, (row: PageRow) => number | string | null> = {
  answers: (row) => row.answers,
  volume: (row) => row.volume,
  path: (row) => row.path,
  domain: (row) => row.domain,
  first_seen: (row) => row.first_seen,
  last_seen: (row) => row.last_seen,
};
export const PROMPT_SORTS: Record<string, (row: PromptRow) => number | string | null> = {
  query: (row) => row.query,
  volume: (row) => row.volume,
  pages_cited: (row) => row.pages_cited,
  sources: (row) => row.sources,
  last_seen: (row) => row.last_seen,
  fanout: (row) => (row.fanout === null ? null : row.fanout.length),
};

export const matches = (text: string, q: string): boolean => q === '' || text.toLowerCase().includes(q.toLowerCase());

export function pageDetailOf(read: RawRead, choice: PlatformChoice, id: string): FootprintPageDetail | null {
  const page = [...pageRows(read, choice, true), ...pageRows(read, choice, false)].find((row) => row.id === id);
  if (page === undefined) return null;
  const prompts = answersOf(read, choice)
    .filter((answer) => answer.s.some(([url]) => url === id))
    .map((answer) => promptRow(read, answer));
  return { page, prompts };
}

export function promptDetailOf(read: RawRead, choice: PlatformChoice, id: string): FootprintPromptDetail | null {
  const answer = answersOf(read, choice).find((candidate) => candidate.id === id);
  if (answer === undefined) return null;
  return { prompt: promptRow(read, answer), excerpt: answer.a, sources: sourcesOf(read, answer) };
}
