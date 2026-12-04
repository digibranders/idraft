import { BRANDS, type World, type WorldAnswer, type WorldPage } from './fanout-page';
import { shiftIsoDate } from '../serp-views';
import type { EngineCode, Schemas } from '@/lib/api/types';

/**
 * The responses of the Fan-out queries page routes, derived from the one list of answers of ./fanout-page.ts by small
 * functions, so a count in one tab is the sum of the rows of another. Pure: answers and a scope in, schema types out.
 * The handlers (../handlers/fanout.ts and the fan-out branch of ../handlers/ai-overview.ts) read the request and page
 * the rows.
 */

type Row = Schemas['FanoutQueryRow'];
type Meta = Schemas['FanoutMeta'];
type Role = Schemas['RetrievalRow']['domain_role'];
type OwnState = NonNullable<Row['own_state']>;

/** The answers a read counts: the window and the prompts it names. */
export interface ReadScope {
  from: string;
  to: string;
  /** One prompt, whether it is branded or not. */
  promptId: string | null;
  /** The topic terms a prompt must carry one of. */
  termIds: ReadonlySet<string> | null;
  country: string | null;
  includeBranded: boolean;
}

/** Who answers the request: the platforms of it, split as the API does. */
export interface Platforms {
  engineCodes: EngineCode[];
  enginesWithout: EngineCode[];
  timezone: string;
}

const STOP_WORDS: ReadonlySet<string> = new Set(
  'a an and are as at be best by can do does for from how in is it of on or the to vs what which with you your'.split(
    ' ',
  ),
);

export const normalizeText = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();
const wordsOf = (text: string): string[] => normalizeText(text).match(/[a-z0-9]+/g) ?? [];

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const round2 = (value: number): number => Math.round(value * 100) / 100;
const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : round2(sum(values) / values.length);
const distinct = <T>(values: Iterable<T>): T[] => [...new Set(values)];
const isoOf = (at: number): string => new Date(at).toISOString();

/** The Monday of the week a date is in. */
export const mondayOf = (date: string): string =>
  shiftIsoDate(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

/** The Monday of each week of the window, oldest first (`meta.weeks`). */
export function weeksOf(from: string, to: string): string[] {
  const weeks: string[] = [];
  for (let week = mondayOf(from); week <= to; week = shiftIsoDate(week, 7)) weeks.push(week);
  return weeks;
}

/** The answers in scope: valid answers of the platforms that show searches, in the window, of the prompts asked for. */
export function answersIn(world: World, scope: ReadScope, platforms: Platforms): WorldAnswer[] {
  if (!platforms.engineCodes.includes('chatgpt_web')) return [];
  const prompts = new Map(world.prompts.map((prompt) => [prompt.id, prompt]));
  return world.answers.filter((answer) => {
    const prompt = prompts.get(answer.promptId);
    if (prompt === undefined || answer.date < scope.from || answer.date > scope.to) return false;
    if (scope.promptId !== null) return prompt.id === scope.promptId;
    return (
      (scope.includeBranded || !prompt.branded) &&
      (scope.country === null || prompt.country === scope.country) &&
      (scope.termIds === null || prompt.termIds.some((id) => scope.termIds?.has(id) === true))
    );
  });
}

function pageOf(world: World, index: number): WorldPage {
  const page = world.pages[index];
  if (page === undefined) throw new Error(`The fan-out world has no page ${String(index)}`);
  return page;
}

/** What an answer says of your site. A cited page counts as retrieved, listed or not. */
function ownOf(world: World): { retrieved: (a: WorldAnswer) => boolean; cited: (a: WorldAnswer) => boolean } {
  const own = new Set(world.pages.filter((page) => page.role === 'own').map((page) => page.index));
  const cited = (answer: WorldAnswer): boolean => answer.cited.some((page) => own.has(page));
  return { cited, retrieved: (answer) => cited(answer) || answer.retrieved.some((page) => own.has(page)) };
}

const hasRetrieval = (a: WorldAnswer): boolean => a.retrieved.length > 0;
const notStored = (a: WorldAnswer): boolean => a.listed && a.retrieved.length === 0;
const searched = (a: WorldAnswer): boolean => a.fanoutCount > 0;

interface Group {
  normalized: string;
  text: string;
  answers: WorldAnswer[];
}

/** The answers that issued each query, once per answer however often it lists it. */
function groupsOf(answers: readonly WorldAnswer[]): Group[] {
  const groups = new Map<string, Group>();
  for (const answer of answers) {
    for (const text of new Set(answer.queries)) {
      const normalized = normalizeText(text);
      const group = groups.get(normalized) ?? { normalized, text, answers: [] };
      group.answers.push(answer);
      groups.set(normalized, group);
    }
  }
  return [...groups.values()];
}

const byAnswers = (a: Group, b: Group): number =>
  b.answers.length - a.answers.length || compareText(a.normalized, b.normalized);

function ownStateOf(cited: number, retrieved: number): OwnState {
  return cited > 0 ? 'cited' : retrieved > 0 ? 'retrieved' : 'none';
}

/** The words of a query that none of the prompts whose answers issued it contain. */
function addedWordsOf(world: World, group: Group): string[] {
  const prompts = new Map(world.prompts.map((prompt) => [prompt.id, prompt.text]));
  const known = new Set(
    distinct(group.answers.map((answer) => answer.promptId)).flatMap((id) => wordsOf(prompts.get(id) ?? '')),
  );
  return distinct(wordsOf(group.normalized)).filter(
    (word) => !known.has(word) && !STOP_WORDS.has(word) && word.length > 2,
  );
}

const escaped = (name: string): string => name.replace(/[^a-z0-9 ]/g, '\\$&');

/** The brands whose name or alias is a whole word of the query. */
function brandsOf(normalized: string): Schemas['FanoutBrand'][] {
  return BRANDS.filter((brand) =>
    brand.names.some((name) => new RegExp(`(^|[^a-z0-9])${escaped(name)}($|[^a-z0-9])`).test(normalized)),
  ).map((brand) => ({ entity_id: brand.entityId, name: brand.name, role: brand.role }));
}

/** `-key` descending, `key` ascending, ties by the name; a key the route does not know leaves the name order. */
function bySort<Item>(
  sort: string,
  keys: Readonly<Record<string, (item: Item) => number | string>>,
  name: (item: Item) => string,
): (a: Item, b: Item) => number {
  const descending = sort.startsWith('-');
  const key = keys[descending ? sort.slice(1) : sort];
  return (a, b) => {
    const first = key?.(a);
    const second = key?.(b);
    const order = first === undefined || second === undefined || first === second ? 0 : first < second ? -1 : 1;
    return order === 0 ? compareText(name(a), name(b)) : descending ? -order : order;
  };
}

export interface ListArgs {
  minSupport: number;
  sort: string;
  q: string;
  own: OwnState | null;
  retrieval: boolean;
  weeks: boolean;
  topics: boolean;
}

/** `meta` of the reads that carry the answer counts of the scope. */
export function metaOf(
  answers: readonly WorldAnswer[],
  scope: ReadScope,
  platforms: Platforms,
  extra: { minSupport?: number; retrieval?: boolean; weeks?: boolean } = {},
): Meta {
  return {
    window: { from: scope.from, to: scope.to, timezone: platforms.timezone },
    include_branded: scope.includeBranded,
    engine_codes: platforms.engineCodes,
    engines_without_fanout: platforms.enginesWithout,
    min_support: extra.minSupport ?? 1,
    answers: answers.length,
    answers_truncated: answers.filter((a) => a.truncated).length,
    answers_with_fanout: answers.filter(searched).length,
    ...(extra.retrieval === true ? { answers_with_retrieval: answers.filter(hasRetrieval).length } : {}),
    ...(extra.weeks === true ? { weeks: weeksOf(scope.from, scope.to) } : {}),
  };
}

const ROW_KEYS: Readonly<Record<string, (row: Row) => number | string>> = {
  observations: (row) => row.observations,
  prompts: (row) => row.prompts,
  last_seen_at: (row) => row.last_seen_at,
  query_text: (row) => row.query_text.toLowerCase(),
};

function citedDomainsOf(world: World, answers: readonly WorldAnswer[]): Schemas['FanoutCitedDomain'][] {
  const units = new Map<string, Schemas['FanoutCitedDomain']>();
  for (const answer of answers) {
    for (const index of answer.cited) {
      const page = pageOf(world, index);
      units.set(page.domain, {
        registrable_domain: page.domain,
        domain_role: page.role,
        role_entity_id: page.entityId,
        citation_units: (units.get(page.domain)?.citation_units ?? 0) + 1,
      });
    }
  }
  return [...units.values()]
    .sort((a, b) => b.citation_units - a.citation_units || compareText(a.registrable_domain, b.registrable_domain))
    .slice(0, 5);
}

function topicsOf(world: World, answers: readonly WorldAnswer[]): Schemas['FanoutTopic'][] {
  const termsOf = new Map(world.prompts.map((prompt) => [prompt.id, prompt.termIds]));
  const counts = new Map<string, number>();
  for (const answer of answers) {
    for (const id of termsOf.get(answer.promptId) ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts]
    .map(([term_id, observations]) => ({ term_id, observations }))
    .sort((a, b) => b.observations - a.observations || compareText(a.term_id, b.term_id))
    .slice(0, 10);
}

/** The query rows: one per query at least `minSupport` answers issued, with the optional columns the request asked for. */
export function queryRows(world: World, answers: readonly WorldAnswer[], scope: ReadScope, args: ListArgs): Row[] {
  const own = ownOf(world);
  const weeks = weeksOf(scope.from, scope.to);
  const needle = normalizeText(args.q);
  const rows: Row[] = [];
  for (const group of groupsOf(answers)) {
    if (group.answers.length < args.minSupport || !group.normalized.includes(needle)) continue;
    const cited = group.answers.filter(own.cited).length;
    const retrieved = group.answers.filter(own.retrieved).length;
    const state = ownStateOf(cited, retrieved);
    if (args.own !== null && args.own !== state) continue;
    const times = group.answers.map((answer) => answer.at);
    const promptIds = distinct(group.answers.map((answer) => answer.promptId));
    rows.push({
      engine_code: 'chatgpt_web',
      query_text: group.text,
      normalized_text: group.normalized,
      observations: group.answers.length,
      prompts: promptIds.length,
      prompt_ids: promptIds,
      first_seen_at: isoOf(Math.min(...times)),
      last_seen_at: isoOf(Math.max(...times)),
      cited_domains: citedDomainsOf(world, group.answers),
      ...(args.topics ? { topics: topicsOf(world, group.answers) } : {}),
      ...(args.retrieval
        ? {
            own_state: state,
            own_retrieved: retrieved,
            own_cited: cited,
            pages_retrieved: distinct(group.answers.flatMap((answer) => answer.retrieved)).length,
          }
        : {}),
      ...(args.weeks
        ? { weeks: weeks.map((week) => group.answers.filter((answer) => mondayOf(answer.date) === week).length) }
        : {}),
    });
  }
  return rows.sort(bySort(args.sort, ROW_KEYS, (row) => row.normalized_text));
}

/** One query in detail, or `null` when no answer in scope issued it. */
export function queryDetail(
  world: World,
  answers: readonly WorldAnswer[],
  scope: ReadScope,
  normalized: string,
): Schemas['FanoutQueryDetail'] | null {
  const groups = groupsOf(answers);
  const group = groups.find((candidate) => candidate.normalized === normalized);
  if (group === undefined) return null;
  const own = ownOf(world);
  const times = group.answers.map((answer) => answer.at);
  const promptText = new Map(world.prompts.map((prompt) => [prompt.id, prompt.text]));
  const byPrompt = new Map<string, number>();
  for (const answer of group.answers) byPrompt.set(answer.promptId, (byPrompt.get(answer.promptId) ?? 0) + 1);
  const pages = new Map<number, { retrieved: number; cited: number }>();
  for (const answer of group.answers) {
    for (const index of answer.retrieved) {
      const found = pages.get(index) ?? { retrieved: 0, cited: 0 };
      pages.set(index, { retrieved: found.retrieved + 1, cited: found.cited + (answer.cited.includes(index) ? 1 : 0) });
    }
  }
  return {
    engine_code: 'chatgpt_web',
    query_text: group.text,
    normalized_text: group.normalized,
    observations: group.answers.length,
    first_seen_at: isoOf(Math.min(...times)),
    last_seen_at: isoOf(Math.max(...times)),
    weeks: weeksOf(scope.from, scope.to).map((week) => ({
      week_start: week,
      answers: answers.filter((answer) => mondayOf(answer.date) === week).length,
      observations: group.answers.filter((answer) => mondayOf(answer.date) === week).length,
    })),
    own: {
      answers: group.answers.length,
      answers_with_retrieval: group.answers.filter((a) => hasRetrieval(a) || own.cited(a)).length,
      retrieved: group.answers.filter(own.retrieved).length,
      cited: group.answers.filter(own.cited).length,
    },
    prompts: [...byPrompt]
      .map(([prompt_id, observations]) => ({ prompt_id, text: promptText.get(prompt_id) ?? '', observations }))
      .sort((a, b) => b.observations - a.observations || compareText(a.text, b.text))
      .slice(0, 50),
    co_issued: groups
      .filter((other) => other.normalized !== normalized)
      .map((other) => ({
        normalized_text: other.normalized,
        query_text: other.text,
        observations: other.answers.filter((answer) => group.answers.includes(answer)).length,
      }))
      .filter((other) => other.observations > 0)
      .sort((a, b) => b.observations - a.observations || compareText(a.normalized_text, b.normalized_text))
      .slice(0, 10),
    pages: [...pages]
      .map(([index, counts]) => {
        const page = pageOf(world, index);
        return {
          url_id: page.urlId,
          url: page.url,
          registrable_domain: page.domain,
          domain_role: page.role,
          ...counts,
        };
      })
      .sort((a, b) => b.retrieved - a.retrieved || compareText(a.url, b.url))
      .slice(0, 20),
    added_words: addedWordsOf(world, group),
    brands: brandsOf(group.normalized),
  };
}

const PROMPT_KEYS: Readonly<Record<string, (row: Schemas['FanoutPromptRow']) => number | string>> = {
  answers_with_fanout: (row) => row.answers_with_fanout,
  distinct_queries: (row) => row.distinct_queries,
  fanout_mean: (row) => row.fanout_mean ?? -1,
  text: (row) => row.text.toLowerCase(),
};

/** One row per prompt with an answer in scope. */
export function promptRows(
  world: World,
  answers: readonly WorldAnswer[],
  q: string,
  sort: string,
): Schemas['FanoutPromptRow'][] {
  const own = ownOf(world);
  const needle = normalizeText(q);
  const rows: Schemas['FanoutPromptRow'][] = [];
  for (const prompt of world.prompts) {
    const mine = answers.filter((answer) => answer.promptId === prompt.id);
    if (mine.length === 0 || !normalizeText(prompt.text).includes(needle)) continue;
    const searching = mine.filter(searched);
    const groups = groupsOf(searching).sort(byAnswers);
    const top = groups[0];
    rows.push({
      prompt_id: prompt.id,
      text: prompt.text,
      answers: mine.length,
      answers_with_fanout: searching.length,
      distinct_queries: groups.length,
      fanout_mean: mean(searching.map((answer) => answer.fanoutCount)),
      stable_queries:
        searching.length < 2 ? null : groups.filter((group) => group.answers.length === searching.length).length,
      top_query: top?.text ?? null,
      top_query_observations: top?.answers.length ?? null,
      own_retrieved: searching.filter(own.retrieved).length,
      own_cited: searching.filter(own.cited).length,
    });
  }
  return rows.sort(bySort(sort, PROMPT_KEYS, (row) => row.text.toLowerCase()));
}

/** The answers of one prompt, newest first. */
export function answerRows(world: World, answers: readonly WorldAnswer[]): Schemas['FanoutAnswerRow'][] {
  const own = ownOf(world);
  return [...answers]
    .sort((a, b) => b.at - a.at || compareText(b.id, a.id))
    .map((answer) => ({
      engine_code: 'chatgpt_web',
      observation_id: answer.id,
      observed_at: isoOf(answer.at),
      fanout_count: answer.fanoutCount,
      queries: answer.queries,
      truncated: answer.truncated,
      retrieved: answer.retrieved.length,
      own_retrieved: own.retrieved(answer),
      own_cited: own.cited(answer),
    }));
}

export interface RetrievalArgs {
  level: 'domain' | 'page';
  roles: readonly Role[];
  neverCited: boolean;
  q: string;
  sort: string;
}

const RETRIEVAL_KEYS: Readonly<Record<string, (row: Schemas['RetrievalRow']) => number | string>> = {
  retrieved: (row) => row.retrieved,
  cited: (row) => row.cited,
  fanout_queries: (row) => row.fanout_queries,
  name: (row) => (row.url ?? row.registrable_domain).toLowerCase(),
};

/** The domains or pages the answers retrieved, from the stored retrieved pages only. */
export function retrievalRows(
  world: World,
  answers: readonly WorldAnswer[],
  args: RetrievalArgs,
): Schemas['RetrievalRow'][] {
  const groups = new Map<string, { page: WorldPage; answers: WorldAnswer[]; pages: Set<number> }>();
  for (const answer of answers) {
    for (const index of answer.retrieved) {
      const page = pageOf(world, index);
      const key = args.level === 'domain' ? page.domain : String(index);
      const group = groups.get(key) ?? { page, answers: [], pages: new Set<number>() };
      if (!group.answers.includes(answer)) group.answers.push(answer);
      group.pages.add(index);
      groups.set(key, group);
    }
  }
  const needle = normalizeText(args.q);
  return [...groups.values()]
    .map(({ page, answers: mine, pages }): Schemas['RetrievalRow'] => {
      const times = mine.map((answer) => answer.at);
      return {
        registrable_domain: page.domain,
        domain_role: page.role,
        role_entity_id: page.entityId,
        retrieved: mine.length,
        cited: mine.filter((answer) =>
          answer.cited.some((index) => pages.has(index) && answer.retrieved.includes(index)),
        ).length,
        fanout_queries: distinct(mine.flatMap((answer) => answer.queries.map(normalizeText))).length,
        first_seen_at: isoOf(Math.min(...times)),
        last_seen_at: isoOf(Math.max(...times)),
        ...(args.level === 'domain' ? { pages: pages.size } : { url: page.url, url_id: page.urlId, title: page.title }),
      };
    })
    .filter(
      (row) =>
        (args.roles.length === 0 || args.roles.includes(row.domain_role)) &&
        (!args.neverCited || row.cited === 0) &&
        [row.registrable_domain, row.url ?? '', row.title ?? ''].some((text) => normalizeText(text).includes(needle)),
    )
    .sort(bySort(args.sort, RETRIEVAL_KEYS, (row) => (row.url ?? row.registrable_domain).toLowerCase()));
}

export function retrievalMeta(
  answers: readonly WorldAnswer[],
  scope: ReadScope,
  platforms: Platforms,
  level: 'domain' | 'page',
): Schemas['RetrievalMeta'] {
  return {
    window: { from: scope.from, to: scope.to, timezone: platforms.timezone },
    engine_codes: platforms.engineCodes,
    engines_without_fanout: platforms.enginesWithout,
    level,
    answers: answers.length,
    answers_not_stored: answers.filter(notStored).length,
    answers_with_fanout: answers.filter(searched).length,
    answers_with_retrieval: answers.filter(hasRetrieval).length,
  };
}

const BUCKETS = ['0', '1', '2', '3', '4', '5+'] as const;
const ADDED_WORDS = 12;
const BRANDS_NAMED = 10;
/** The most distinct queries the overview reads its added words and brands from. */
const QUERIES_SCANNED_MAX = 2000;

/** The overview of the scope. */
export function overviewOf(
  world: World,
  answers: readonly WorldAnswer[],
  scope: ReadScope,
  platforms: Platforms,
): Schemas['FanoutOverview'] {
  const own = ownOf(world);
  const searching = answers.filter(searched);
  const groups = groupsOf(answers);
  const scanned = [...groups].sort(byAnswers).slice(0, QUERIES_SCANNED_MAX);
  const words = new Map<string, { queries: number; answers: Set<string> }>();
  const brands = new Map<string, Schemas['FanoutBrandCount']>();
  for (const group of scanned) {
    for (const word of addedWordsOf(world, group)) {
      const found = words.get(word) ?? { queries: 0, answers: new Set<string>() };
      found.queries += 1;
      for (const answer of group.answers) found.answers.add(answer.id);
      words.set(word, found);
    }
    for (const brand of brandsOf(group.normalized)) {
      brands.set(brand.entity_id, { ...brand, queries: (brands.get(brand.entity_id)?.queries ?? 0) + 1 });
    }
  }
  const counts = searching.map((answer) => answer.fanoutCount);
  return {
    meta: metaOf(answers, scope, platforms),
    totals: {
      answers: answers.length,
      answers_with_fanout: searching.length,
      answers_with_retrieval: answers.filter(hasRetrieval).length,
      answers_not_stored: answers.filter(notStored).length,
      answers_truncated: answers.filter((a) => a.truncated).length,
      distinct_queries: groups.length,
      fanout_mean: mean(counts),
      fanout_max: counts.length === 0 ? null : Math.max(...counts),
      own_retrieved: searching.filter(own.retrieved).length,
      own_cited: searching.filter(own.cited).length,
    },
    weeks: weeksOf(scope.from, scope.to).map((week) => {
      const inWeek = answers.filter((answer) => mondayOf(answer.date) === week);
      return { week_start: week, answers: inWeek.length, answers_with_fanout: inWeek.filter(searched).length };
    }),
    histogram: BUCKETS.map((bucket) => ({
      bucket,
      answers: answers.filter((answer) => (answer.fanoutCount >= 5 ? '5+' : String(answer.fanoutCount)) === bucket)
        .length,
    })),
    engines: world.engines.map((engine) =>
      engine === 'chatgpt_web'
        ? {
            engine_code: engine,
            exposes_fanout: true,
            answers: answers.length,
            answers_with_fanout: searching.length,
            fanout_mean: mean(counts),
          }
        : {
            engine_code: engine,
            exposes_fanout: false,
            answers: answers.length,
            answers_with_fanout: null,
            fanout_mean: null,
          },
    ),
    queries_scanned: scanned.length,
    added_words: [...words]
      .map(([word, found]) => ({ word, queries: found.queries, observations: found.answers.size }))
      .sort((a, b) => b.queries - a.queries || b.observations - a.observations || compareText(a.word, b.word))
      .slice(0, ADDED_WORDS),
    brands: [...brands.values()]
      .sort((a, b) => b.queries - a.queries || compareText(a.name, b.name))
      .slice(0, BRANDS_NAMED),
  };
}

/** The rows of the fan-out queries list and the `meta` that goes with them. */
export function listRead(
  world: World,
  scope: ReadScope,
  platforms: Platforms,
  args: ListArgs,
): { rows: Row[]; meta: Meta } {
  const answers = answersIn(world, scope, platforms);
  return {
    rows: queryRows(world, answers, scope, args),
    meta: metaOf(answers, scope, platforms, {
      minSupport: args.minSupport,
      retrieval: args.retrieval,
      weeks: args.weeks,
    }),
  };
}
