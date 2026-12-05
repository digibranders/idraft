import { describe, expect, it } from 'vitest';

import {
  chipCount,
  daySlots,
  evidenceLine,
  filterKeywords,
  groupFilterValues,
  groupFromFilterValues,
  hasVerdict,
  isKeywordGone,
  messageKey,
  namedPages,
  pageToken,
  parseCann,
  periodRange,
  shownPages,
  stripFacts,
  tooEarly,
  truncation,
  writeCann,
} from './cann-model';
import type { CannKeyword, CannPage } from '@/lib/api/types';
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
const filters = { show: 'conflicts', search: '' } as const;

describe('parseCann and writeCann', () => {
  it('reads the defaults from an empty address and writes nothing back', () => {
    const state = parseCann({});
    expect(state).toMatchObject({ device: 'desktop', days: 30, show: 'all' });
    expect(Object.values(writeCann(state)).every((value) => value === null)).toBe(true);
  });

  it('drops values that do not read: an unknown period, a group that is no id, a chip that is gone', () => {
    const state = parseCann({ days: '45', group: 'seo', device: 'tablet', show: 'co_ranking' });
    expect(state).toMatchObject({ days: 30, group: 'all', device: 'desktop', show: 'all' });
  });

  it('round trips a scope', () => {
    const group = '0a1b2c3d-0000-4000-8000-123456789abc';
    const state = parseCann({ device: 'mobile', days: '90', group, show: 'likely' });
    expect(writeCann(state)).toMatchObject({ device: 'mobile', days: '90', group, show: 'likely' });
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
    expect(names(filterKeywords(ROWS, { ...filters, show: 'likely' }))).toEqual(['alpha']);
  });
  it('searches the keyword text without case', () => {
    expect(names(filterKeywords(ROWS, { ...filters, search: 'ALP' }))).toEqual(['alpha']);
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

describe('the pages the URLs cell counts', () => {
  it('lists the pages in letter order even when the API sends B first', () => {
    const row = keyword('k', 'likely', { pages: [page('b', 'B', 8), page('a', 'A', 20), page('c', 'C', 5)] });
    expect(shownPages(row).map((entry) => entry.letter)).toEqual(['A', 'B', 'C']);
  });
  it('counts the pages ranked on enough checks, or every page when none was', () => {
    const some = keyword('k', 'likely', { pages: [page('a', 'A', 20), page('b', 'B', 8), page('d', 'D', 1)] });
    expect(namedPages(some).map((entry) => entry.letter)).toEqual(['A', 'B']);
    const thin = keyword('k', 'insufficient', { pages: [page('b', 'B', 1), page('a', 'A', 2)] });
    expect(namedPages(thin).map((entry) => entry.letter)).toEqual(['A', 'B']);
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

describe('the Group filter of the filter bar', () => {
  const GROUP = '0b1c2d3e-0000-4000-8000-000000000001';
  it('has no chip while every group shows', () => {
    expect(groupFilterValues('all')).toEqual({});
  });
  it('has one chip with the group id as its value', () => {
    expect(groupFilterValues(GROUP)).toEqual({ group: { kind: 'enum', values: [GROUP] } });
  });
  it('reads a chip back as the group, and no chip as every group', () => {
    expect(groupFromFilterValues({ group: { kind: 'enum', values: [GROUP] } })).toBe(GROUP);
    expect(groupFromFilterValues({})).toBe('all');
    expect(groupFromFilterValues({ group: { kind: 'enum', values: [] } })).toBe('all');
  });
  it('ignores a value that is not an enum choice', () => {
    expect(groupFromFilterValues({ group: { kind: 'text', operator: 'contains', text: 'x' } })).toBe('all');
  });
});
