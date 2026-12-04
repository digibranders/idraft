/**
 * Data of the Fan-out queries page (fo.js). A fan-out query is a search a platform runs to build an answer.
 *
 * The project is Eventus Security (eventussecurity.com), as on the other preview pages.
 *
 * Real: the prompts' fan-out queries and the pages, your own among them. fo-raw.js holds one answer per prompt and
 * platform, read through DataForSEO (ChatGPT from its app; Gemini through its API, because the Gemini app does not show
 * its searches). ChatGPT lists every page it retrieved and which of them it cites; the Gemini API lists only the pages
 * it cites.
 *
 * Sample: the eight weekly runs, which replay that one capture with a seeded generator (a run drops a search or a page
 * now and then, and some searches first appear in a later run), and the Google figures (rank, volume) of a check that
 * does not exist yet. The page says so where it shows them.
 *
 * Every figure the page shows is counted from the `ANSWERS` list below, the way the app would count it from stored
 * answers. No DOM: Node can load this module, which is how fo-data.check.mjs tests it.
 */
import { seeded } from './prompts-data.js';
import { RAW } from './fo-raw.js';

export const OWN = 'Eventus Security';
export const OWN_DOMAIN = 'eventussecurity.com';
/** The eight weekly runs (Mondays), the last one in the week of the capture. */
export const WEEKS = ['Oct 12', 'Oct 19', 'Oct 26', 'Nov 2', 'Nov 9', 'Nov 16', 'Nov 23', 'Nov 30'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const [fetchedYear, fetchedMonth, fetchedDay] = RAW.fetched.split('-').map(Number);
/** The capture behind the page: when the prompts were asked and which models answered. */
export const CAPTURE = { fetched: `${MONTHS[fetchedMonth - 1]} ${fetchedDay}, ${fetchedYear}`, models: RAW.models };

export const PLATFORMS = [
  { id: 'chatgpt', label: 'ChatGPT', logo: 'ChatGPT', token: 'chart-1', read: 'ChatGPT app' },
  { id: 'gemini', label: 'Gemini', logo: 'Gemini', token: 'chart-2', read: 'Gemini API', api: true },
];
export const PLATFORM_IDS = PLATFORMS.map((platform) => platform.id);
export const platformOf = (id) => PLATFORMS.find((platform) => platform.id === id);
/** Platforms the project asks that do not show the searches they run: not shown is not the same as none. */
export const NOT_SHOWN = [
  { label: 'Google AI Mode', logo: 'AI Mode' },
  { label: 'Google AI Overview', logo: 'AI Overview' },
];
/** The period is the last four weekly runs; the four before it say what is new. */
export const PERIOD_START = 4;
const inPeriod = (week) => week >= PERIOD_START;

const wordsOf = (text) => text.toLowerCase().match(/[a-z0-9$-]+/g) ?? [];

/** A stable number from a text, for the seeds. */
function hash(text) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  return value >>> 0;
}

// -------------------------------------------------------------------------------------------------
// The pages: whose they are

const TYPE_LABEL = { own: 'Your site', competitor: 'Competitor', review: 'Review site', publisher: 'Publisher', community: 'Community', other: 'Other' };
export const typeLabel = (type) => TYPE_LABEL[type];

/** The competitors the project tracks, each in the color it has on every chart. */
const COMPETITORS = [
  { name: 'CyberNX', domain: 'cybernx.com', token: 'chart-2' },
  { name: 'Wipro', domain: 'wipro.com', token: 'chart-3' },
  { name: 'SISA', domain: 'sisa.ai', token: 'chart-4' },
  { name: 'Inspira Enterprise', domain: 'inspiraenterprise.com', token: 'chart-5' },
  { name: 'CrowdStrike', domain: 'crowdstrike.com', token: 'chart-6' },
];
/** Domain types of the sites the answers bring back. A competitor is a tracked competitor, not every vendor; regulators and other vendors are Other. */
const DOMAIN_TYPES = {
  review: ['gartner.com', 'g2.com', 'clutch.co', 'peerspot.com', 'trustradius.com', 'goodfirms.co', 'incidentresponsefirms.com', 'msspproviders.io', 'techvendorindex.com', 'top-red-teaming-services.com'],
  publisher: ['cybersecuritynews.com', 'indiatimes.com', 'zawya.com', 'cybersecuritymea.com', 'globenewswire.com', 'malware.news', 'techtarget.com', 'darkreading.com', 'csoonline.com', 'securityweek.com', 'thehackernews.com', 'mordorintelligence.com', 'kenresearch.com'],
  community: ['reddit.com', 'quora.com', 'youtube.com', 'linkedin.com', 'medium.com', 'scribd.com', 'github.io', 'x.com'],
};
const TYPED = [[OWN_DOMAIN, 'own'], ...COMPETITORS.map((competitor) => [competitor.domain, 'competitor']), ...Object.entries(DOMAIN_TYPES).flatMap(([type, domains]) => domains.map((domain) => [domain, type]))];
const typeCache = new Map();
/** The domain type of a host. A subdomain takes its parent's: mail.eventussecurity.com is your site. */
export function typeOf(domain) {
  if (!typeCache.has(domain)) typeCache.set(domain, TYPED.find(([parent]) => domain === parent || domain.endsWith(`.${parent}`))?.[1] ?? 'other');
  return typeCache.get(domain);
}

const BRANDS = [{ name: OWN, domain: OWN_DOMAIN, own: true, token: 'chart-1' }, ...COMPETITORS.map((competitor) => ({ name: competitor.name, domain: competitor.domain, own: false, token: competitor.token }))];
/** The brands a search names, by the first word of the brand ("inspira" for Inspira Enterprise), as a whole word. */
export const brandsIn = (text) => BRANDS.filter((brand) => wordsOf(text).includes(brand.name.split(' ')[0].toLowerCase()));

export const hostOf = (url) => url.replace(/^https?:\/\//, '').split('/')[0];
export const pathOf = (url) => url.replace(/^https?:\/\/[^/]+/, '') || '/';

// -------------------------------------------------------------------------------------------------
// The fan-out queries, each wording once, and the answers that issued them

const QUERY_ID = new Map();
const QUERIES = [];
/** The id of a wording. Lower case and extra spaces do not make a new one; the first spelling seen is the one shown. */
function queryId(text, pages) {
  const key = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!QUERY_ID.has(key)) {
    QUERY_ID.set(key, `q${QUERIES.length + 1}`);
    QUERIES.push({ id: `q${QUERIES.length + 1}`, text: text.replace(/\s+/g, ' ').trim(), pages });
  }
  return QUERY_ID.get(key);
}
export const queryOf = (id) => QUERIES[Number(id.slice(1)) - 1];
/** The prompts the capture asked: the page is about these. */
const CAPTURED = Object.entries(RAW.prompts).map(([id, entry]) => ({ id, text: entry.text, topic: entry.topic, seed: hash(id) }));
export const PROMPT_BY_ID = new Map(CAPTURED.map((prompt) => [prompt.id, prompt]));

// Sample: how the eight weekly runs replay the one captured answer
/** A prompt that searched when captured searches in most runs, not in all. */
const SEARCHES_AGAIN = 0.93;
const KEEPS_QUERY = 0.85;
const KEEPS_PAGE = 0.88;
/** The run a wording first appears in: most were there from the first run, about one in eight is new in the period. */
function firstRunOf(text) {
  const roll = hash(text.toLowerCase()) % 100;
  return roll < 80 ? 0 : 1 + (roll % 7);
}

/**
 * One answer per prompt, platform and weekly run: `{ prompt, platform, week, queries: [id], pages: [{ url, cited }] }`.
 * An answer that showed no fan-out query has no queries and no pages.
 */
export const ANSWERS = [];
CAPTURED.forEach((prompt) => {
  PLATFORMS.forEach((platform, platformIndex) => {
    const real = RAW.prompts[prompt.id][platform.id];
    // A doubled slash in a path is the same page
    const pages = real.p.map(([url, cited]) => [url.replace(/(?<!:)\/{2,}/g, '/'), cited]).filter(([url], index, list) => list.findIndex(([other]) => other === url) === index);
    const urls = pages.map(([url]) => url);
    WEEKS.forEach((_, week) => {
      const random = seeded(prompt.seed * 31 + week * 7 + platformIndex * 1009);
      const answer = { prompt: prompt.id, platform: platform.id, week, queries: [], pages: [] };
      ANSWERS.push(answer);
      // A prompt captured without a fan-out query shows none in any run
      if (real.q.length === 0 || random() >= SEARCHES_AGAIN) return;
      const kept = real.q.filter((text) => firstRunOf(text) <= week && random() < KEEPS_QUERY);
      answer.queries = [...new Set((kept.length > 0 ? kept : real.q.slice(0, 1)).map((text) => queryId(text, urls)))];
      answer.pages = pages.filter(() => random() < KEEPS_PAGE).map(([url, cited]) => ({ url, cited: cited === 1 }));
    });
  });
});

// -------------------------------------------------------------------------------------------------
// The wording of a search: what it adds to the prompt, what it is after

const STOP_WORDS = new Set('what is the a an for which would you recommend should use or to in of look does do how when with that it are be i my we our way from their its on and can worth vs'.split(' '));
/** Plural and singular are one word here: "startups" in a prompt is not added by "startup" in the search. */
const stem = (word) => word.replace(/s$/, '');
/** The words a search holds that none of its prompts do. */
function addedTo(text, promptTexts) {
  const asked = new Set(promptTexts.flatMap(wordsOf).map(stem));
  return [...new Set(wordsOf(text))].filter((word) => word.length > 1 && !STOP_WORDS.has(word) && !asked.has(stem(word)));
}

/** Intent by rule, in the glossary's words. */
export function intentOf(text) {
  const words = new Set(wordsOf(text));
  const has = (...list) => list.some((word) => words.has(word));
  if (has('pricing', 'price', 'cost', 'costs', 'cheapest', 'quote', 'fees')) return 'Transactional';
  if (has('best', 'vs', 'comparison', 'compare', 'reviews', 'alternatives', 'top', 'providers', 'vendors', 'companies', 'firms')) return 'Commercial';
  if (brandsIn(text).length > 0 && words.size <= 3) return 'Navigational';
  return 'Informational';
}

// -------------------------------------------------------------------------------------------------
// Google, for the same search (sample data of a check that is not built yet)

const VOLUMES = [20, 30, 50, 70, 90, 110, 140, 170, 210, 260, 320, 390, 480, 590, 720, 880, 1000, 1300, 1600, 1900, 2400, 2900, 3600];

/** Where your site ranks on Google for the search, its volume and whether the project tracks it as a keyword. */
export function googleOf(query) {
  const random = seeded(hash(query.text) + 5);
  const retrieved = query.pages.some((url) => typeOf(hostOf(url)) === 'own');
  const roll = random();
  // A search that brings your site back tends to be one you rank for
  const rank = retrieved ? 1 + Math.floor(random() * 12) : roll < 0.16 ? 4 + Math.floor(random() * 7) : roll < 0.5 ? 11 + Math.floor(random() * 20) : roll < 0.82 ? 31 + Math.floor(random() * 70) : null;
  const top = query.pages.filter((url) => typeOf(hostOf(url)) !== 'own').slice(0, 3).map(hostOf);
  return { rank, volume: VOLUMES[Math.floor(random() ** 1.6 * VOLUMES.length)], tracked: random() < 0.2, top: [...new Set(top)] };
}

// -------------------------------------------------------------------------------------------------
// Reads: everything the page shows is counted here from the answers

const scopeOf = (platform) => (platform === 'all' ? ANSWERS : ANSWERS.filter((answer) => answer.platform === platform));
const cache = new Map();
const memo = (key, build) => {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key);
};
const ownIn = (answer) => answer.pages.filter((page) => typeOf(hostOf(page.url)) === 'own');

/** The measures of the strip and the weekly lines, for one platform or for all. */
export function summaryOf(platform) {
  return memo(`summary:${platform}`, () => {
    const all = scopeOf(platform);
    const now = all.filter((answer) => inPeriod(answer.week));
    const searched = now.filter((answer) => answer.queries.length > 0);
    const issued = searched.reduce((sum, answer) => sum + answer.queries.length, 0);
    const rows = queryRows(platform);
    const weekly = WEEKS.map((_, week) => {
      const run = all.filter((answer) => answer.week === week);
      const ran = run.filter((answer) => answer.queries.length > 0);
      return { answers: run.length, searched: ran.length, perAnswer: ran.length === 0 ? null : ran.reduce((sum, answer) => sum + answer.queries.length, 0) / ran.length };
    });
    return {
      answers: now.length,
      searched: searched.length,
      perAnswer: searched.length === 0 ? null : issued / searched.length,
      most: Math.max(0, ...searched.map((answer) => answer.queries.length)),
      distinct: rows.length,
      fresh: rows.filter((row) => row.isNew).length,
      ownRetrieved: searched.filter((answer) => ownIn(answer).length > 0).length,
      ownCited: searched.filter((answer) => ownIn(answer).some((page) => page.cited)).length,
      neverSearched: new Set(now.map((answer) => answer.prompt)).size - new Set(searched.map((answer) => answer.prompt)).size,
      weekly,
    };
  });
}

/** How many answers ran 0, 1, 2 ... searches; the last bin holds that many or more. */
export const HISTOGRAM_BINS = ['No search', '1', '2', '3', '4', '5', '6 or more'];
export function histogramOf(platform) {
  const bins = HISTOGRAM_BINS.map(() => 0);
  scopeOf(platform)
    .filter((answer) => inPeriod(answer.week))
    .forEach((answer) => (bins[Math.min(answer.queries.length, bins.length - 1)] += 1));
  return bins;
}

/** One row per fan-out query issued in the period. */
export function queryRows(platform) {
  return memo(`queries:${platform}`, () => {
    const byQuery = new Map();
    scopeOf(platform).forEach((answer) =>
      answer.queries.forEach((id) => {
        if (!byQuery.has(id)) byQuery.set(id, []);
        byQuery.get(id).push(answer);
      }),
    );
    const rows = [];
    byQuery.forEach((answers, id) => {
      const now = answers.filter((answer) => inPeriod(answer.week));
      if (now.length === 0) return;
      const query = queryOf(id);
      const prompts = [...new Set(now.map((answer) => answer.prompt))];
      const weeks = answers.map((answer) => answer.week);
      const retrieved = new Map();
      now.forEach((answer) =>
        answer.pages.forEach((page) => {
          const entry = retrieved.get(page.url) ?? { url: page.url, domain: hostOf(page.url), type: typeOf(hostOf(page.url)), retrieved: 0, cited: 0 };
          entry.retrieved += 1;
          if (page.cited) entry.cited += 1;
          retrieved.set(page.url, entry);
        }),
      );
      const pages = [...retrieved.values()].sort((a, b) => b.retrieved - a.retrieved || a.url.localeCompare(b.url));
      const domains = new Map();
      pages.forEach((page) => domains.set(page.domain, (domains.get(page.domain) ?? 0) + page.retrieved));
      const ownRetrieved = now.filter((answer) => ownIn(answer).length > 0).length;
      const ownCited = now.filter((answer) => ownIn(answer).some((page) => page.cited)).length;
      // The answers of its prompts that ran a search: how often the prompts lead to this search when they search at all
      const chances = scopeOf(platform).filter((answer) => inPeriod(answer.week) && answer.queries.length > 0 && prompts.includes(answer.prompt)).length;
      rows.push({
        id,
        text: query.text,
        platforms: PLATFORM_IDS.filter((entry) => now.some((answer) => answer.platform === entry)),
        answers: now.length,
        prompts,
        weekly: WEEKS.map((_, week) => answers.filter((answer) => answer.week === week).length),
        first: Math.min(...weeks),
        last: Math.max(...weeks),
        isNew: Math.min(...weeks) >= PERIOD_START,
        added: addedTo(query.text, prompts.map((prompt) => PROMPT_BY_ID.get(prompt).text)),
        intent: intentOf(query.text),
        brands: brandsIn(query.text),
        words: wordsOf(query.text).length,
        stability: chances === 0 ? null : now.length / chances,
        own: ownCited > 0 ? 'cited' : ownRetrieved > 0 ? 'retrieved' : 'none',
        ownRetrieved,
        ownCited,
        pages,
        domains: [...domains.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([domain, count]) => ({ domain, type: typeOf(domain), answers: count })),
        google: googleOf(query),
      });
    });
    return rows.sort((a, b) => b.answers - a.answers || a.text.localeCompare(b.text));
  });
}

/** The prompts behind one fan-out query and the searches issued in the same answers. */
export function queryDetail(id, platform) {
  const now = scopeOf(platform).filter((answer) => inPeriod(answer.week) && answer.queries.includes(id));
  const prompts = new Map();
  const beside = new Map();
  now.forEach((answer) => {
    prompts.set(answer.prompt, (prompts.get(answer.prompt) ?? 0) + 1);
    answer.queries.filter((other) => other !== id).forEach((other) => beside.set(other, (beside.get(other) ?? 0) + 1));
  });
  const ranked = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    prompts: ranked(prompts).map(([prompt, answers]) => ({ id: prompt, text: PROMPT_BY_ID.get(prompt).text, answers })),
    beside: ranked(beside).map(([other, answers]) => ({ id: other, text: queryOf(other).text, answers })),
    weeklyByPlatform: PLATFORMS.filter((entry) => platform === 'all' || platform === entry.id).map((entry) => ({
      platform: entry,
      values: WEEKS.map((_, week) => ANSWERS.filter((answer) => answer.platform === entry.id && answer.week === week && answer.queries.includes(id)).length),
    })),
  };
}

/** One row per prompt asked in the period: how it fans out. */
export function promptRows(platform) {
  return memo(`prompts:${platform}`, () => {
    const byPrompt = new Map();
    scopeOf(platform)
      .filter((answer) => inPeriod(answer.week))
      .forEach((answer) => {
        if (!byPrompt.has(answer.prompt)) byPrompt.set(answer.prompt, []);
        byPrompt.get(answer.prompt).push(answer);
      });
    return [...byPrompt.entries()].map(([id, answers]) => {
      const prompt = PROMPT_BY_ID.get(id);
      const searched = answers.filter((answer) => answer.queries.length > 0);
      const counts = new Map();
      searched.forEach((answer) => answer.queries.forEach((query) => counts.set(query, (counts.get(query) ?? 0) + 1)));
      const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || queryOf(a[0]).text.localeCompare(queryOf(b[0]).text));
      const issued = searched.reduce((sum, answer) => sum + answer.queries.length, 0);
      // The platforms word their searches differently, so a search is held against the answers of the platforms that ran it
      const everyRun = ([query, count]) => {
        const platforms = new Set(searched.filter((answer) => answer.queries.includes(query)).map((answer) => answer.platform));
        return count === searched.filter((answer) => platforms.has(answer.platform)).length;
      };
      return {
        id,
        text: prompt.text,
        group: prompt.topic,
        answers: answers.length,
        searched: searched.length,
        perAnswer: searched.length === 0 ? null : issued / searched.length,
        distinct: counts.size,
        // The share of its searches that every searching answer ran: 100% means it fans out the same way each time
        steady: counts.size === 0 ? null : ranked.filter(everyRun).length / counts.size,
        top: ranked.length === 0 ? null : { id: ranked[0][0], text: queryOf(ranked[0][0]).text, answers: ranked[0][1] },
        queries: ranked.map(([query, count]) => ({ id: query, text: queryOf(query).text, answers: count, byPlatform: Object.fromEntries(PLATFORM_IDS.map((entry) => [entry, searched.filter((answer) => answer.platform === entry && answer.queries.includes(query)).length])) })),
      };
    });
  });
}

/** What each run of a prompt searched, the latest run first. */
export function promptRuns(id, platform) {
  return WEEKS.map((label, week) => ({ label, week }))
    .filter((run) => inPeriod(run.week))
    .reverse()
    .map((run) => ({
      ...run,
      answers: scopeOf(platform)
        .filter((answer) => answer.prompt === id && answer.week === run.week)
        .map((answer) => ({ platform: platformOf(answer.platform), queries: answer.queries.map((query) => queryOf(query).text) })),
    }));
}

/** The pages (or their domains) the searches brought back in the period, with how often an answer went on to cite them. */
export function pageRows(platform, level) {
  return memo(`pages:${platform}:${level}`, () => {
    const rows = new Map();
    scopeOf(platform)
      .filter((answer) => inPeriod(answer.week))
      .forEach((answer) => {
        const seen = new Map();
        answer.pages.forEach((page) => {
          const key = level === 'domain' ? hostOf(page.url) : page.url;
          seen.set(key, (seen.get(key) ?? false) || page.cited);
        });
        seen.forEach((cited, key) => {
          const domain = level === 'domain' ? key : hostOf(key);
          const row = rows.get(key) ?? { id: key, url: level === 'domain' ? null : key, domain, type: typeOf(domain), retrieved: 0, cited: 0, queries: new Set(), platforms: new Set() };
          row.retrieved += 1;
          if (cited) row.cited += 1;
          answer.queries.forEach((query) => row.queries.add(query));
          row.platforms.add(answer.platform);
          rows.set(key, row);
        });
      });
    return [...rows.values()].map((row) => ({ ...row, queries: row.queries.size, platforms: PLATFORM_IDS.filter((entry) => row.platforms.has(entry)) })).sort((a, b) => b.retrieved - a.retrieved || a.id.localeCompare(b.id));
  });
}

/** How many of the period's fan-out queries add each listed word to their prompts. */
export function addedWords(platform) {
  const rows = queryRows(platform);
  const counts = new Map();
  rows.forEach((row) => row.added.forEach((word) => counts.set(word, (counts.get(word) ?? 0) + 1)));
  return [...counts].map(([word, queries]) => ({ word, queries, of: rows.length })).sort((a, b) => b.queries - a.queries || a.word.localeCompare(b.word));
}

/** How many of the period's fan-out queries name each tracked brand, the most named first. Yours is always listed. */
export function brandRows(platform) {
  const rows = queryRows(platform);
  return BRANDS.map((brand) => ({ name: brand.name, own: brand.own, token: brand.token, queries: rows.filter((row) => row.brands.some((named) => named.name === brand.name)).length, of: rows.length }))
    .filter((brand) => brand.own || brand.queries > 0)
    .sort((a, b) => b.queries - a.queries || a.name.localeCompare(b.name));
}

/** The intents of the period's fan-out queries, the most common first. */
export function intents(platform) {
  const rows = queryRows(platform);
  const counts = new Map();
  rows.forEach((row) => counts.set(row.intent, (counts.get(row.intent) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([intent, queries]) => ({ intent, queries, of: rows.length }));
}
