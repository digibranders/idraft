/* global URL */
/**
 * Data of the Site footprint page (route #/footprint): where AI answers cite the whole site, not only the tracked prompts.
 *
 * No DOM: Node can load this module, which is how fp-data.check.mjs tests it. The numbers come from fp-raw.js and
 * fp-raw-cleanstart.js, real reads of the DataForSEO LLM Mentions API, one per site. The page looks at one site at a
 * time: `useBrand` picks it, and every function below reads that site. Everything the page shows is derived here from
 * the answers of the sample, so a count and the rows behind it always agree. The Search Console and Bing figures at
 * the end are sample data until those reports are read by the backend.
 */
import { RAW as PROJECT_READ } from './fp-raw.js';
import { RAW as CLEANSTART_READ } from './fp-raw-cleanstart.js';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The sites that have been read, by domain. Any other brand has not been read yet. */
const READS = { [PROJECT_READ.site]: PROJECT_READ, [CLEANSTART_READ.site]: CLEANSTART_READ };
export const hasRead = (domain) => domain in READS;
/** The project's own site: the one Search Console and Bing report on, and the one with competitor counts. */
export const PROJECT_SITE = PROJECT_READ.site;
/** The competitors the project tracks (Settings > Entities), with the answers that cite each in the project's own market. */
export const TRACKED = PROJECT_READ.competitors.filter(([domain]) => domain !== PROJECT_SITE).map(([domain, answers, volume]) => ({ domain, answers, volume }));

let RAW = PROJECT_READ;
export let SITE = RAW.site;
export let FETCHED = '';
/** Answers the sample saw again on or after this day count as live this month (30 days before the read). */
let RECENT_SINCE = '';
/** Domains the project tracks as competitors, other than the site in view. */
let COMPETITOR_DOMAINS = [];

const dayText = (iso) => `${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const daysBefore = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

/** Points every function of this module at the read of one site. */
export function useBrand(domain) {
  const read = READS[domain];
  if (!read) throw new Error(`No read for ${domain}`);
  RAW = read;
  SITE = read.site;
  FETCHED = dayText(read.fetched);
  RECENT_SINCE = daysBefore(read.fetched, 30);
  COMPETITOR_DOMAINS = read.competitors.map(([name]) => name).filter((name) => name !== SITE);
}
useBrand(PROJECT_SITE);

/** The two markets the sample covers. ChatGPT is United States and English only, a limit of the data source. */
export const MARKETS = {
  google: { id: 'google', engine: 'AI Overview', label: 'Google AI Overview', location: 'India', language: 'English', responses: RAW.coverage['India|en'].responses, why: 'Google AI Overview data is available for 94 locations. This workspace is read for India.' },
  chat_gpt: { id: 'chat_gpt', engine: 'ChatGPT', label: 'ChatGPT', location: 'United States', language: 'English', responses: RAW.coverage['United States|en'].responses, why: 'The data source holds ChatGPT answers for the United States in English only.' },
};
/** The two platforms the data source has: the series of every chart that splits by platform. */
export const PLATFORM_IDS = Object.keys(MARKETS);

// "All platforms" shows the two samples side by side: answers and pages add up, modeled demand does not (two different algorithms)
MARKETS.all = { id: 'all', engine: 'All platforms', label: 'All platforms', location: 'India and the United States', language: 'English', responses: MARKETS.google.responses + MARKETS.chat_gpt.responses, why: 'Google AI Overview is read for India and ChatGPT for the United States. Their answers are counted together, but their modeled demand is never added up.' };
MARKETS.none = { id: 'none', engine: 'None', label: 'No data', location: 'Not in this data source', language: '', responses: 0, why: 'The data source holds Google AI Overview and ChatGPT answers only.' };

/** The platform choices of the select, as the other pages list them, and the data each has. `null`: the source has no answers for it. */
const DATA_OF = { all: 'all', chatgpt_web: 'chat_gpt', google_ai_overview: 'google', gemini_web: null, google_ai_mode: null };
export const dataOf = (choice) => DATA_OF[choice] ?? null;
/** The platforms a scope draws: both for All platforms, one otherwise. */
export const seriesOf = (platform) => (platform === 'all' ? PLATFORM_IDS : [platform]);
/** One color per platform, as the AI visibility pages give their engines (ChatGPT cobalt, Google AI Overview plum). */
export const PLATFORM_TOKEN = { google: 'chart-4', chat_gpt: 'chart-1' };

export const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');
export const isOwnDomain = (domain) => domain === SITE || domain.endsWith(`.${SITE}`);
export const ownerOf = (domain) => (isOwnDomain(domain) ? 'own' : COMPETITOR_DOMAINS.includes(domain.replace(/^www\./, '')) ? 'competitor' : 'third');
export function pathOf(url) {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}` || '/';
}

export const promptsOf = (platform) => (platform === 'all' ? RAW.prompts : RAW.prompts.filter((prompt) => prompt.p === platform));
/** Modeled demand cannot be added across platforms, so a row of All platforms has none. */
const noMixedVolume = (rows, platform) => (platform === 'all' ? rows.map((row) => ({ ...row, volume: null })) : rows);
const sourcesOf = (prompt) => prompt.s.map(([url, title]) => ({ url, title, domain: hostOf(url), owner: ownerOf(hostOf(url)) }));

/** One answer of the sample, with its cited pages split into yours and the rest. */
export function answerOf(prompt) {
  const sources = sourcesOf(prompt);
  return { ...prompt, sources, own: sources.filter((source) => source.owner === 'own') };
}

/** Pages of the site that the answers cite: how many answers, and the modeled demand behind the prompts of those answers. */
export function ownPages(platform) {
  const pages = new Map();
  promptsOf(platform).forEach((prompt) => {
    answerOf(prompt).own.forEach((source) => {
      const page = pages.get(source.url) ?? { id: source.url, url: source.url, path: pathOf(source.url), title: source.title, answers: 0, volume: 0, first: prompt.f, last: prompt.l, ids: [], platforms: [] };
      page.answers += 1;
      if (!page.platforms.includes(prompt.p)) page.platforms.push(prompt.p);
      page.volume += prompt.v;
      page.first = page.first < prompt.f ? page.first : prompt.f;
      page.last = page.last > prompt.l ? page.last : prompt.l;
      page.ids.push(prompt.id);
      pages.set(source.url, page);
    });
  });
  return noMixedVolume([...pages.values()], platform).sort((a, b) => b.answers - a.answers || (b.volume ?? 0) - (a.volume ?? 0) || a.path.localeCompare(b.path));
}

/** Pages of other sites cited in the same answers: the field a page of yours competes in. */
export function otherPages(platform) {
  const pages = new Map();
  promptsOf(platform).forEach((prompt) => {
    answerOf(prompt).sources
      .filter((source) => source.owner !== 'own')
      .forEach((source) => {
        const page = pages.get(source.url) ?? { id: source.url, url: source.url, path: pathOf(source.url), title: source.title, domain: source.domain, owner: source.owner, answers: 0, volume: 0, first: prompt.f, last: prompt.l, ids: [], platforms: [] };
        page.answers += 1;
        if (!page.platforms.includes(prompt.p)) page.platforms.push(prompt.p);
        page.volume += prompt.v;
        page.ids.push(prompt.id);
        pages.set(source.url, page);
      });
  });
  return noMixedVolume([...pages.values()], platform).sort((a, b) => b.answers - a.answers || (b.volume ?? 0) - (a.volume ?? 0) || a.url.localeCompare(b.url));
}

/** Domains cited in the answers that cite you: how many of those answers each one is in. */
export function coDomains(platform) {
  const domains = new Map();
  promptsOf(platform).forEach((prompt) => {
    const seen = new Set();
    answerOf(prompt).sources.forEach((source) => {
      if (seen.has(source.domain)) return;
      seen.add(source.domain);
      const entry = domains.get(source.domain) ?? { domain: source.domain, owner: source.owner, answers: 0, volume: 0 };
      entry.answers += 1;
      entry.volume += prompt.v;
      domains.set(source.domain, entry);
    });
  });
  return noMixedVolume([...domains.values()], platform).sort((a, b) => b.answers - a.answers || (b.volume ?? 0) - (a.volume ?? 0) || a.domain.localeCompare(b.domain));
}

/** The six measures of the strip, for one market. */
export function summary(platform) {
  const prompts = promptsOf(platform);
  const pages = ownPages(platform);
  const top = new Set(pages.slice(0, 2).flatMap((page) => page.ids));
  const domains = coDomains(platform).filter((entry) => entry.owner !== 'own');
  return {
    answers: prompts.length,
    volume: platform === 'all' ? null : prompts.reduce((sum, prompt) => sum + prompt.v, 0),
    volumeBy: Object.fromEntries(PLATFORM_IDS.map((id) => [id, promptsOf(id).reduce((sum, prompt) => sum + prompt.v, 0)])),
    answersBy: Object.fromEntries(PLATFORM_IDS.map((id) => [id, promptsOf(id).length])),
    pages: pages.length,
    topShare: prompts.length === 0 ? null : top.size / prompts.length,
    topPages: pages.slice(0, 2),
    domains: domains.length,
    recent: prompts.filter((prompt) => prompt.l >= RECENT_SINCE).length,
  };
}

/** Answers recorded per month, Aug 2025 to Nov 2026. The sample is not even from month to month, so read the direction over several months. */
export function monthly(platform) {
  return RAW.history[platform].map(([year, month, answers, volume]) => ({ label: `${MONTH_NAMES[month - 1]} ${year}`, short: MONTH_NAMES[month - 1], year, answers, volume }));
}

/** The tracked competitors, with the answers that cite each of them in the same market. */
export function competitors() {
  return RAW.competitors.map(([domain, answers, volume]) => ({ domain, answers, volume, owner: domain === SITE ? 'own' : 'competitor' }));
}

/** The source links of the sampled answers by whose they are: you, a tracked competitor, anyone else. `shares` is null with no links. */
export function sourceMix(platform) {
  const counts = { own: 0, competitor: 0, third: 0 };
  promptsOf(platform).forEach((prompt) => answerOf(prompt).sources.forEach((source) => (counts[source.owner] += 1)));
  const total = counts.own + counts.competitor + counts.third;
  return { counts: [counts.own, counts.competitor, counts.third], total, shares: total === 0 ? null : [counts.own / total, counts.competitor / total, counts.third / total] };
}

/** The part of the site a page belongs to: its folders, or the host of a subdomain. */
export function sectionOf(url) {
  const host = hostOf(url);
  if (host !== SITE) return host;
  const folders = new URL(url).pathname.split('/').filter(Boolean);
  // A page two or more folders deep belongs to its first two folders; a shallower one to its first
  return folders.length === 0 ? '/' : `/${folders.slice(0, folders.length > 2 ? 2 : 1).join('/')}/`;
}

/** Parts of the site that answers cite: how many answers cite at least one page of each, and how many pages. */
export function sections(platform) {
  const parts = new Map();
  promptsOf(platform).forEach((prompt) => {
    const seen = new Set();
    answerOf(prompt).own.forEach((source) => {
      const key = sectionOf(source.url);
      const part = parts.get(key) ?? { label: key, ids: new Set(), urls: new Set() };
      part.urls.add(source.url.split('#')[0]);
      if (!seen.has(key)) part.ids.add(prompt.id);
      seen.add(key);
      parts.set(key, part);
    });
  });
  return [...parts.values()].map((part) => ({ label: part.label, answers: part.ids.size, pages: part.urls.size })).sort((a, b) => b.answers - a.answers || a.label.localeCompare(b.label));
}

/** Bands of modeled demand per answer. */
export const DEMAND_BANDS = [
  { label: 'Under 100', below: 100 },
  { label: '100 to 999', below: 1000 },
  { label: '1,000 to 9,999', below: 10000 },
  { label: '10,000 or more', below: Infinity },
];
/** Answers per demand band, for each platform the scope draws. */
export function demandBands(platform) {
  return seriesOf(platform).map((id) => ({ id, counts: DEMAND_BANDS.map((band, at) => promptsOf(id).filter((prompt) => prompt.v < band.below && prompt.v >= (DEMAND_BANDS[at - 1]?.below ?? 0)).length) }));
}

/** Answers by the month the sample last recorded them, from the first to the last month with one. A month with none counts 0. */
export function lastSeenMonths(platform) {
  const months = [...new Set(promptsOf(platform).map((prompt) => prompt.l.slice(0, 7)))].sort();
  if (months.length === 0) return [];
  const [first, last] = [months[0], months.at(-1)];
  const labels = [];
  for (let [y, m] = first.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) labels.push(`${y}-${String(m).padStart(2, '0')}`);
  return labels.map((key) => ({ key, label: `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}`, series: seriesOf(platform).map((id) => ({ id, answers: promptsOf(id).filter((prompt) => prompt.l.startsWith(key)).length })) }));
}

/** Which source covers which platform. `tracked` is the project's own prompt tracking. */
export const COVERAGE = [
  { engine: 'AI Overview', sample: 'India and 93 more locations', gsc: 'Impressions, shared with AI Mode', bing: null, tracked: 'Yes' },
  { engine: 'AI Mode', sample: null, gsc: 'Impressions, shared with AI Overview', bing: null, tracked: 'Yes' },
  { engine: 'ChatGPT', sample: 'United States, English only', gsc: null, bing: null, tracked: 'Yes' },
  { engine: 'Gemini', sample: null, gsc: null, bing: null, tracked: 'Yes' },
  { engine: 'Perplexity', sample: null, gsc: null, bing: null, tracked: 'When enabled' },
  { engine: 'Copilot', sample: null, gsc: null, bing: 'Citations and sample queries', tracked: null },
];

/** Search Console, generative AI report (sample data until the backend reads it): impressions in AI Overviews and AI Mode. */
export const SEARCH_CONSOLE = { since: 'May 18, 2026', impressions: 41820, previous: 36410, countries: [['India', 0.61], ['United States', 0.14], ['United Arab Emirates', 0.07], ['United Kingdom', 0.05]], devices: [['Mobile', 0.68], ['Desktop', 0.3], ['Tablet', 0.02]] };
