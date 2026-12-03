/**
 * Data of the Site footprint page (route #/footprint): where AI answers cite the whole site, not only the tracked prompts.
 *
 * No DOM: Node can load this module, which is how fp-data.check.mjs tests it. The numbers come from fp-raw.js, a real
 * read of the DataForSEO LLM Mentions API for eventussecurity.com. Everything the page shows is derived here from the
 * answers of that sample, so a count and the rows behind it always agree. The Search Console and Bing figures at the
 * end are sample data until those reports are read by the backend.
 */
import { RAW } from './fp-raw.js';

export const SITE = RAW.site;
export const FETCHED = 'Dec 2, 2026';
/** Answers the sample saw again on or after this day count as live this month (30 days before the read). */
const RECENT_SINCE = '2026-11-02';

/** The two markets the sample covers. ChatGPT is United States and English only, a limit of the data source. */
export const MARKETS = {
  google: { id: 'google', engine: 'AI Overview', label: 'Google AI Overview', location: 'India', language: 'English', responses: RAW.coverage['India|en'].responses, why: 'Google AI Overview data is available for 94 locations. This workspace is read for India.' },
  chat_gpt: { id: 'chat_gpt', engine: 'ChatGPT', label: 'ChatGPT', location: 'United States', language: 'English', responses: RAW.coverage['United States|en'].responses, why: 'The data source holds ChatGPT answers for the United States in English only.' },
};
export const PLATFORM_IDS = Object.keys(MARKETS);

/** Domains the project tracks as competitors (Settings > Entities). */
const COMPETITOR_DOMAINS = RAW.competitors.map(([domain]) => domain).filter((domain) => domain !== SITE);

export const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');
export const isOwnDomain = (domain) => domain === SITE || domain.endsWith(`.${SITE}`);
export const ownerOf = (domain) => (isOwnDomain(domain) ? 'own' : COMPETITOR_DOMAINS.includes(domain.replace(/^www\./, '')) ? 'competitor' : 'third');
export function pathOf(url) {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}` || '/';
}

export const promptsOf = (platform) => RAW.prompts.filter((prompt) => prompt.p === platform);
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
      const page = pages.get(source.url) ?? { id: source.url, url: source.url, path: pathOf(source.url), title: source.title, answers: 0, volume: 0, first: prompt.f, last: prompt.l, ids: [] };
      page.answers += 1;
      page.volume += prompt.v;
      page.first = page.first < prompt.f ? page.first : prompt.f;
      page.last = page.last > prompt.l ? page.last : prompt.l;
      page.ids.push(prompt.id);
      pages.set(source.url, page);
    });
  });
  return [...pages.values()].sort((a, b) => b.answers - a.answers || b.volume - a.volume || a.path.localeCompare(b.path));
}

/** Pages of other sites cited in the same answers: the field a page of yours competes in. */
export function otherPages(platform) {
  const pages = new Map();
  promptsOf(platform).forEach((prompt) => {
    answerOf(prompt).sources
      .filter((source) => source.owner !== 'own')
      .forEach((source) => {
        const page = pages.get(source.url) ?? { id: source.url, url: source.url, path: pathOf(source.url), title: source.title, domain: source.domain, owner: source.owner, answers: 0, volume: 0, first: prompt.f, last: prompt.l, ids: [] };
        page.answers += 1;
        page.volume += prompt.v;
        page.ids.push(prompt.id);
        pages.set(source.url, page);
      });
  });
  return [...pages.values()].sort((a, b) => b.answers - a.answers || b.volume - a.volume || a.url.localeCompare(b.url));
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
  return [...domains.values()].sort((a, b) => b.answers - a.answers || b.volume - a.volume || a.domain.localeCompare(b.domain));
}

/** The six measures of the strip, for one market. */
export function summary(platform) {
  const prompts = promptsOf(platform);
  const pages = ownPages(platform);
  const top = new Set(pages.slice(0, 2).flatMap((page) => page.ids));
  const domains = coDomains(platform).filter((entry) => entry.owner !== 'own');
  return {
    answers: prompts.length,
    volume: prompts.reduce((sum, prompt) => sum + prompt.v, 0),
    pages: pages.length,
    topShare: prompts.length === 0 ? null : top.size / prompts.length,
    topPages: pages.slice(0, 2),
    domains: domains.length,
    recent: prompts.filter((prompt) => prompt.l >= RECENT_SINCE).length,
  };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Answers recorded per month, Aug 2025 to Nov 2026. The sample is not even from month to month, so read the direction over several months. */
export function monthly(platform) {
  return RAW.history[platform].map(([year, month, answers, volume]) => ({ label: `${MONTH_NAMES[month - 1]} ${year}`, short: MONTH_NAMES[month - 1], year, answers, volume }));
}

/** The tracked competitors, with the answers that cite each of them in the same market. */
export function competitors() {
  return RAW.competitors.map(([domain, answers, volume]) => ({ domain, answers, volume, owner: domain === SITE ? 'own' : 'competitor' }));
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
