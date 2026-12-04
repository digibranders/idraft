import { http, HttpResponse, type HttpHandler } from 'msw';

import { mock, problem } from '../respond';
import {
  cannCheck,
  cannConflicts,
  cannDetail,
  cannKeyword,
  cannPage,
  cannPairs,
  cannSwitchRow,
  cannSwitches,
} from '../cannibalization-fixture';
import type { CannKeyword, CannStripCell, Schemas } from '@/lib/api/types';

const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/cannibalization';
const BASE_DAYS = 30;
const END = Date.UTC(2026, 10, 26);
const DAY = 86_400_000;
const isoOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** The page letter a mock keyword has as its target after a write; a keyword not in it keeps the default story. */
const targets = new Map<string, 'a' | 'b' | null>();
/** The mock pages' addresses, as `mockKeywordRows` lists them. */
const PAGE_URLS = {
  'https://eventus.example/services/soc': 'a',
  'https://eventus.example/blog/soc-guide': 'b',
} as const;

/** Forgets every target a test or a visit set. */
export const resetMockTargets = (): void => targets.clear();

/** Keyword notes of the mocked app, by tracked keyword id, newest first; they last until the page is reloaded. */
type KeywordNote = Schemas['KeywordNote'];
const NOTES = '*/api/v1/workspaces/:workspace_id/projects/:project_id/tracked-keywords/:tracked_keyword_id/notes';
const notes = new Map<string, KeywordNote[]>();
const deleted = new Map<string, KeywordNote>();

export interface MockScope {
  device: 'desktop' | 'mobile';
  days: 14 | 30 | 90;
  /** A keyword group id, or `null` for every group. */
  group: string | null;
}

/** Which page ranks on day `index` of the 30 day story, and at what rank: the illustrative history of each keyword. */
type Day = { page: 'a' | 'b'; rank: number; together?: boolean } | null;
const SCENARIOS: Record<string, (index: number) => Day> = {
  'best soc service provider': (i) => (Math.floor(i / 3) % 2 === 0 ? { page: 'a', rank: 4 } : { page: 'b', rank: 11 }),
  'soc providers': () => ({ page: 'a', rank: 6, together: true }),
  'managed detection': (i) => (Math.floor(i / 4) % 2 === 0 ? { page: 'a', rank: 8 } : { page: 'b', rank: 8 }),
  'soc vendors': (i) => (i < 15 ? { page: 'a', rank: 9 } : { page: 'b', rank: 7 }),
  'mdr pricing': (i) => (i < 24 ? null : { page: 'a', rank: 14 }),
  // Too early for a verdict, but a second page ranked beside the first: an early sign
  'siem consulting': (i) => (i < 24 ? null : { page: 'a', rank: 9 }),
  // Far down the results pages the ranking page flips daily: too deep to judge, so its changes are not listed
  'soc monitoring tools': (i) => (i % 2 === 0 ? { page: 'a', rank: 44 } : { page: 'b', rank: 47 }),
};
const VERDICT: Record<string, CannKeyword['verdict']> = {
  'best soc service provider': 'likely',
  'soc providers': 'co_ranking',
  'managed detection': 'unstable',
  'soc vendors': 'none',
  'mdr pricing': 'insufficient',
  'siem consulting': 'insufficient',
  'soc monitoring tools': 'too_deep',
};
/** On a phone the story differs: another keyword is the likely case, and every rank sits a few places lower. */
const MOBILE_VERDICT: Record<string, CannKeyword['verdict']> = {
  ...VERDICT,
  'best soc service provider': 'unstable',
  'soc vendors': 'likely',
  'mdr pricing': 'none',
};
const MOBILE_RANK_OFFSET = 3;
/** The keywords that show an early sign while too early for a verdict. */
const EARLY_SIGNS = new Set(['siem consulting']);
/** Mobile over 14 days is a scope no keyword has a verdict in yet: the page says how far the checks have come. */
const noVerdicts = (scope: MockScope): boolean => scope.device === 'mobile' && scope.days === 14;
const NO_VERDICT_DEEP = 'soc monitoring tools';
const medianOf = (ranks: readonly number[]): number | null => {
  const sorted = [...ranks].sort((x, y) => x - y);
  const middle = sorted[Math.floor(sorted.length / 2)];
  return middle ?? null;
};

export const mockPeriod = (days: number): { from: string; to: string } => ({
  from: isoOf(END - (days - 1) * DAY),
  to: isoOf(END),
});

/** Stretches the 30 day story over any period: day `index` of `days` reads the story at the same point of its course. */
const storyIndex = (index: number, days: number): number =>
  Math.min(BASE_DAYS - 1, Math.floor((index * BASE_DAYS) / days));

const stripOf = (day: (index: number) => Day, scope: MockScope): CannStripCell[] =>
  Array.from({ length: scope.days }, (_, i) => {
    const date = isoOf(END - (scope.days - 1 - i) * DAY);
    const d = day(storyIndex(i, scope.days));
    const rank = d === null ? null : d.rank + (scope.device === 'mobile' ? MOBILE_RANK_OFFSET : 0);
    return d === null
      ? { date, kind: 'none', url_id: null, rank: null, together: false }
      : { date, kind: 'page', url_id: d.page, rank, together: d.together === true };
  });

/** The illustrative keywords for a scope. A group keeps some of them, so choosing a group changes what the page shows. */
export function mockKeywordRows(scope: MockScope): CannKeyword[] {
  const verdicts = scope.device === 'mobile' ? MOBILE_VERDICT : VERDICT;
  const seed = scope.group === null ? 0 : [...scope.group].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return Object.entries(SCENARIOS)
    .map(([text, day], index) => ({ text, day, index }))
    .filter(({ index }) => scope.group === null || (index + seed) % 2 === 0)
    .map(({ text, day, index }) => {
      const verdict: CannKeyword['verdict'] = noVerdicts(scope)
        ? text === NO_VERDICT_DEEP
          ? 'too_deep'
          : 'insufficient'
        : (verdicts[text] ?? 'none');
      const checks = verdict === 'insufficient' || noVerdicts(scope) ? 6 : scope.days;
      // A keyword with few checks has a strip only for the days it was checked, so the other days show as empty slots
      const strip = stripOf(day, scope).slice(-checks);
      const switches = (verdict === 'too_deep' ? [] : strip).flatMap((cell, i) => {
        const before = strip[i - 1];
        if (i === 0 || before?.url_id == null || cell.url_id == null || before.url_id === cell.url_id) return [];
        return [
          {
            date: cell.date,
            from_url_id: before.url_id,
            to_url_id: cell.url_id,
            rank_before: before.rank ?? 0,
            rank_after: cell.rank ?? 0,
            held_days: 3,
            is_flip_flop: false,
          },
        ];
      });
      const early = verdict === 'insufficient' && EARLY_SIGNS.has(text);
      const median = medianOf(strip.flatMap((cell) => (cell.rank === null ? [] : [cell.rank])));
      // Every other keyword has a target page (A), so the target marks and the target column have something to show
      const target = targets.has(text) ? (targets.get(text) ?? null) : index % 2 === 0 ? 'a' : null;
      const current = strip.at(-1)?.url_id ?? 'a';
      return cannKeyword(text, verdict, {
        // An inspector address holds no spaces, as the real ids (UUIDs) hold none
        tracked_keyword_id: text.replaceAll(' ', '-'),
        device: scope.device,
        volume: (scope.device === 'mobile' ? 1400 : 1900) - index * 300,
        checks,
        ranked_checks: checks,
        early_sign: early,
        best_median: median,
        second_page_checks: early ? 3 : verdict === 'insufficient' || verdict === 'too_deep' ? 0 : 14,
        pages: [
          cannPage('a', 'A', 28, {
            path: '/services/soc',
            url: 'https://eventus.example/services/soc',
            title: 'SOC as a service',
            is_target: target === 'a',
          }),
          cannPage('b', 'B', verdict === 'none' ? 15 : 14, {
            path: '/blog/soc-guide',
            url: 'https://eventus.example/blog/soc-guide',
            title: 'SOC guide for buyers',
            is_target: target === 'b',
          }),
        ],
        rank_gap: verdict === 'likely' ? 7 : 0,
        together_rate: verdict === 'co_ranking' ? 1 : 0,
        switch_rate: switches.length / scope.days,
        switches,
        flip_flops: 0,
        current_url_id: current,
        target_url_id: target,
        on_target: target === null ? null : current === target,
        current_rank: strip.at(-1)?.rank ?? 6,
        strip,
      });
    });
}

const scopeOf = (request: Request): MockScope => {
  const query = new URL(request.url).searchParams;
  const days = Number(query.get('days'));
  return {
    device: query.get('device') === 'mobile' ? 'mobile' : 'desktop',
    days: days === 14 || days === 90 ? days : 30,
    group: query.get('group_id'),
  };
};

/** An answer's meta for the scope asked: its period and device, the page's own. */
const metaOf = (scope: MockScope, total: number, collected?: number) => {
  const { from, to } = mockPeriod(scope.days);
  return {
    days: scope.days,
    device: scope.device,
    date_from: from,
    date_to: to,
    total,
    ...(collected === undefined ? {} : { checks_collected: collected }),
  };
};

/** Illustrative answers for the Cannibalization routes in the mocked app (the real routes are in the API). */
export const cannibalizationHandlers: HttpHandler[] = [
  mock('get', P, ({ request }) => {
    const scope = scopeOf(request);
    const verdict = new URL(request.url).searchParams.get('verdict') ?? 'conflicts';
    const all = mockKeywordRows(scope);
    const items = all.filter((row) =>
      verdict === 'all'
        ? true
        : verdict === 'conflicts'
          ? ['likely', 'co_ranking', 'unstable'].includes(row.verdict)
          : verdict === 'early'
            ? row.early_sign
            : row.verdict === verdict,
    );
    const body = cannConflicts(all);
    const collected = Math.max(0, ...all.map((row) => row.ranked_checks));
    return HttpResponse.json({
      data: { ...body, items, meta: { ...body.meta, ...metaOf(scope, items.length, collected) } },
    });
  }),
  mock('get', `${P}/pairs`, ({ request }) => {
    const scope = scopeOf(request);
    const body = cannPairs();
    return HttpResponse.json({ data: { ...body, meta: { ...body.meta, ...metaOf(scope, body.items.length) } } });
  }),
  mock('get', `${P}/switches`, ({ request }) => {
    const scope = scopeOf(request);
    const body = cannSwitches(
      mockKeywordRows(scope).flatMap((row) =>
        row.switches.map((event) =>
          cannSwitchRow(row.keyword, {
            tracked_keyword_id: row.tracked_keyword_id,
            event,
            left_target: row.target_url_id === event.from_url_id,
            rank_change: event.rank_before - event.rank_after,
            volume: row.volume,
          }),
        ),
      ),
    );
    return HttpResponse.json({ data: { ...body, meta: { ...body.meta, ...metaOf(scope, body.items.length) } } });
  }),
  mock('get', `${P}/keywords/{tracked_keyword_id}`, ({ request, params }) => {
    const scope = scopeOf(request);
    const row = mockKeywordRows({ ...scope, group: null }).find(
      (entry) => entry.tracked_keyword_id === params.tracked_keyword_id,
    );
    if (row === undefined) return problem(request, 'not_found');
    const checks = row.strip.map((cell) =>
      cell.url_id === null ? cannCheck(cell.date, {}) : cannCheck(cell.date, { [cell.url_id]: cell.rank ?? 0 }),
    );
    const detail = cannDetail(row, checks);
    const note_count = (notes.get(row.tracked_keyword_id) ?? []).length;
    return HttpResponse.json({ data: { ...detail, note_count, meta: { ...detail.meta, ...metaOf(scope, 1) } } });
  }),
  mock('get', `${P}/keywords/{tracked_keyword_id}/search-console`, () =>
    HttpResponse.json({
      data: {
        search_console: { state: 'ok', date_from: '2026-10-28', date_to: '2026-11-24' },
        pages: [
          { url_id: 'a', impressions: 900, clicks: 30, position: 4.3, impression_share: 0.75, click_share: 0.88 },
          { url_id: 'b', impressions: 300, clicks: 4, position: 11.6, impression_share: 0.25, click_share: 0.12 },
        ],
      },
    }),
  ),
  http.get(NOTES, ({ params }) => {
    const data = notes.get(String(params.tracked_keyword_id)) ?? [];
    return HttpResponse.json({ data, meta: { limit: 20, next_cursor: null, has_more: false, total: data.length } });
  }),
  http.post(NOTES, async ({ request, params }) => {
    const id = String(params.tracked_keyword_id);
    const { body } = (await request.json()) as { body: string };
    const note: KeywordNote = {
      id: `note-${String(Date.now())}`,
      author: { id: 'mock-user', name: 'You' },
      body,
      mentions: [],
      created_at: new Date().toISOString(),
      edited_at: null,
      can_edit: true,
      can_delete: true,
    };
    notes.set(id, [note, ...(notes.get(id) ?? [])]);
    return HttpResponse.json({ data: note }, { status: 201 });
  }),
  http.patch(`${NOTES}/:note_id`, async ({ request, params }) => {
    const id = String(params.tracked_keyword_id);
    const { body } = (await request.json()) as { body: string };
    const note = (notes.get(id) ?? []).find((entry) => entry.id === params.note_id);
    if (note === undefined) return problem(request, 'not_found');
    const changed = { ...note, body, edited_at: new Date().toISOString() };
    notes.set(
      id,
      (notes.get(id) ?? []).map((entry) => (entry.id === note.id ? changed : entry)),
    );
    return HttpResponse.json({ data: changed });
  }),
  http.delete(`${NOTES}/:note_id`, ({ params }) => {
    const id = String(params.tracked_keyword_id);
    const note = (notes.get(id) ?? []).find((entry) => entry.id === params.note_id);
    if (note !== undefined) deleted.set(note.id, note);
    notes.set(
      id,
      (notes.get(id) ?? []).filter((entry) => entry.id !== params.note_id),
    );
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(`${NOTES}/:note_id/restore`, ({ request, params }) => {
    const id = String(params.tracked_keyword_id);
    const note = deleted.get(String(params.note_id));
    if (note === undefined) return problem(request, 'not_found');
    deleted.delete(note.id);
    notes.set(id, [note, ...(notes.get(id) ?? [])]);
    return HttpResponse.json({ data: note });
  }),
];

/**
 * The target write of the keyword inspector in the mocked app: `PATCH .../tracked-keywords/{id}` with `target_url`.
 * It answers for the illustrative keywords of this file only; any other id goes on to the Keywords handlers.
 */
export const cannibalizationTargetHandlers: HttpHandler[] = [
  http.patch(
    '*/api/v1/workspaces/:workspace_id/projects/:project_id/tracked-keywords/:tracked_keyword_id',
    async ({ request, params }) => {
      const id = String(params.tracked_keyword_id);
      const row = mockKeywordRows({ device: 'desktop', days: BASE_DAYS, group: null }).find(
        (entry) => entry.tracked_keyword_id === id,
      );
      if (row === undefined) return undefined;
      const body: unknown = await request.json();
      const url =
        typeof body === 'object' && body !== null && 'target_url' in body
          ? (body as { target_url: unknown }).target_url
          : undefined;
      if (url === null) targets.set(row.keyword, null);
      else if (typeof url === 'string' && url in PAGE_URLS)
        targets.set(row.keyword, PAGE_URLS[url as keyof typeof PAGE_URLS]);
      else return problem(request, 'validation_failed');
      return HttpResponse.json({ data: { tracked_keyword_id: id, target_url: url } });
    },
  ),
];
