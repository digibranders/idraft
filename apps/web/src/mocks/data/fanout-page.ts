import { EVENTUS_DEFINITION } from '../ai-prompt-definition';
import { EVENTUS_WORLD } from '../ai-prompt-world';
import { mockId } from '../mock-ids';
import { DAY_MS, ENGINE_CODES, observationIdOf, runInstants } from '../prompt-fixtures';
import type { EngineCode, Schemas } from '@/lib/api/types';

/**
 * The world of the Fan-out queries page mocks: one list of answers of the Eventus project (eventussecurity.com, a
 * managed security provider in India), asked of ChatGPT on Monday and Thursday at 02:00 UTC for the last 92 days, each with
 * the fan-out queries it issued and the pages it retrieved. Every response of the page's routes is derived from this
 * one list by the functions of ./fanout-page-reads.ts, so the tabs agree with each other. The texts are written for
 * the mock; nothing is copied from a capture. Only ChatGPT shows its searches (`exposes_fanout`).
 *
 * Built from the clock: a run is the same answer on every read, whatever window is read. Every other project has an
 * empty world, which the page shows as its empty state.
 */

export type DomainRole = Schemas['RetrievalRow']['domain_role'];

export interface WorldPrompt {
  id: string;
  text: string;
  country: string;
  branded: boolean;
  /** The topic terms tagged on the prompt. */
  termIds: string[];
}

export interface WorldPage {
  /** Its place in `PAGES`, from 0. */
  index: number;
  urlId: number;
  url: string;
  title: string;
  domain: string;
  role: DomainRole;
  entityId: string | null;
}

export interface WorldAnswer {
  id: string;
  promptId: string;
  /** When it was asked, in milliseconds. */
  at: number;
  /** The day it was asked, `YYYY-MM-DD`. */
  date: string;
  /** The queries stored, in the order issued. Shorter than `fanoutCount` for a truncated answer. */
  queries: string[];
  /** The queries the answer issued, before the 16 KB bound. */
  fanoutCount: number;
  truncated: boolean;
  /** The provider listed search results for it (an answer that searched). */
  listed: boolean;
  /** The pages stored as retrieved; empty for an answer collected before pages were stored. */
  retrieved: number[];
  /** The pages it cited: of `retrieved`, except for an answer whose pages were never stored. */
  cited: number[];
}

export interface World {
  prompts: readonly WorldPrompt[];
  answers: readonly WorldAnswer[];
  pages: readonly WorldPage[];
  /** The platforms a prompt is asked on, the one that shows its searches first. */
  engines: readonly EngineCode[];
}

/** The project's brand or a competitor, read by whole word in a query text. */
export interface Brand {
  entityId: string;
  name: string;
  role: 'own' | 'competitor';
  /** Names and aliases, lower case. */
  names: readonly string[];
}

const must = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`The fan-out world has no ${what}`);
  return value;
};

/** The queries ChatGPT is made to search for, spelled the way it writes them. */
export const QUERIES: readonly string[] = [
  'managed soc providers india',
  'what is a managed soc 24x7 monitoring',
  'soc as a service for banks india',
  'mdr vs mssp difference',
  'managed detection and response providers india',
  'Sentinelgate Cyber MDR review',
  'best mdr service for banks',
  'RBI cyber security framework soc requirements',
  'managed soc cost per month india',
  'ransomware incident response first hour checklist',
  'incident response firms india ransomware',
  'incident response retainer cost',
  'dfir retainer providers india',
  'CERT-In breach reporting timeline 6 hours',
  'red team vs penetration testing difference',
  'penetration testing companies india fintech',
  'CREST certified penetration testing',
  'Eventus Security managed soc',
  'Eventus Security reviews',
  'Aegisline Security MDR',
  'managed soc providers cooperative banks',
  'soc 24x7 monitoring sla',
  'mdr providers middle east india soc',
  'Vigilhawk MDR pricing',
  'siem vs soc as a service',
  'threat hunting in managed detection and response',
  'xdr and mdr together',
  'MITRE ATT&CK detection coverage soc',
  'managed security services providers india list',
  'iso 27001 managed security providers india',
  'build vs outsource soc bank',
  'managed soc contract questions to ask',
  'rbi cyber resilience urban cooperative banks',
  'incident response retainer worth it',
  'Eventus Security vs Sentinelgate Cyber',
  'managed soc providers uae banks',
  'penetration testing cost india',
  'soc maturity model for banks',
  'ransomware recovery services financial firms',
  'vendor shortlist mdr rfp checklist',
];

/** Queries ChatGPT only started to issue in the last 20 days: the ones the page calls new. */
const NEW_QUERIES: ReadonlySet<number> = new Set([20, 32, 37]);
const NEW_SINCE_DAYS = 20;

interface PageSpec {
  domain: string;
  role: DomainRole;
  /** The key of the competitor in the definition file. */
  entity?: string;
  path: string;
  title: string;
  /** How often an answer that retrieved it cited it, in percent. */
  cite: number;
}

const PAGES: readonly PageSpec[] = [
  {
    domain: 'eventussecurity.com',
    role: 'own',
    path: '/managed-soc',
    title: 'Managed SOC services for banks',
    cite: 60,
  },
  { domain: 'eventussecurity.com', role: 'own', path: '/mdr', title: 'Managed detection and response', cite: 45 },
  {
    domain: 'eventussecurity.com',
    role: 'own',
    path: '/resources/rbi-cyber-framework-soc',
    title: 'RBI cyber framework: what your SOC must cover',
    cite: 50,
  },
  {
    domain: 'eventussecurity.com',
    role: 'own',
    path: '/incident-response-retainer',
    title: 'Incident response retainer',
    cite: 0,
  },
  {
    domain: 'sentinelgate-cyber.com',
    role: 'competitor',
    entity: 'sentinelgate',
    path: '/mdr/pricing',
    title: 'Sentinelgate MDR pricing and plans',
    cite: 40,
  },
  {
    domain: 'sentinelgate-cyber.com',
    role: 'competitor',
    entity: 'sentinelgate',
    path: '/case-studies/bank',
    title: 'Sentinelgate: a bank cuts alert noise',
    cite: 20,
  },
  {
    domain: 'aegisline-sec.com',
    role: 'competitor',
    entity: 'aegisline',
    path: '/managed-soc',
    title: 'Aegisline managed SOC',
    cite: 30,
  },
  {
    domain: 'aegisline-sec.com',
    role: 'competitor',
    entity: 'aegisline',
    path: '/blog/mdr-vs-mssp',
    title: 'MDR vs MSSP explained by Aegisline',
    cite: 35,
  },
  {
    domain: 'vigilhawk-mdr.com',
    role: 'competitor',
    entity: 'vigilhawk',
    path: '/services',
    title: 'Vigilhawk MDR services',
    cite: 25,
  },
  {
    domain: 'cyberanalystweekly.com',
    role: 'third_party',
    path: '/guides/managed-soc-india',
    title: 'Managed SOC providers in India: a buyer guide',
    cite: 55,
  },
  {
    domain: 'cyberanalystweekly.com',
    role: 'third_party',
    path: '/guides/mdr-vs-mssp',
    title: 'MDR vs MSSP: what changes for a CISO',
    cite: 50,
  },
  {
    domain: 'secopsjournal.com',
    role: 'third_party',
    path: '/ir-retainers',
    title: 'Incident response retainers, priced',
    cite: 45,
  },
  {
    domain: 'secopsjournal.com',
    role: 'third_party',
    path: '/ransomware-first-hour',
    title: 'The first hour of a ransomware attack',
    cite: 50,
  },
  {
    domain: 'gulfsecuritydigest.com',
    role: 'third_party',
    path: '/uae-banks-soc',
    title: 'How UAE banks buy a managed SOC',
    cite: 40,
  },
  {
    domain: 'indiatechsecurity.in',
    role: 'third_party',
    path: '/pentest-fintech',
    title: 'Penetration testing vendors for Indian fintech',
    cite: 45,
  },
  {
    domain: 'indiatechsecurity.in',
    role: 'third_party',
    path: '/rbi-soc-checklist',
    title: 'An RBI SOC checklist for cooperative banks',
    cite: 35,
  },
  {
    domain: 'peersecurityreviews.com',
    role: 'third_party',
    path: '/managed-soc-reviews',
    title: 'Managed SOC reviews from security teams',
    cite: 30,
  },
  {
    domain: 'softwarecompareindia.com',
    role: 'third_party',
    path: '/mdr',
    title: 'Compare MDR providers in India',
    cite: 40,
  },
  { domain: 'reddit.com', role: 'third_party', path: '/r/netsec/comments/mdr_or_mssp', title: 'MDR or MSSP?', cite: 0 },
  {
    domain: 'reddit.com',
    role: 'third_party',
    path: '/r/cybersecurity/comments/pentest_cost',
    title: 'What did your pentest cost?',
    cite: 0,
  },
  {
    domain: 'rbi.org.in',
    role: 'third_party',
    path: '/Scripts/NotificationUser.aspx',
    title: 'Cyber security framework in banks',
    cite: 0,
  },
  {
    domain: 'rbi.org.in',
    role: 'third_party',
    path: '/Scripts/PressReleases.aspx',
    title: 'Press release on cyber resilience',
    cite: 0,
  },
  {
    domain: 'cert-in.org.in',
    role: 'third_party',
    path: '/guidelines/incident-reporting',
    title: 'Directions on incident reporting',
    cite: 60,
  },
  { domain: 'mitre.org', role: 'third_party', path: '/attack/techniques', title: 'ATT&CK techniques', cite: 0 },
  { domain: 'mitre.org', role: 'third_party', path: '/attack/software', title: 'ATT&CK software', cite: 0 },
  {
    domain: 'nist.gov',
    role: 'third_party',
    path: '/incident-response-guide',
    title: 'Computer security incident handling guide',
    cite: 20,
  },
  {
    domain: 'wikipedia.org',
    role: 'third_party',
    path: '/wiki/Managed_security_service',
    title: 'Managed security service',
    cite: 30,
  },
  { domain: 'iso.org', role: 'third_party', path: '/isoiec-27001', title: 'ISO/IEC 27001', cite: 30 },
  {
    domain: 'cloudsecurityalliance.org',
    role: 'third_party',
    path: '/guidance/cloud-controls',
    title: 'Cloud controls guidance',
    cite: 20,
  },
  {
    domain: 'gulfsecuritydigest.com',
    role: 'third_party',
    path: '/ir-in-the-gulf',
    title: 'Incident response in the Gulf',
    cite: 30,
  },
];

type Searches = 'usual' | 'rare' | 'never';

interface PromptSpec {
  /** The key in the definition file. */
  key: string;
  /** `usual`: most answers search. `rare`: only the newest run did. `never`: ChatGPT answers from memory. */
  searches: Searches;
  /** The queries the prompt's answers issue, in order; the first two come every time. Indices of `QUERIES`. */
  queries: readonly number[];
  /** The pages its answers retrieve; the first two every time. Indices of `PAGES`. */
  pages: readonly number[];
}

const SPECS: readonly PromptSpec[] = [
  { key: 'p01', searches: 'usual', queries: [1, 21, 2, 7, 0], pages: [9, 16, 26, 0, 13] },
  { key: 'p04', searches: 'usual', queries: [3, 4, 26, 28, 24], pages: [10, 7, 17, 18, 26] },
  { key: 'p07', searches: 'usual', queries: [0, 2, 20, 28, 17, 5, 19, 22, 35], pages: [9, 17, 0, 6, 4, 16, 14] },
  { key: 'p11', searches: 'usual', queries: [25, 27, 26, 3], pages: [24, 23, 10, 8] },
  { key: 'p14', searches: 'usual', queries: [9, 13, 38, 10], pages: [12, 22, 25, 11, 29] },
  { key: 'p17', searches: 'usual', queries: [11, 33, 12, 10], pages: [11, 29, 25, 3, 12] },
  { key: 'p23', searches: 'usual', queries: [14, 16, 15, 36], pages: [14, 19, 26, 1] },
  { key: 'p26', searches: 'usual', queries: [15, 16, 36, 28, 17], pages: [14, 19, 17, 1, 9] },
  { key: 'p40', searches: 'usual', queries: [7, 32, 20, 37, 2, 17], pages: [20, 21, 15, 2, 0, 9, 27] },
  { key: 'p49', searches: 'never', queries: [29], pages: [27] },
  { key: 'p59', searches: 'rare', queries: [8, 0, 31, 30, 39], pages: [9, 16, 4, 17, 18] },
  { key: 'p66', searches: 'usual', queries: [17, 18, 34, 19, 23, 5], pages: [0, 1, 4, 6, 9, 16, 8, 3] },
];

/** The prompt whose second newest answer is the truncated one: ChatGPT issued 3 more queries than were stored. */
const TRUNCATED_PROMPT = 'p14';
const TRUNCATED_RUN = 1;
const TRUNCATED_EXTRA = 3;
/** Answers older than this had no retrieved page stored: the backfill has not reached them. */
const STORED_SINCE_DAYS = 24;
/** The answers are asked of ChatGPT; `ENGINE_CODES` numbers the engine of an observation id. */
const ENGINE = 'chatgpt_web' as const;
/** The number of the first prompt of the project's definition file (`PROFILE_FIRST_PROMPT` of the prompt fixtures). */
const FIRST_PROMPT = 25;

const HASH_START = 0x811c9dc5;
const HASH_PRIME = 0x01000193;
function hashOf(text: string): number {
  let hash = HASH_START;
  for (let place = 0; place < text.length; place += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(place), HASH_PRIME);
  }
  return hash >>> 0;
}
const bitOf = (hash: number, place: number): boolean => ((hash >>> place) & 1) === 1;

/** The items a run keeps: the first two always, each later one by a bit of the run's hash. */
const kept = <T>(items: readonly T[], hash: number): T[] => items.filter((_, place) => place < 2 || bitOf(hash, place));

export const isoDateOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** The brand and its competitors the page names, from the project's definition file. */
export const BRANDS: readonly Brand[] = [EVENTUS_DEFINITION.brand, ...EVENTUS_DEFINITION.competitors].map(
  (party, place): Brand => ({
    entityId: EVENTUS_WORLD.entityIdOf(party.key),
    name: party.name,
    role: place === 0 ? 'own' : 'competitor',
    names: [...new Set([party.name, ...party.aliases].map((name) => name.toLowerCase()))],
  }),
);

const PAGE_FIRST_URL_ID = 7001;
const WORLD_PAGES: readonly WorldPage[] = PAGES.map((spec, index): WorldPage => ({
  index,
  urlId: PAGE_FIRST_URL_ID + index,
  url: `https://${spec.domain}${spec.path}`,
  title: spec.title,
  domain: spec.domain,
  role: spec.role,
  entityId: spec.entity === undefined ? null : EVENTUS_WORLD.entityIdOf(spec.entity),
}));

const promptsOfDefinition: readonly WorldPrompt[] = SPECS.map((spec): WorldPrompt => {
  const place = EVENTUS_DEFINITION.prompts.findIndex((prompt) => prompt.key === spec.key);
  const prompt = must(EVENTUS_DEFINITION.prompts[place], `prompt ${spec.key}`);
  return {
    id: mockId('prompt', FIRST_PROMPT + place),
    text: prompt.text,
    country: prompt.country,
    branded: prompt.branded,
    termIds: prompt.topics.map((slug) => EVENTUS_WORLD.termIdOf(slug)).sort(),
  };
});

/** The answer of one prompt at one run: the same on every read. */
function answerOf(
  spec: PromptSpec,
  prompt: WorldPrompt,
  place: number,
  at: number,
  runIndex: number,
  now: number,
): WorldAnswer {
  const hash = hashOf(`${spec.key}|${String(at)}`);
  const truncated = spec.key === TRUNCATED_PROMPT && runIndex === TRUNCATED_RUN;
  const searched =
    truncated || (spec.searches === 'usual' ? hash % 5 !== 0 : spec.searches === 'rare' ? runIndex === 0 : false);
  const base = {
    id: observationIdOf(Math.floor(at / DAY_MS), place, ENGINE_CODES.indexOf(ENGINE)),
    promptId: prompt.id,
  };
  if (!searched) {
    return {
      ...base,
      at,
      date: isoDateOf(at),
      queries: [],
      fanoutCount: 0,
      truncated: false,
      listed: false,
      retrieved: [],
      cited: [],
    };
  }
  const fresh = at >= now - NEW_SINCE_DAYS * DAY_MS;
  const issued = kept(
    spec.queries.filter((query) => fresh || !NEW_QUERIES.has(query)),
    hash,
  );
  const stored = truncated ? issued.slice(0, Math.max(1, issued.length - 1)) : issued;
  const retrieval = kept(spec.pages, hash >>> 3);
  const citedPages = retrieval.filter(
    (page) => hashOf(`${String(hash)}|${String(page)}`) % 100 < must(PAGES[page], 'page').cite,
  );
  const isStored = at >= now - STORED_SINCE_DAYS * DAY_MS;
  return {
    ...base,
    at,
    date: isoDateOf(at),
    queries: stored.map((query) => must(QUERIES[query], 'query')),
    fanoutCount: issued.length + (truncated ? TRUNCATED_EXTRA : 0),
    truncated,
    listed: true,
    retrieved: isStored ? retrieval : [],
    cited: citedPages,
  };
}

const EMPTY_WORLD: World = { prompts: [], answers: [], pages: [], engines: [ENGINE, 'gemini_web'] };
const worlds = new Map<number, World>();

/**
 * The world of a project at a time. The project of the definition file has one answer per prompt and run; any other
 * project has no answer at all.
 */
export function fanoutWorldOf(projectId: string, now: number): World {
  if (projectId !== EVENTUS_WORLD.projectId) return EMPTY_WORLD;
  const key = Math.floor(now / DAY_MS);
  const found = worlds.get(key);
  if (found !== undefined) return found;
  const answers = runInstants(now).flatMap((at, runIndex) =>
    SPECS.map((spec, place) => answerOf(spec, must(promptsOfDefinition[place], 'prompt'), place, at, runIndex, now)),
  );
  const world: World = {
    prompts: promptsOfDefinition,
    answers: answers.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)),
    pages: WORLD_PAGES,
    engines: EVENTUS_DEFINITION.engines.map((engine) => engine.engine_code),
  };
  worlds.set(key, world);
  return world;
}
