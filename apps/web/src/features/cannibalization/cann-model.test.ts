import { describe, expect, it } from 'vitest';

import {
  chipCount,
  countChange,
  daySlots,
  effectiveShow,
  evidenceLine,
  filterKeywords,
  filterSwitches,
  filterSwitchKeywords,
  hasVerdict,
  hiddenPages,
  isKeywordGone,
  messageKey,
  pageToken,
  pagesColumnWidth,
  parseCann,
  periodRange,
  shownPages,
  stripFacts,
  switchCounts,
  tooEarly,
  targetStatus,
  truncation,
  writeCann,
} from './cann-model';
import type { CannKeyword, CannPage, CannSwitchRow } from '@/lib/api/types';
import { cannKeyword, cannPage } from '@/mocks/cannibalization-fixture';

const page = cannPage;
const keyword = cannKeyword;

const ROWS = [
  keyword('alpha', 'likely'),
  keyword('beta', 'co_ranking'),
  keyword('gamma', 'unstable'),
  keyword('delta', 'none'),
  keyword('epsilon', 'unranked'),
  keyword('zeta', 'insufficient'),
];

const names = (rows: readonly CannKeyword[]): string[] => rows.map((row) => row.keyword);
const filters = { show: 'conflicts', search: '', pair: '' } as const;

describe('parseCann and writeCann', () => {
  it('reads the defaults from an empty address and writes nothing back', () => {
    const state = parseCann({}, 'cannibalization');
    expect(state).toMatchObject({
      device: 'desktop',
      days: 30,
      view: 'keywords',
      show: 'conflicts',
      switchedOnly: true,
    });
    expect(Object.values(writeCann(state, 'cannibalization')).every((value) => value === null)).toBe(true);
  });

  it('opens Switching on Changes and keeps By keyword as the only other view', () => {
    expect(parseCann({}, 'switching').view).toBe('changes');
    expect(parseCann({ view: 'keywords' }, 'switching').view).toBe('keywords');
    expect(parseCann({ view: 'pairs' }, 'switching').view).toBe('changes');
    expect(writeCann(parseCann({ view: 'keywords' }, 'switching'), 'switching').view).toBe('keywords');
  });

  it('drops values that do not read: an unknown period, a group that is no id, a half pair', () => {
    const state = parseCann({ days: '45', group: 'seo', pair: 'a|', device: 'tablet' }, 'cannibalization');
    expect(state).toMatchObject({ days: 30, group: 'all', pair: '', device: 'desktop' });
  });

  it('round trips a scope', () => {
    const group = '0a1b2c3d-0000-4000-8000-123456789abc';
    const state = parseCann(
      { device: 'mobile', days: '90', group, show: 'likely', pair: 'a|b', switched: 'all' },
      'cannibalization',
    );
    expect(writeCann(state, 'cannibalization')).toMatchObject({
      device: 'mobile',
      days: '90',
      group,
      show: 'likely',
      pair: 'a|b',
      switched: 'all',
    });
  });
});

describe('filterKeywords', () => {
  it('shows the conflicts: likely, co-ranking and unstable', () => {
    expect(names(filterKeywords(ROWS, filters))).toEqual(['alpha', 'beta', 'gamma']);
  });
  it('shows every ranked keyword for All keywords, and one verdict for its chip', () => {
    expect(names(filterKeywords(ROWS, { ...filters, show: 'all' }))).toEqual([
      'alpha',
      'beta',
      'gamma',
      'delta',
      'zeta',
    ]);
    expect(names(filterKeywords(ROWS, { ...filters, show: 'unstable' }))).toEqual(['gamma']);
  });
  it('searches the keyword text without case', () => {
    expect(names(filterKeywords(ROWS, { ...filters, search: 'ALP' }))).toEqual(['alpha']);
  });
  it('keeps the keywords where both pages of a pair ranked enough checks', () => {
    // page b ranked only twice on every row, so no keyword has both
    expect(filterKeywords(ROWS, { ...filters, pair: 'a|b' })).toEqual([]);
    const both = [keyword('both', 'likely', { pages: [page('a', 'A'), page('b', 'B', 5)] })];
    expect(names(filterKeywords(both, { ...filters, pair: 'a|b' }))).toEqual(['both']);
  });
});

describe('filterSwitchKeywords', () => {
  const event = {
    date: '2026-11-01',
    from_url_id: 'a',
    to_url_id: 'b',
    rank_before: 3,
    rank_after: 4,
    held_days: 5,
    is_flip_flop: false,
  };
  const rows = [keyword('moved', 'none', { switches: [event] }), keyword('still', 'none'), keyword('off', 'unranked')];
  it('keeps the keywords that switched, or every ranked one', () => {
    expect(names(filterSwitchKeywords(rows, { search: '', switchedOnly: true }))).toEqual(['moved']);
    expect(names(filterSwitchKeywords(rows, { search: '', switchedOnly: false }))).toEqual(['moved', 'still']);
  });
});

describe('the Changes filters', () => {
  const row = (name: string, patch: Partial<CannSwitchRow>, flip = false): CannSwitchRow => ({
    tracked_keyword_id: name,
    keyword: name,
    volume: 1,
    event: {
      date: '2026-11-01',
      from_url_id: 'a',
      to_url_id: 'b',
      rank_before: 5,
      rank_after: 4,
      held_days: 3,
      is_flip_flop: flip,
    },
    rank_change: 0,
    left_target: false,
    from_title: null,
    to_title: null,
    from_url: 'https://example.com/a',
    to_url: 'https://example.com/b',
    ...patch,
  });
  const rows = [
    row('up', { rank_change: 2 }),
    row('down', { rank_change: -3, left_target: true }),
    row('flop', {}, true),
  ];
  it('filters by what the new page did to the rank, flip-flops and the target', () => {
    const pick = (sw: Parameters<typeof filterSwitches>[1]['sw']): string[] =>
      filterSwitches(rows, { sw, search: '' }).map((entry) => entry.keyword);
    expect(pick('improved')).toEqual(['up']);
    expect(pick('dropped')).toEqual(['down']);
    expect(pick('flip_flop')).toEqual(['flop']);
    expect(pick('left_target')).toEqual(['down']);
    expect(pick('all')).toEqual(['up', 'down', 'flop']);
  });
  it('counts each chip over the rows the search leaves', () => {
    expect(switchCounts(rows, '')).toEqual({ all: 3, flip_flop: 1, improved: 1, dropped: 1, left_target: 1 });
    expect(switchCounts(rows, 'up')).toEqual({ all: 1, flip_flop: 0, improved: 1, dropped: 0, left_target: 0 });
  });
});

describe('countChange', () => {
  it('is a signed number against the period before', () => {
    expect(countChange({ value: 12, before: 9 }, true)).toEqual({ text: '+3', before: 9 });
    expect(countChange({ value: 4, before: 9 }, true)?.text).toBe('−5');
  });
  it('is nothing when unchanged, unknown, or the period before has no keyword with enough checks', () => {
    expect(countChange({ value: 4, before: 4 }, true)).toBeNull();
    expect(countChange({ value: 4, before: null }, true)).toBeNull();
    expect(countChange({ value: 4, before: 2 }, false)).toBeNull();
  });
});

describe('pages and strips', () => {
  it('colors the letters A to F and any other page with the shared color', () => {
    expect(pageToken('A')).toBe('chart-1');
    expect(pageToken('F')).toBe('chart-6');
    expect(pageToken('+')).toBe('chart-other');
    expect(pageToken('AB')).toBe('chart-other');
  });
  it('names the pages of a keyword that ranked on at least 3 checks', () => {
    expect(shownPages(keyword('k', 'likely')).map((entry) => entry.letter)).toEqual(['A']);
  });
  it('counts the checks per page and the switches for the text alternative', () => {
    const row = keyword('k', 'likely', {
      strip: [
        { date: '2026-11-01', kind: 'page', url_id: 'a', rank: 3, together: false },
        { date: '2026-11-02', kind: 'page', url_id: 'b', rank: 4, together: false },
        { date: '2026-11-03', kind: 'page', url_id: 'a', rank: 3, together: false },
        { date: '2026-11-04', kind: 'unreadable', url_id: null, rank: null, together: false },
      ],
    });
    expect(stripFacts(row)).toEqual({
      pages: [
        { letter: 'A', path: '/a', checks: 2 },
        { letter: 'B', path: '/b', checks: 1 },
      ],
      checks: 4,
      switches: 0,
    });
  });
});

describe('pagesColumnWidth', () => {
  const wide = (path: string): CannPage => ({ ...page('x', 'A'), path });
  it('is at least 176 and grows with the paths shown, up to 200', () => {
    expect(pagesColumnWidth([])).toBe(176);
    const some = keyword('k', 'likely', { pages: [wide('/a-longer-path-of-a-page'), page('b', 'B')] });
    expect(pagesColumnWidth([some])).toBeGreaterThan(176);
    const huge = keyword('k', 'likely', { pages: [wide('/'.padEnd(120, 'x')), wide('/'.padEnd(120, 'y'))] });
    expect(pagesColumnWidth([huge])).toBe(200);
  });
});

describe('periodRange', () => {
  it('counts both ends of the period', () => {
    expect(periodRange('2026-11-26', 30)).toEqual({ from: '2026-10-28', to: '2026-11-26' });
    expect(periodRange('2026-11-26', 14)).toEqual({ from: '2026-11-13', to: '2026-11-26' });
    expect(periodRange('2026-03-05', 90).from).toBe('2025-12-06');
  });

  it('returns the date itself when it does not read', () => {
    expect(periodRange('soon', 30)).toEqual({ from: 'soon', to: 'soon' });
  });
});

describe('targetStatus', () => {
  const event = { to_url_id: 'b' } as CannSwitchRow['event'];
  it('says left, back, none or other', () => {
    expect(targetStatus({ left_target: true, event }, { target_url_id: 'a' })).toBe('left');
    expect(targetStatus({ left_target: false, event }, { target_url_id: 'b' })).toBe('back');
    expect(targetStatus({ left_target: false, event }, { target_url_id: null })).toBe('none');
    expect(targetStatus({ left_target: false, event }, { target_url_id: 'c' })).toBe('other');
    expect(targetStatus({ left_target: false, event }, undefined)).toBe('other');
  });
});

describe('truncation', () => {
  it('names the rows read only when the total is larger', () => {
    expect(truncation(500, 812)).toEqual({ read: 500, total: 812 });
    expect(truncation(500, 500)).toBeNull();
    expect(truncation(3, undefined)).toBeNull();
  });
});

describe('isKeywordGone', () => {
  const read = { ready: true, refetching: false, ids: ['a', 'b'], total: 2 };
  it('is true only when a finished, complete read does not hold the keyword', () => {
    expect(isKeywordGone({ ...read, id: 'c' })).toBe(true);
    expect(isKeywordGone({ ...read, id: 'a' })).toBe(false);
  });
  it('waits while the read is loading, refreshing for a new scope or cut short', () => {
    expect(isKeywordGone({ ...read, id: 'c', ready: false })).toBe(false);
    expect(isKeywordGone({ ...read, id: 'c', refetching: true })).toBe(false);
    expect(isKeywordGone({ ...read, id: 'c', total: 900 })).toBe(false);
    expect(isKeywordGone({ ...read, id: 'c', total: undefined })).toBe(false);
  });
});

describe('stripFacts past page F', () => {
  it('names a seventh page by its letter in the text alternative', () => {
    const row = keyword('alpha', 'likely', {
      pages: [page('a', 'A', 5), page('g', 'G', 5)],
      strip: [
        { date: '2026-11-01', kind: 'page', url_id: 'a', rank: 3, together: false },
        { date: '2026-11-02', kind: 'page', url_id: 'g', rank: 4, together: false },
      ],
    });
    expect(stripFacts(row).pages.map((entry) => entry.letter)).toEqual(['A', 'G']);
  });
});

describe('messageKey', () => {
  it('writes an API value with underscores as the camelCase key of the message catalog', () => {
    expect(messageKey('co_ranking')).toBe('coRanking');
    expect(messageKey('left_target')).toBe('leftTarget');
    expect(messageKey('likely')).toBe('likely');
  });
});

const META = { min_checks: 10, judge_rank: 30 };
const PAIR = [page('a', 'A', 20, { path: '/services/soc' }), page('b', 'B', 8, { path: '/blog/guide' })];

describe('the early signs', () => {
  const early = keyword('early', 'insufficient', { early_sign: true, second_page_checks: 3 });
  it('lists them on their chip, and the chip counts come from the API', () => {
    const rows = [...ROWS, early];
    expect(names(filterKeywords(rows, { ...filters, show: 'early' }))).toEqual(['early']);
    expect(
      chipCount('early', {
        all: 7,
        conflicts: 0,
        likely: 0,
        co_ranking: 0,
        unstable: 0,
        none: 0,
        unranked: 1,
        insufficient: 2,
        too_deep: 0,
        early: 1,
      }),
    ).toBe(1);
    expect(
      chipCount('all', {
        all: 7,
        conflicts: 0,
        likely: 0,
        co_ranking: 0,
        unstable: 0,
        none: 0,
        unranked: 1,
        insufficient: 2,
        too_deep: 0,
        early: 1,
      }),
    ).toBe(6);
  });
  it('makes their chip the active one only on the default chip with no conflict', () => {
    expect(effectiveShow('conflicts', { conflicts: 0, early: 2 })).toBe('early');
    expect(effectiveShow('conflicts', { conflicts: 1, early: 2 })).toBe('conflicts');
    expect(effectiveShow('conflicts', { conflicts: 0, early: 0 })).toBe('conflicts');
    expect(effectiveShow('likely', { conflicts: 0, early: 2 })).toBe('likely');
    expect(effectiveShow('conflicts', undefined)).toBe('conflicts');
  });
  it('knows which verdicts are verdicts', () => {
    expect(['likely', 'co_ranking', 'unstable', 'none'].every((v) => hasVerdict(v as CannKeyword['verdict']))).toBe(
      true,
    );
    expect(['insufficient', 'too_deep', 'unranked'].some((v) => hasVerdict(v as CannKeyword['verdict']))).toBe(false);
  });
});

describe('tooEarly', () => {
  const counts = {
    all: 3,
    conflicts: 0,
    likely: 0,
    co_ranking: 0,
    unstable: 0,
    none: 0,
    unranked: 0,
    insufficient: 3,
    too_deep: 0,
    early: 0,
  };
  it('counts the days left at one check a day', () => {
    expect(tooEarly(counts, { checks_collected: 6, min_checks: 10 })).toEqual({ collected: 6, min: 10, days: 4 });
  });
  it('leaves the days out once the checks are in', () => {
    expect(tooEarly(counts, { checks_collected: 12, min_checks: 10 })).toEqual({ collected: 12, min: 10, days: null });
  });
  it('is not said when any keyword has a verdict, or none is waiting', () => {
    expect(tooEarly({ ...counts, none: 1 }, { checks_collected: 6, min_checks: 10 })).toBeNull();
    expect(tooEarly({ ...counts, insufficient: 0 }, { checks_collected: 6, min_checks: 10 })).toBeNull();
  });
});

describe('the Pages cell order', () => {
  it('lists the pages in letter order even when the API sends B first', () => {
    const row = keyword('k', 'likely', { pages: [page('b', 'B', 8), page('a', 'A', 20), page('c', 'C', 5)] });
    expect(shownPages(row).map((entry) => entry.letter)).toEqual(['A', 'B', 'C']);
  });
  it('keeps the letters of the pages beyond the two shown, and of a page only the strip draws', () => {
    const row = keyword('k', 'likely', {
      pages: [page('a', 'A', 20), page('b', 'B', 8), page('c', 'C', 5), page('d', 'D', 1), page('e', 'E', 1)],
      strip: [{ date: '2026-11-01', kind: 'page', url_id: 'd', rank: 5, together: false }],
    });
    expect(hiddenPages(row).map((entry) => entry.letter)).toEqual(['C', 'D']);
  });
});

describe('daySlots', () => {
  it('has one slot per day of the period, empty where no check was made', () => {
    const cell = (date: string) => ({ date, kind: 'page' as const, url_id: 'a', rank: 3, together: false });
    const slots = daySlots([cell('2026-11-02'), cell('2026-11-04')], '2026-11-01', '2026-11-05');
    expect(slots.map((entry) => entry?.date ?? null)).toEqual([null, '2026-11-02', null, '2026-11-04', null]);
  });
  it('is 14, 30 or 90 slots for the periods of the page', () => {
    for (const days of [14, 30, 90] as const) {
      const { from, to } = periodRange('2026-11-26', days);
      expect(daySlots([], from, to)).toHaveLength(days);
    }
  });
});

describe('evidenceLine', () => {
  const row = (verdict: CannKeyword['verdict'], extra: Partial<CannKeyword> = {}): CannKeyword =>
    keyword('k', verdict, { pages: PAIR, ...extra });
  it('says who takes turns and how many places lower', () => {
    expect(evidenceLine(row('likely', { rank_gap: 6.4 }), META)).toEqual({
      key: 'likely',
      values: { a: 'A /services/soc', b: 'B /blog/guide', places: 6 },
    });
  });
  it('says the share of checks two pages were in the top 20', () => {
    expect(evidenceLine(row('co_ranking', { together_rate: 0.6 }), META)).toEqual({
      key: 'coRanking',
      values: { a: 'A /services/soc', b: 'B /blog/guide', share: '60%' },
    });
  });
  it('counts the changes of an unstable page', () => {
    const event = {
      date: '2026-11-03',
      from_url_id: 'a',
      to_url_id: 'b',
      rank_before: 3,
      rank_after: 3,
      held_days: 3,
      is_flip_flop: false,
    };
    expect(evidenceLine(row('unstable', { switches: [event, event] }), META)).toEqual({
      key: 'unstable',
      values: { count: 2 },
    });
  });
  it('says one page ranks alone, or ranks with another that shows now and then', () => {
    expect(evidenceLine(row('none', { pages: [PAIR[0] as CannPage] }), META).key).toBe('noneAlone');
    expect(evidenceLine(row('none'), META)).toEqual({
      key: 'noneSeveral',
      values: { a: 'A /services/soc', b: 'B /blog/guide' },
    });
  });
  it('names the second page of an early sign, even one that ranked only twice', () => {
    const pages = [page('a', 'A', 6, { path: '/services/soc' }), page('b', 'B', 2, { path: '/blog/guide' })];
    expect(
      evidenceLine(row('insufficient', { pages, early_sign: true, second_page_checks: 2, ranked_checks: 6 }), META),
    ).toEqual({ key: 'earlyPage', values: { a: 'A /services/soc', b: 'B /blog/guide', n: 2, checks: 6 } });
  });
  it('says a switch alone, then the plain count of checks', () => {
    const event = {
      date: '2026-11-03',
      from_url_id: 'a',
      to_url_id: 'b',
      rank_before: 3,
      rank_after: 3,
      held_days: 3,
      is_flip_flop: false,
    };
    expect(
      evidenceLine(
        row('insufficient', { early_sign: true, second_page_checks: 0, switches: [event], ranked_checks: 6 }),
        META,
      ),
    ).toEqual({ key: 'earlySwitch', values: { count: 1, checks: 6 } });
    expect(evidenceLine(row('insufficient', { ranked_checks: 6 }), META)).toEqual({
      key: 'insufficient',
      values: { checks: 6, min: 10 },
    });
  });
  it('says the depth of a keyword too deep to judge, and that none ranked', () => {
    expect(evidenceLine(row('too_deep', { best_median: 44.4 }), META)).toEqual({
      key: 'tooDeep',
      values: { rank: 44, judge: 30 },
    });
    expect(evidenceLine(row('unranked'), META).key).toBe('unranked');
  });
  it('never carries a gap, a switch count or a share for a row with no verdict', () => {
    for (const verdict of ['insufficient', 'too_deep', 'unranked'] as const) {
      const { values } = evidenceLine(
        row(verdict, { rank_gap: 9, together_rate: 0.5, early_sign: true, second_page_checks: 3 }),
        META,
      );
      expect(Object.keys(values)).not.toContain('places');
      expect(Object.keys(values)).not.toContain('share');
    }
  });
});
