import { describe, expect, it } from 'vitest';

import { fanoutWorldOf } from './fanout-page';
import {
  answerRows,
  answersIn,
  overviewOf,
  promptRows,
  queryDetail,
  queryRows,
  retrievalRows,
  weeksOf,
  type ListArgs,
  type Platforms,
  type ReadScope,
} from './fanout-page-reads';
import { EVENTUS_WORLD } from '../ai-prompt-world';

const NOW = Date.parse('2026-11-12T12:00:00Z');
const world = fanoutWorldOf(EVENTUS_WORLD.projectId, NOW);
const SCOPE: ReadScope = {
  from: '2026-10-16',
  to: '2026-11-12',
  promptId: null,
  termIds: null,
  country: null,
  includeBranded: false,
};
const PLATFORMS: Platforms = { engineCodes: ['chatgpt_web'], enginesWithout: ['gemini_web'], timezone: 'Asia/Kolkata' };
const ARGS: ListArgs = {
  minSupport: 1,
  sort: '-observations',
  q: '',
  own: null,
  retrieval: true,
  weeks: true,
  topics: false,
};
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

const answers = answersIn(world, SCOPE, PLATFORMS);
const rows = queryRows(world, answers, SCOPE, ARGS);
const prompts = promptRows(world, answers, '', '-answers_with_fanout');
const overview = overviewOf(world, answers, SCOPE, PLATFORMS);

describe('the fan-out world', () => {
  it('is the Eventus project: 12 prompts, 3 to 4 months of runs, ChatGPT only, the same on every read', () => {
    expect(world.prompts).toHaveLength(12);
    expect(world.pages.length).toBeGreaterThanOrEqual(30);
    expect(new Set(world.pages.map((page) => page.domain)).size).toBeGreaterThanOrEqual(14);
    expect(fanoutWorldOf(EVENTUS_WORLD.projectId, NOW + 3_600_000)).toBe(world);
    expect(world.answers.every((answer) => answer.date <= '2026-11-12')).toBe(true);
    for (const text of world.pages.map((page) => page.url)) expect(text).not.toMatch(/northwind/i);
  });

  it('is empty for another project, with six zero buckets and no mean', () => {
    const empty = fanoutWorldOf('not-eventus', NOW);
    const none = answersIn(empty, SCOPE, PLATFORMS);
    const read = overviewOf(empty, none, SCOPE, PLATFORMS);
    expect(none).toEqual([]);
    expect(read.histogram.map((bucket) => bucket.answers)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(read.totals).toMatchObject({ answers: 0, fanout_mean: null, fanout_max: null, distinct_queries: 0 });
  });

  it('leaves out the branded prompt unless asked, and a named prompt is read whether it is branded or not', () => {
    const branded = world.prompts.find((prompt) => prompt.branded);
    expect(branded).toBeDefined();
    expect(answers.some((answer) => answer.promptId === branded?.id)).toBe(false);
    const withBranded = answersIn(world, { ...SCOPE, includeBranded: true }, PLATFORMS);
    expect(withBranded.length).toBeGreaterThan(answers.length);
    expect(answersIn(world, { ...SCOPE, promptId: branded?.id ?? '' }, PLATFORMS).length).toBeGreaterThan(0);
  });
});

describe('the totals equal what the rows add up to', () => {
  it('overview answers and searches are the sums of the prompt rows and of the weeks', () => {
    expect(overview.totals.answers).toBe(answers.length);
    expect(sum(prompts.map((row) => row.answers))).toBe(overview.totals.answers);
    expect(sum(prompts.map((row) => row.answers_with_fanout))).toBe(overview.totals.answers_with_fanout);
    expect(sum(overview.weeks.map((week) => week.answers))).toBe(overview.totals.answers);
    expect(sum(overview.weeks.map((week) => week.answers_with_fanout))).toBe(overview.totals.answers_with_fanout);
    expect(sum(overview.histogram.map((bucket) => bucket.answers))).toBe(overview.totals.answers);
    expect(overview.histogram[0]?.answers).toBe(overview.totals.answers - overview.totals.answers_with_fanout);
    expect(sum(prompts.map((row) => row.own_retrieved))).toBe(overview.totals.own_retrieved);
    expect(sum(prompts.map((row) => row.own_cited))).toBe(overview.totals.own_cited);
  });

  it('the distinct queries are the rows of the list at one answer', () => {
    expect(rows).toHaveLength(overview.totals.distinct_queries);
    expect(overview.queries_scanned).toBe(overview.totals.distinct_queries);
  });

  it('the weeks line up: the window has its Mondays, and every row counts them in the same order', () => {
    expect(weeksOf(SCOPE.from, SCOPE.to)).toEqual([
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
    ]);
    expect(overview.weeks.map((week) => week.week_start)).toEqual(weeksOf(SCOPE.from, SCOPE.to));
    for (const row of rows) {
      expect(row.weeks).toHaveLength(5);
      expect(sum(row.weeks ?? [])).toBe(row.observations);
    }
  });

  it('a platform that does not show its searches has null fan-out columns, and ChatGPT sums its prompts', () => {
    const [chatgpt, gemini] = overview.engines;
    expect(chatgpt).toMatchObject({ engine_code: 'chatgpt_web', exposes_fanout: true, answers: answers.length });
    expect(chatgpt?.answers_with_fanout).toBe(overview.totals.answers_with_fanout);
    expect(gemini).toMatchObject({ exposes_fanout: false, answers_with_fanout: null, fanout_mean: null });
  });
});

describe('the query detail agrees with the list row', () => {
  it('has the same answers, own counts, weeks and pages for every query', () => {
    for (const row of rows) {
      const detail = queryDetail(world, answers, SCOPE, row.normalized_text);
      expect(detail, row.normalized_text).not.toBeNull();
      expect(detail?.observations).toBe(row.observations);
      expect(detail?.own).toMatchObject({
        answers: row.observations,
        retrieved: row.own_retrieved,
        cited: row.own_cited,
      });
      expect(detail?.weeks.map((week) => week.observations)).toEqual(row.weeks);
      expect(sum(detail?.prompts.map((prompt) => prompt.observations) ?? [])).toBeGreaterThanOrEqual(row.observations);
      expect(detail?.prompts.length).toBe(row.prompts);
      expect(Math.min(20, row.pages_retrieved ?? 0)).toBe(detail?.pages.length);
      expect(detail?.own.answers_with_retrieval).toBeLessThanOrEqual(row.observations);
    }
  });

  it('is null for a text no answer issued', () => {
    expect(queryDetail(world, answers, SCOPE, 'no such query')).toBeNull();
  });
});

describe('the cases the page needs exist in the default window', () => {
  it('has answers without a search, a truncated answer and answers whose pages are not stored', () => {
    expect(overview.histogram[0]?.answers).toBeGreaterThan(0);
    expect(overview.totals.answers_truncated).toBeGreaterThan(0);
    expect(overview.totals.answers_not_stored).toBeGreaterThan(0);
    expect(overview.totals.answers_with_retrieval).toBeLessThan(overview.totals.answers_with_fanout);
  });

  it('has a prompt with a null mean and one with a null stable count', () => {
    expect(prompts.some((row) => row.fanout_mean === null && row.top_query === null)).toBe(true);
    expect(prompts.some((row) => row.fanout_mean !== null && row.stable_queries === null)).toBe(true);
  });

  it('has rows with each own state, and new queries only in the recent weeks', () => {
    const states = new Set(rows.map((row) => row.own_state));
    expect(states).toEqual(new Set(['cited', 'retrieved', 'none']));
    const before = new Set(
      queryRows(
        world,
        answersIn(world, { ...SCOPE, from: '2026-09-18', to: '2026-10-15' }, PLATFORMS),
        SCOPE,
        ARGS,
      ).map((row) => row.normalized_text),
    );
    const added = rows.filter((row) => !before.has(row.normalized_text));
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThan(rows.length);
  });

  it('has own, competitor and other domains, a never cited domain and a never cited page', () => {
    const domains = retrievalRows(world, answers, {
      level: 'domain',
      roles: [],
      neverCited: false,
      q: '',
      sort: '-retrieved',
    });
    expect(new Set(domains.map((row) => row.domain_role))).toEqual(new Set(['own', 'competitor', 'third_party']));
    expect(domains.some((row) => row.cited === 0)).toBe(true);
    const pages = retrievalRows(world, answers, {
      level: 'page',
      roles: [],
      neverCited: true,
      q: '',
      sort: '-retrieved',
    });
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every((row) => row.cited === 0 && row.url !== undefined)).toBe(true);
    expect(domains.map((row) => row.retrieved)).toEqual([...domains.map((row) => row.retrieved)].sort((a, b) => b - a));
  });

  it('counts an answer that cited your site as having retrieved it, listed or not', () => {
    const unlisted = answers.filter(
      (answer) => answer.listed && answer.retrieved.length === 0 && answer.cited.length > 0,
    );
    // Such an answer counts as retrieving your site in the totals, though no page of it is stored
    for (const answer of unlisted) {
      const only = promptRows(world, [answer], '', 'text')[0];
      expect(only?.own_retrieved).toBe(answer.cited.some((page) => world.pages[page]?.role === 'own') ? 1 : 0);
    }
  });
});

describe('the answers of a prompt', () => {
  it('are newest first, with the stored queries and the own flags', () => {
    const prompt = world.prompts[0];
    const mine = answersIn(world, { ...SCOPE, promptId: prompt?.id ?? '' }, PLATFORMS);
    const list = answerRows(world, mine);
    expect(list).toHaveLength(mine.length);
    expect(list.map((row) => row.observed_at)).toEqual([...list.map((row) => row.observed_at)].sort().reverse());
    expect(list.every((row) => row.fanout_count >= row.queries.length)).toBe(true);
  });
});
