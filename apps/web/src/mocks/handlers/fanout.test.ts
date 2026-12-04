import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { aiOverviewHandlers } from './ai-overview';
import { fanoutHandlers } from './fanout';
import { fanoutQueryRows, truncatedAnswerIds, type FanoutAnswer } from '../ai-fanout-queries';
import { EVENTUS_WORLD } from '../ai-prompt-world';
import { setAiSeeded } from '../ai-seed';
import { MOCK_TERMS, MOCK_VOCABULARIES, MOCK_VOCABULARY_IDS } from '../entity-fixtures';
import { MOCK_PROJECTS, MOCK_WORKSPACE } from '../fixtures';
import { promptsOf } from '../prompts-state';
import type { Schemas } from '@/lib/api/types';
import { mockBrowser, type Answer } from '@/test/mock-api';

/**
 * The route `ai/fanout-queries` is answered in ./ai-overview.ts (WP-33, WP-37), where its tests started; WP-24 added
 * the topics and the truncated count to it. These tests read the answer through a strict shape declared against the
 * generated type, so a member the mock leaves out or adds that the schema does not have fails the parse.
 */
const ENGINE = z.enum(['chatgpt_web', 'gemini_web', 'google_ai_mode']);
const ROLE = z.enum(['own', 'competitor', 'third_party']);
const FANOUT_ROW: z.ZodType<Schemas['FanoutQueryRow']> = z.strictObject({
  cited_domains: z.array(
    z.strictObject({
      citation_units: z.number(),
      domain_role: ROLE,
      registrable_domain: z.string(),
      role_entity_id: z.string().nullable(),
    }),
  ),
  engine_code: ENGINE,
  first_seen_at: z.string(),
  last_seen_at: z.string(),
  normalized_text: z.string(),
  observations: z.number(),
  prompt_ids: z.array(z.string()),
  prompts: z.number(),
  query_text: z.string(),
  topics: z
    .array(z.strictObject({ observations: z.number(), term_id: z.string() }))
    .nullable()
    .exactOptional(),
});
const FANOUT_PAGE: z.ZodType<Schemas['FanoutQueryPage']> = z.strictObject({
  data: z.array(FANOUT_ROW),
  meta: z.strictObject({
    answers: z.number(),
    answers_truncated: z.number(),
    answers_with_fanout: z.number(),
    engine_codes: z.array(ENGINE),
    engines_without_fanout: z.array(ENGINE),
    include_branded: z.boolean(),
    min_support: z.number(),
    window: z.strictObject({ from: z.string(), to: z.string(), timezone: z.string() }),
  }),
  page: z.strictObject({ limit: z.number(), offset: z.number(), total: z.number() }),
});

/** Thursday 12 November 2026, noon UTC: the Thursday run of 02:00 has answered. */
const NOW = Date.parse('2026-11-12T12:00:00Z');
const W = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}`;
const fynix = MOCK_PROJECTS.find((project) => project.slug === 'fynix');
const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
if (fynix === undefined || eventus === undefined) throw new Error('The fixture projects are missing');
const FYNIX = `${W}/projects/${fynix.project_id}/ai`;
const EVENTUS = `${W}/projects/${eventus.project_id}/ai`;
const WINDOW = 'from=2026-10-16&to=2026-11-12';

const get = (path: string): Promise<Answer> => mockBrowser('owner').call('GET', path);

async function read(base: string, query = ''): Promise<Schemas['FanoutQueryPage']> {
  const answer = await get(`${base}/fanout-queries?${WINDOW}&limit=200${query === '' ? '' : `&${query}`}`);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return FANOUT_PAGE.parse(answer.body);
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const keyOf = (row: Schemas['FanoutQueryRow']): string => `${row.engine_code}|${row.normalized_text}`;

/** The topic term ids of the prompts of a project: the terms of a vocabulary of kind topic, whatever else a prompt is tagged with. */
function topicTermsByPrompt(projectId: string): Map<string, string[]> {
  const vocabularies = [...MOCK_VOCABULARIES, EVENTUS_WORLD.vocabulary];
  const topicVocabularies = new Set(
    vocabularies.filter((vocabulary) => vocabulary.kind === 'topic').map((vocabulary) => vocabulary.vocabulary_id),
  );
  const topicTerms = new Set(
    [...MOCK_TERMS, ...EVENTUS_WORLD.terms]
      .filter((term) => topicVocabularies.has(term.vocabulary_id))
      .map((term) => term.term_id),
  );
  return new Map(
    promptsOf(projectId).prompts.map((prompt) => [
      prompt.prompt_id,
      prompt.term_ids.filter((id) => topicTerms.has(id)),
    ]),
  );
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
  setAiSeeded(false);
});

describe('the fan-out route of the mock', () => {
  it('answers what the schema says, rows and meta', async () => {
    const page = await read(FYNIX);
    expect(page.data.length).toBeGreaterThan(3);
    expect(page.page).toEqual({ offset: 0, limit: 200, total: page.data.length });
    expect(page.meta).toMatchObject({
      engine_codes: ['chatgpt_web'],
      include_branded: false,
      min_support: 2,
      window: { from: '2026-10-16', to: '2026-11-12', timezone: fynix.timezone },
    });
    expect(page.meta.answers_with_fanout).toBeLessThanOrEqual(page.meta.answers);
    for (const row of page.data) expect(row).not.toHaveProperty('topics');
  });

  it('answers the list route in ai-overview.ts and the five other routes of the page in fanoutHandlers', () => {
    expect(fanoutHandlers).toHaveLength(5);
    expect(aiOverviewHandlers).toHaveLength(1);
  });

  it('adds topics to every row with include=topics, and none without it', async () => {
    const asked = await read(FYNIX, 'include=topics');
    expect(asked.data.length).toBeGreaterThan(0);
    for (const row of asked.data) expect(Array.isArray(row.topics)).toBe(true);
    const plain = await read(FYNIX);
    expect(asked.data.map(keyOf)).toEqual(plain.data.map(keyOf));
    for (const row of plain.data) expect(row).not.toHaveProperty('topics');
  });

  it.each([
    ['Fynix', false, FYNIX, fynix.project_id],
    ['Eventus Security', true, EVENTUS, eventus.project_id],
  ])(
    'gives a row the topic terms of the prompts that issued it, each with its answer count, most answers first then term id, at most 10 (%s)',
    async (_, seeded, base, projectId) => {
      setAiSeeded(seeded);
      const topicsOf = topicTermsByPrompt(projectId);
      const page = await read(base, 'include=topics&min_support=1');
      expect(page.data.length).toBeGreaterThan(0);
      let tagged = 0;
      for (const row of page.data) {
        const topics = row.topics ?? [];
        const expected = new Set(row.prompt_ids.flatMap((id) => topicsOf.get(id) ?? []));
        const listed = topics.map((topic) => topic.term_id);
        expect(listed.length).toBe(Math.min(expected.size, 10));
        for (const id of listed) expect(expected.has(id)).toBe(true);
        expect(new Set(listed).size).toBe(listed.length);
        const order = topics.map((topic) => topic.observations);
        expect(order).toEqual([...order].sort((a, b) => b - a));
        for (let place = 1; place < topics.length; place += 1) {
          const [before, after] = [topics[place - 1], topics[place]];
          if (before === undefined || after === undefined) throw new Error('A topic is missing');
          if (before.observations === after.observations) {
            expect(compare(before.term_id, after.term_id)).toBeLessThan(0);
          }
        }
        tagged += topics.length;
      }
      expect(tagged).toBeGreaterThan(0);
    },
  );

  it("never counts more answers for a topic than the row's observations, and all of them in a one prompt scope", async () => {
    const page = await read(FYNIX, 'include=topics&min_support=1');
    for (const row of page.data) {
      for (const topic of row.topics ?? []) {
        expect(topic.observations).toBeGreaterThan(0);
        expect(topic.observations).toBeLessThanOrEqual(row.observations);
      }
    }
    const topicsOf = topicTermsByPrompt(fynix.project_id);
    const promptId = page.data.flatMap((row) => row.prompt_ids).find((id) => (topicsOf.get(id) ?? []).length > 0);
    if (promptId === undefined) throw new Error('No prompt with a topic issued a query');
    const one = await read(FYNIX, `include=topics&min_support=1&filter[prompt_id]=${promptId}`);
    expect(one.data.length).toBeGreaterThan(0);
    for (const row of one.data) {
      expect(row.topics?.map((topic) => topic.term_id)).toEqual(topicsOf.get(promptId));
      for (const topic of row.topics ?? []) expect(topic.observations).toBe(row.observations);
    }
  });

  it('lists only terms of a topic vocabulary, not the other terms a prompt is tagged with', async () => {
    const service = MOCK_TERMS.find((term) => term.vocabulary_id === MOCK_VOCABULARY_IDS.services);
    const all = await read(FYNIX, 'min_support=1');
    const promptId = all.data[0]?.prompt_ids[0];
    const stored = promptsOf(fynix.project_id).prompts.find((prompt) => prompt.prompt_id === promptId);
    if (service === undefined || stored === undefined) throw new Error('The fixtures have no service term or prompt');
    const before = [...stored.term_ids];
    stored.term_ids.push(service.term_id);
    try {
      const page = await read(FYNIX, 'include=topics&min_support=1');
      for (const row of page.data) {
        expect(row.topics?.map((topic) => topic.term_id)).not.toContain(service.term_id);
      }
    } finally {
      stored.term_ids.splice(0, stored.term_ids.length, ...before);
    }
  });

  it('cuts the answers that kept fewer queries: counted, never more than the answers with fan-out', async () => {
    for (const [base, seeded] of [
      [FYNIX, false],
      [EVENTUS, true],
    ] as const) {
      setAiSeeded(seeded);
      const { meta } = await read(base);
      expect(meta.answers_truncated).toBeGreaterThan(0);
      expect(meta.answers_truncated).toBeLessThanOrEqual(meta.answers_with_fanout);
    }
  });

  it('cuts the same answers on every read of a scope, whatever the minimum or the page', async () => {
    const first = await read(FYNIX);
    expect((await read(FYNIX)).meta.answers_truncated).toBe(first.meta.answers_truncated);
    expect((await read(FYNIX, 'min_support=1')).meta.answers_truncated).toBe(first.meta.answers_truncated);
    const small = await get(`${FYNIX}/fanout-queries?${WINDOW}&limit=1`);
    expect(FANOUT_PAGE.parse(small.body).meta.answers_truncated).toBe(first.meta.answers_truncated);
  });

  it('lists more rows with min_support=1 than by default, and every row of the default is in it', async () => {
    // One prompt's answers: few enough that some query was issued once
    const all = await read(FYNIX);
    const promptId = all.data[0]?.prompt_ids[0];
    if (promptId === undefined) throw new Error('No query was issued');
    const scope = `filter[prompt_id]=${promptId}`;
    const strict = await read(FYNIX, scope);
    const loose = await read(FYNIX, `${scope}&min_support=1`);
    expect(loose.data.length).toBeGreaterThan(strict.data.length);
    const listed = new Set(loose.data.map(keyOf));
    for (const row of strict.data) expect(listed.has(keyOf(row))).toBe(true);
    expect(strict.meta.min_support).toBe(2);
    expect(loose.meta.min_support).toBe(1);
  });

  it('narrows rows and meta.answers to one prompt with filter[prompt_id]', async () => {
    const all = await read(FYNIX, 'min_support=1');
    const promptId = all.data[0]?.prompt_ids[0];
    if (promptId === undefined) throw new Error('No query was issued');
    const narrowed = await read(FYNIX, `min_support=1&filter[prompt_id]=${promptId}`);
    expect(narrowed.data.length).toBeGreaterThan(0);
    for (const row of narrowed.data) expect(row.prompt_ids).toEqual([promptId]);
    expect(narrowed.meta.answers).toBeGreaterThan(0);
    expect(narrowed.meta.answers).toBeLessThan(all.meta.answers);
    expect(narrowed.meta.answers_truncated).toBeLessThanOrEqual(all.meta.answers_truncated);
  });

  it('names Gemini and AI Mode in engines_without_fanout and never in engine_codes', async () => {
    const all = await read(FYNIX);
    expect(all.meta.engine_codes).toEqual(['chatgpt_web']);
    expect(all.meta.engines_without_fanout).toEqual(['gemini_web', 'google_ai_mode']);
    const hidden = await read(FYNIX, 'filter[engine_code_in]=gemini_web,google_ai_mode');
    expect(hidden.meta.engine_codes).toEqual([]);
    expect(hidden.meta.engines_without_fanout).toEqual(['gemini_web', 'google_ai_mode']);
    expect(hidden.data).toEqual([]);
  });
});

/** Answers that take turns among the prompts, and issue queries from one pool: the ids decide which. */
function answers(count: number, prompts: readonly string[] = ['p1', 'p2', 'p3']): FanoutAnswer[] {
  return Array.from({ length: count }, (_, place) => ({
    id: String(place + 1),
    at: NOW,
    promptId: prompts[place % prompts.length] ?? 'p1',
    engine: 'chatgpt_web',
    cited: [],
  }));
}

describe('fanoutQueryRows with the terms of a prompt', () => {
  it('leaves the rows without a topics key when no terms are given', () => {
    for (const row of fanoutQueryRows(answers(60), 1)) expect(row).not.toHaveProperty('topics');
  });

  it('counts an answer once under a term even when its prompt lists the term twice', () => {
    const rows = fanoutQueryRows(answers(60), 1, () => ['t-a', 't-a']);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.topics).toEqual([{ term_id: 't-a', observations: row.observations }]);
  });

  it('gives a row with no tagged prompt an empty list, not a missing one', () => {
    for (const row of fanoutQueryRows(answers(60), 1, () => [])) expect(row.topics).toEqual([]);
  });

  it("counts a term's own answers only: a term of one prompt of a two prompt row has fewer than the row", () => {
    const terms: Record<string, string[]> = { p1: ['t-b'], p2: ['t-a', 't-b'] };
    const rows = fanoutQueryRows(answers(60, ['p1', 'p2']), 1, (promptId) => terms[promptId] ?? []);
    const both = rows.find((row) => row.prompt_ids.join() === 'p1,p2');
    if (both === undefined) throw new Error('No row was issued by p1 and p2');
    const shared = both.topics?.find((topic) => topic.term_id === 't-b');
    const own = both.topics?.find((topic) => topic.term_id === 't-a');
    expect(shared?.observations).toBe(both.observations);
    expect(own?.observations).toBeGreaterThan(0);
    expect(own?.observations).toBeLessThan(both.observations);
    // Most answers first
    expect(both.topics?.map((topic) => topic.term_id)).toEqual(['t-b', 't-a']);
  });

  it('keeps the 10 terms with the most answers, ties by term id', () => {
    const many = Array.from({ length: 12 }, (_, place) => `t-${String(place).padStart(2, '0')}`).reverse();
    const rows = fanoutQueryRows(answers(20, ['p3']), 1, () => many);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.topics?.map((topic) => topic.term_id)).toEqual(many.slice().sort().slice(0, 10));
    }
  });
});

describe('truncatedAnswerIds', () => {
  const some = answers(200);

  it('cuts some of the answers and not all, and only answers it was given', () => {
    const cut = truncatedAnswerIds(some);
    expect(cut.size).toBeGreaterThan(0);
    expect(cut.size).toBeLessThan(some.length / 2);
    const ids = new Set(some.map((answer) => answer.id));
    for (const id of cut) expect(ids.has(id)).toBe(true);
  });

  it('is the same on every call, and an answer is cut whatever answers come with it', () => {
    const cut = truncatedAnswerIds(some);
    expect([...truncatedAnswerIds(some)]).toEqual([...cut]);
    const half = truncatedAnswerIds(some.filter((_, place) => place % 2 === 0));
    for (const answer of some.filter((_, place) => place % 2 === 0)) {
      expect(half.has(answer.id)).toBe(cut.has(answer.id));
    }
  });

  it('cuts nothing from no answers', () => {
    expect(truncatedAnswerIds([]).size).toBe(0);
  });
});

/** The routes of the Fan-out queries page, answered from the world of ../data/fanout-page.ts (Eventus). */
describe('the routes of the Fan-out queries page', () => {
  const RETRIEVAL_ROW: z.ZodType<Schemas['RetrievalRow']> = z.strictObject({
    cited: z.number(),
    domain_role: ROLE,
    fanout_queries: z.number(),
    first_seen_at: z.string(),
    last_seen_at: z.string(),
    pages: z.number().exactOptional(),
    registrable_domain: z.string(),
    retrieved: z.number(),
    role_entity_id: z.string().nullable(),
    title: z.string().exactOptional(),
    url: z.string().exactOptional(),
    url_id: z.number().exactOptional(),
  });
  const PROMPT_ROW: z.ZodType<Schemas['FanoutPromptRow']> = z.strictObject({
    answers: z.number(),
    answers_with_fanout: z.number(),
    distinct_queries: z.number(),
    fanout_mean: z.number().nullable(),
    own_cited: z.number(),
    own_retrieved: z.number(),
    prompt_id: z.string(),
    stable_queries: z.number().nullable(),
    text: z.string(),
    top_query: z.string().nullable(),
    top_query_observations: z.number().nullable(),
  });
  const ANSWER_ROW: z.ZodType<Schemas['FanoutAnswerRow']> = z.strictObject({
    engine_code: ENGINE,
    fanout_count: z.number(),
    observation_id: z.string(),
    observed_at: z.string(),
    own_cited: z.boolean(),
    own_retrieved: z.boolean(),
    queries: z.array(z.string()),
    retrieved: z.number(),
    truncated: z.boolean(),
  });
  const PAGE = z.object({ page: z.object({ total: z.number() }) });

  const call = (path: string): Promise<Answer> => get(`${EVENTUS}/${path}`);
  const ok = async (path: string): Promise<Answer> => {
    const answer = await call(path);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer;
  };
  const q = `${WINDOW}&limit=200`;

  it('answers the list with the page columns only when asked, and honours sort, q and filter[own]', async () => {
    const plain = (await ok(`fanout-queries?${q}&min_support=1&sort=-observations`))
      .body as unknown as Schemas['FanoutQueryPage'];
    for (const row of plain.data) expect(row).not.toHaveProperty('own_state');
    expect(plain.meta).not.toHaveProperty('weeks');
    expect(plain.meta).not.toHaveProperty('answers_with_retrieval');
    const full = (await ok(`fanout-queries?${q}&min_support=1&include=retrieval&include=weeks`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(full.meta.weeks).toHaveLength(5);
    expect(full.meta.answers_with_retrieval).toBeGreaterThan(0);
    for (const row of full.data) {
      expect(row.weeks).toHaveLength(5);
      expect(['none', 'retrieved', 'cited']).toContain(row.own_state);
    }
    const ascending = (await ok(`fanout-queries?${q}&min_support=1&sort=observations`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(ascending.data[0]?.observations).toBeLessThanOrEqual(ascending.data.at(-1)?.observations ?? 0);
    const found = (await ok(`fanout-queries?${q}&min_support=1&q=retainer`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(found.data.length).toBeGreaterThan(0);
    for (const row of found.data) expect(row.normalized_text).toContain('retainer');
    const cited = (await ok(`fanout-queries?${q}&min_support=1&include=retrieval&filter[own]=cited`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(cited.data.length).toBeGreaterThan(0);
    for (const row of cited.data) expect(row.own_state).toBe('cited');
    expect((await call(`fanout-queries?${q}&sort=nope`)).status).toBe(422);
  });

  it('keeps the overview, the prompts, the list and the detail in agreement', async () => {
    const overview = (await ok(`fanout-overview?${WINDOW}`)).body as unknown as Schemas['FanoutOverview'];
    const prompts = (await ok(`fanout-prompts?${q}`)).body;
    const rows = z.array(PROMPT_ROW).parse(prompts.data);
    expect(rows.reduce((total, row) => total + row.answers_with_fanout, 0)).toBe(overview.totals.answers_with_fanout);
    expect(rows.reduce((total, row) => total + row.answers, 0)).toBe(overview.totals.answers);
    const list = (await ok(`fanout-queries?${q}&min_support=1&include=retrieval`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(list.page.total).toBe(overview.totals.distinct_queries);
    expect(list.meta.answers_with_fanout).toBe(overview.totals.answers_with_fanout);
    const row = list.data[0];
    const detail = (
      await ok(`fanout-queries/detail?${WINDOW}&normalized_text=${encodeURIComponent(row?.normalized_text ?? '')}`)
    ).body as unknown as Schemas['FanoutQueryDetailResponse'];
    expect(detail.data.observations).toBe(row?.observations);
    expect(detail.data.own.retrieved).toBe(row?.own_retrieved);
    expect(detail.meta.answers).toBe(overview.totals.answers);
    expect(overview.engines.find((engine) => !engine.exposes_fanout)).toMatchObject({ answers_with_fanout: null });
  });

  it('answers 404 for a query nobody issued, 422 without its text, and 422 for a platform that shows no searches', async () => {
    expect((await call(`fanout-queries/detail?${WINDOW}&normalized_text=nothing+like+it`)).status).toBe(404);
    expect((await call(`fanout-queries/detail?${WINDOW}`)).status).toBe(422);
    for (const path of ['fanout-overview', 'fanout-prompts', 'retrieval-results']) {
      expect((await call(`${path}?${WINDOW}&filter[engine_code_in]=gemini_web`)).status, path).toBe(422);
    }
  });

  it('searches and sorts the prompts, and pages them', async () => {
    const sorted = z.array(PROMPT_ROW).parse((await ok(`fanout-prompts?${q}&sort=text`)).body.data);
    expect(sorted.map((row) => row.text)).toEqual(
      [...sorted.map((row) => row.text)].sort((a, b) => compare(a.toLowerCase(), b.toLowerCase())),
    );
    const found = z.array(PROMPT_ROW).parse((await ok(`fanout-prompts?${q}&filter[q]=ransomware`)).body.data);
    expect(found.length).toBeGreaterThan(0);
    const page = PAGE.parse((await ok(`fanout-prompts?${WINDOW}&limit=3&offset=3`)).body);
    expect(page.page.total).toBeGreaterThan(3);
  });

  it('lists the answers of one prompt, an empty page for an unknown prompt, and holds the limit and the required prompt', async () => {
    const prompts = z.array(PROMPT_ROW).parse((await ok(`fanout-prompts?${q}`)).body.data);
    const prompt = prompts[0];
    const answers = z
      .array(ANSWER_ROW)
      .parse((await ok(`fanout-answers?${WINDOW}&filter[prompt_id]=${prompt?.prompt_id ?? ''}&limit=50`)).body.data);
    expect(answers).toHaveLength(prompt?.answers ?? -1);
    expect(answers.filter((answer) => answer.fanout_count > 0)).toHaveLength(prompt?.answers_with_fanout ?? -1);
    expect(answers.some((answer) => answer.truncated)).toBeDefined();
    const unknown = PAGE.parse(
      (await ok(`fanout-answers?${WINDOW}&filter[prompt_id]=0192d1a8-e000-7a10-8e00-000000000999`)).body,
    );
    expect(unknown.page.total).toBe(0);
    expect((await call(`fanout-answers?${WINDOW}`)).status).toBe(422);
    expect((await call(`fanout-answers?${WINDOW}&filter[prompt_id]=${prompt?.prompt_id ?? ''}&limit=51`)).status).toBe(
      422,
    );
  });

  it('reads the retrieved domains and pages: roles, never cited, search, and the stored counts in meta', async () => {
    const domains = await ok(`retrieval-results?${q}`);
    const rows = z.array(RETRIEVAL_ROW).parse(domains.body.data);
    expect(rows.every((row) => row.pages !== undefined && row.url === undefined)).toBe(true);
    const meta = domains.body.meta as Schemas['RetrievalMeta'];
    expect(meta).toMatchObject({ level: 'domain', engine_codes: ['chatgpt_web'] });
    expect(meta.answers_not_stored).toBeGreaterThan(0);
    const own = z
      .array(RETRIEVAL_ROW)
      .parse((await ok(`retrieval-results?${q}&level=page&filter[domain_role]=own`)).body.data);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((row) => row.domain_role === 'own' && row.url !== undefined)).toBe(true);
    const mixed = z
      .array(RETRIEVAL_ROW)
      .parse((await ok(`retrieval-results?${q}&filter[domain_role]=own,competitor`)).body.data);
    expect(new Set(mixed.map((row) => row.domain_role))).toEqual(new Set(['own', 'competitor']));
    const never = z
      .array(RETRIEVAL_ROW)
      .parse((await ok(`retrieval-results?${q}&filter[cited]=never&sort=name`)).body.data);
    expect(never.length).toBeGreaterThan(0);
    expect(never.every((row) => row.cited === 0)).toBe(true);
    const found = z.array(RETRIEVAL_ROW).parse((await ok(`retrieval-results?${q}&q=rbi.org`)).body.data);
    expect(found.map((row) => row.registrable_domain)).toEqual(['rbi.org.in']);
    expect((await call(`retrieval-results?${q}&filter[cited]=always`)).status).toBe(422);
  });

  it('has an empty well-formed world for another project', async () => {
    const overview = (await ok(`fanout-overview?${WINDOW}`)).body as unknown as Schemas['FanoutOverview'];
    expect(overview.totals.answers).toBeGreaterThan(0);
    const other = (await get(`${FYNIX}/fanout-overview?${WINDOW}`)).body as unknown as Schemas['FanoutOverview'];
    expect(other.totals).toMatchObject({ answers: 0, answers_with_fanout: 0, fanout_mean: null, fanout_max: null });
    expect(other.histogram).toHaveLength(6);
    const list = (await get(`${FYNIX}/fanout-queries?${q}&include=retrieval`))
      .body as unknown as Schemas['FanoutQueryPage'];
    expect(list.data).toEqual([]);
  });
});
