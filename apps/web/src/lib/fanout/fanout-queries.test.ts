import { describe, expect, it } from 'vitest';

import {
  ANSWERS_PAGE_MAX,
  DEFAULT_MIN_SUPPORT,
  EngineNotExposedError,
  MIN_SUPPORT_RANGE,
  PAGE_MAX,
  PREVIOUS_LIMIT,
  fanoutAnswersQuery,
  fanoutDetailQuery,
  fanoutOverviewQuery,
  fanoutPromptsQuery,
  fanoutQuery,
  projectEnginesQuery,
  retrievalQuery,
} from './fanout-queries';
import type { FanoutFilters } from './types';
import { ENGINE_FACTS } from '@/mocks/prompt-fixtures';
import type { SourceScope } from '@/lib/citations/types';

const scope: SourceScope = { workspaceId: 'w-1', projectId: 'p-1' };
const FILTERS: FanoutFilters = { from: '2026-10-16', to: '2026-11-12', engine: ENGINE_FACTS.chatgpt_web };
const OPTIONS = { minSupport: 2, limit: 10 };

/** The query values of a key: its last element. */
const queryOf = (key: readonly unknown[]): unknown => key.at(-1);

describe('fanoutQuery', () => {
  it('sends the window, one engine, min_support and limit', () => {
    const query = fanoutQuery(scope, FILTERS, OPTIONS);
    expect(query.queryKey.slice(0, -1)).toEqual(['ws', 'w-1', 'p', 'p-1', 'ai', 'fanout-queries']);
    expect(queryOf(query.queryKey)).toEqual({
      from: '2026-10-16',
      to: '2026-11-12',
      'filter[engine_code_in]': ['chatgpt_web'],
      min_support: 2,
      limit: 10,
    });
  });

  it('sends filter[prompt_id], filter[term], filter[country_iso] and include_branded only when set', () => {
    const asked = fanoutQuery(
      scope,
      { ...FILTERS, promptId: 'prompt-1', term: 'term-1', country: 'DE', includeBranded: true },
      OPTIONS,
    );
    expect(queryOf(asked.queryKey)).toMatchObject({
      'filter[prompt_id]': 'prompt-1',
      'filter[term]': 'term-1',
      'filter[country_iso]': 'DE',
      include_branded: true,
    });
    const plain = queryOf(fanoutQuery(scope, { ...FILTERS, includeBranded: false }, OPTIONS).queryKey);
    for (const name of ['filter[prompt_id]', 'filter[term]', 'filter[country_iso]', 'include_branded']) {
      expect(plain).not.toHaveProperty(name);
    }
  });

  it('sends include=topics only when asked', () => {
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, topics: true }).queryKey)).toHaveProperty('include', [
      'topics',
    ]);
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, topics: false }).queryKey)).not.toHaveProperty('include');
    expect(queryOf(fanoutQuery(scope, FILTERS, OPTIONS).queryKey)).not.toHaveProperty('include');
    // A topics read is its own cache entry
    expect(fanoutQuery(scope, FILTERS, { ...OPTIONS, topics: true }).queryKey).not.toEqual(
      fanoutQuery(scope, FILTERS, OPTIONS).queryKey,
    );
  });

  it('never sends offset 0, and sends a later one', () => {
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, offset: 0 }).queryKey)).not.toHaveProperty('offset');
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, offset: 50 }).queryKey)).toHaveProperty('offset', 50);
  });

  it('keeps one key per request: the same filters are one entry, another minimum or project is another', () => {
    const key = fanoutQuery(scope, FILTERS, OPTIONS).queryKey;
    expect(fanoutQuery(scope, { ...FILTERS }, { ...OPTIONS }).queryKey).toEqual(key);
    expect(fanoutQuery(scope, FILTERS, { ...OPTIONS, minSupport: 1 }).queryKey).not.toEqual(key);
    expect(fanoutQuery({ ...scope, projectId: 'p-2' }, FILTERS, OPTIONS).queryKey).not.toEqual(key);
  });

  it('no engine key is named for a non-exposing engine: the builder throws a specific error', () => {
    for (const code of ['gemini_web', 'google_ai_mode'] as const) {
      const call = (): unknown => fanoutQuery(scope, { ...FILTERS, engine: ENGINE_FACTS[code] }, OPTIONS);
      expect(call).toThrow(EngineNotExposedError);
      expect(call).toThrow(code);
    }
  });

  it('has the limits of the route', () => {
    expect(DEFAULT_MIN_SUPPORT).toBe(2);
    expect(MIN_SUPPORT_RANGE).toEqual({ min: 1, max: 1000 });
    expect(PAGE_MAX).toBe(200);
    expect(PREVIOUS_LIMIT).toBe(PAGE_MAX);
  });
});

describe('projectEnginesQuery', () => {
  it('is the engines of the project, under the project and not under ai', () => {
    const query = projectEnginesQuery(scope);
    expect(query.queryKey).toEqual(['ws', 'w-1', 'p', 'p-1', 'engines', {}]);
  });
});

const WINDOW = {
  from: '2026-10-16',
  to: '2026-11-12',
  'filter[engine_code_in]': ['chatgpt_web'],
};
const AI_KEY = ['ws', 'w-1', 'p', 'p-1', 'ai'];
const OTHER_ENGINES = ['gemini_web', 'google_ai_mode'] as const;

/** A read that names an engine that does not show its searches is a bug of the screen, not a request. */
function expectNoOtherEngine(read: (filters: FanoutFilters) => unknown): void {
  for (const code of OTHER_ENGINES) {
    const call = (): unknown => read({ ...FILTERS, engine: ENGINE_FACTS[code] });
    expect(call).toThrow(EngineNotExposedError);
    expect(call).toThrow(code);
  }
}

describe('fanoutQuery page parameters', () => {
  it('sends sort, q, filter[own] and include in the order topics, retrieval, weeks', () => {
    const asked = queryOf(
      fanoutQuery(scope, FILTERS, {
        ...OPTIONS,
        sort: '-last_seen_at',
        search: ' soc ',
        own: 'retrieved',
        topics: true,
        retrieval: true,
        weeks: true,
      }).queryKey,
    );
    expect(asked).toMatchObject({
      sort: '-last_seen_at',
      q: 'soc',
      'filter[own]': 'retrieved',
      include: ['topics', 'retrieval', 'weeks'],
    });
  });

  it('leaves out what is unset: a blank search, a sort the route does not know, a false include', () => {
    const asked = queryOf(
      fanoutQuery(scope, FILTERS, { ...OPTIONS, sort: 'bogus', search: '  ', retrieval: false, weeks: false }).queryKey,
    );
    for (const name of ['sort', 'q', 'filter[own]', 'include']) expect(asked).not.toHaveProperty(name);
  });

  it('keeps include=topics alone as ["topics"], and sends retrieval or weeks alone', () => {
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, topics: true }).queryKey)).toHaveProperty('include', [
      'topics',
    ]);
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, retrieval: true }).queryKey)).toHaveProperty('include', [
      'retrieval',
    ]);
    expect(queryOf(fanoutQuery(scope, FILTERS, { ...OPTIONS, weeks: true }).queryKey)).toHaveProperty('include', [
      'weeks',
    ]);
  });
});

describe('fanoutDetailQuery', () => {
  it('reads the detail path with the normalized text and the window', () => {
    const query = fanoutDetailQuery(scope, FILTERS, 'managed soc providers india');
    expect(query.queryKey.slice(0, -1)).toEqual([...AI_KEY, 'fanout-queries', 'detail']);
    expect(queryOf(query.queryKey)).toEqual({ ...WINDOW, normalized_text: 'managed soc providers india' });
  });

  it('sends the prompt, term, market and branded scope only when set', () => {
    const asked = queryOf(
      fanoutDetailQuery(
        scope,
        { ...FILTERS, promptId: 'prompt-1', term: 'term-1', country: 'IN', includeBranded: true },
        'x',
      ).queryKey,
    );
    expect(asked).toMatchObject({
      'filter[prompt_id]': 'prompt-1',
      'filter[term]': 'term-1',
      'filter[country_iso]': 'IN',
      include_branded: true,
    });
    const plain = queryOf(fanoutDetailQuery(scope, FILTERS, 'x').queryKey);
    for (const name of ['filter[prompt_id]', 'filter[term]', 'filter[country_iso]', 'include_branded']) {
      expect(plain).not.toHaveProperty(name);
    }
  });

  it('is another entry per text, and throws for an engine that shows no searches', () => {
    expect(fanoutDetailQuery(scope, FILTERS, 'a').queryKey).not.toEqual(
      fanoutDetailQuery(scope, FILTERS, 'b').queryKey,
    );
    expectNoOtherEngine((filters) => fanoutDetailQuery(scope, filters, 'a'));
  });
});

describe('fanoutPromptsQuery', () => {
  it('reads the prompts path with the window and the page', () => {
    const query = fanoutPromptsQuery(scope, FILTERS, { limit: 50 });
    expect(query.queryKey.slice(0, -1)).toEqual([...AI_KEY, 'fanout-prompts']);
    expect(queryOf(query.queryKey)).toEqual({ ...WINDOW, limit: 50 });
  });

  it('sends the sort, filter[q] and offset only when set, and never offset 0', () => {
    expect(
      queryOf(
        fanoutPromptsQuery(scope, FILTERS, { limit: 20, offset: 40, sort: '-fanout_mean', search: ' mdr ' }).queryKey,
      ),
    ).toMatchObject({ limit: 20, offset: 40, sort: '-fanout_mean', 'filter[q]': 'mdr' });
    const plain = queryOf(
      fanoutPromptsQuery(scope, FILTERS, { limit: 20, offset: 0, sort: 'nope', search: '' }).queryKey,
    );
    for (const name of ['offset', 'sort', 'filter[q]', 'q']) expect(plain).not.toHaveProperty(name);
  });

  it('throws for an engine that shows no searches', () => {
    expectNoOtherEngine((filters) => fanoutPromptsQuery(scope, filters, { limit: 10 }));
  });
});

describe('fanoutAnswersQuery', () => {
  const FOR_PROMPT = { ...FILTERS, promptId: 'prompt-1' };

  it('reads the answers path of one prompt', () => {
    const query = fanoutAnswersQuery(scope, FOR_PROMPT, { limit: 20 });
    expect(query.queryKey.slice(0, -1)).toEqual([...AI_KEY, 'fanout-answers']);
    expect(queryOf(query.queryKey)).toEqual({ ...WINDOW, 'filter[prompt_id]': 'prompt-1', limit: 20 });
  });

  it('sends a later offset only, and holds the route page limit', () => {
    expect(queryOf(fanoutAnswersQuery(scope, FOR_PROMPT, { limit: 20, offset: 20 }).queryKey)).toHaveProperty(
      'offset',
      20,
    );
    expect(queryOf(fanoutAnswersQuery(scope, FOR_PROMPT, { limit: 20, offset: 0 }).queryKey)).not.toHaveProperty(
      'offset',
    );
    expect(() => fanoutAnswersQuery(scope, FOR_PROMPT, { limit: ANSWERS_PAGE_MAX + 1 })).toThrow(RangeError);
  });

  it('throws for an engine that shows no searches', () => {
    expectNoOtherEngine((filters) => fanoutAnswersQuery(scope, { ...filters, promptId: 'prompt-1' }, { limit: 20 }));
  });
});

describe('retrievalQuery', () => {
  it('reads the retrieval path at the level asked', () => {
    const query = retrievalQuery(scope, FILTERS, { level: 'domain', limit: 8 });
    expect(query.queryKey.slice(0, -1)).toEqual([...AI_KEY, 'retrieval-results']);
    expect(queryOf(query.queryKey)).toEqual({ ...WINDOW, level: 'domain', limit: 8 });
    expect(queryOf(retrievalQuery(scope, FILTERS, { level: 'page', limit: 8 }).queryKey)).toHaveProperty(
      'level',
      'page',
    );
  });

  it('sends the role as a list, filter[cited]=never, sort, q and offset only when set', () => {
    const asked = queryOf(
      retrievalQuery(scope, FILTERS, {
        level: 'page',
        role: 'competitor',
        neverCited: true,
        sort: '-fanout_queries',
        search: 'rbi',
        limit: 50,
        offset: 50,
      }).queryKey,
    );
    expect(asked).toMatchObject({
      'filter[domain_role]': ['competitor'],
      'filter[cited]': 'never',
      sort: '-fanout_queries',
      q: 'rbi',
      offset: 50,
    });
    const plain = queryOf(
      retrievalQuery(scope, FILTERS, { level: 'domain', neverCited: false, sort: 'nope', search: ' ', limit: 8 })
        .queryKey,
    );
    for (const name of ['filter[domain_role]', 'filter[cited]', 'sort', 'q', 'offset']) {
      expect(plain).not.toHaveProperty(name);
    }
  });

  it('does not send the market, which the route does not take', () => {
    expect(
      queryOf(retrievalQuery(scope, { ...FILTERS, country: 'IN' }, { level: 'domain', limit: 8 }).queryKey),
    ).not.toHaveProperty('filter[country_iso]');
  });

  it('throws for an engine that shows no searches', () => {
    expectNoOtherEngine((filters) => retrievalQuery(scope, filters, { level: 'domain', limit: 8 }));
  });
});

describe('fanoutOverviewQuery', () => {
  it('reads the overview path with the window and the engine only', () => {
    const query = fanoutOverviewQuery(scope, FILTERS);
    expect(query.queryKey.slice(0, -1)).toEqual([...AI_KEY, 'fanout-overview']);
    expect(queryOf(query.queryKey)).toEqual(WINDOW);
  });

  it('sends the prompt, term and branded scope only when set', () => {
    expect(
      queryOf(fanoutOverviewQuery(scope, { ...FILTERS, promptId: 'prompt-1', includeBranded: true }).queryKey),
    ).toEqual({ ...WINDOW, 'filter[prompt_id]': 'prompt-1', include_branded: true });
  });

  it('throws for an engine that shows no searches', () => {
    expectNoOtherEngine((filters) => fanoutOverviewQuery(scope, filters));
  });
});
