import { describe, expect, it } from 'vitest';

import { exportFileName, keywordTable, KEYWORD_COLUMNS } from './cann-export';
import { toCsv } from '@/lib/csv/csv-write';
import { cannKeyword, cannPage } from '@/mocks/cannibalization-fixture';

const names = <Key extends string>(keys: readonly Key[]): Record<Key, string> =>
  Object.fromEntries(keys.map((key) => [key, `H ${key}`])) as Record<Key, string>;

describe('exportFileName', () => {
  it('puts the table, the scope and the last day in the file name', () => {
    expect(exportFileName({ device: 'mobile', days: 90 }, '2026-11-26')).toBe(
      'cannibalization-keywords-mobile-90d-2026-11-26.csv',
    );
    expect(exportFileName({ device: 'desktop', days: 30 }, undefined)).toBe('cannibalization-keywords-desktop-30d.csv');
  });
});

describe('keywordTable', () => {
  const row = cannKeyword('=cmd', 'likely', {
    volume: null,
    rank_gap: 6.4,
    together_rate: 0.456,
    pages: [cannPage('a', 'A', 10, { path: '/a' }), cannPage('b', 'B', 1, { path: '/b' })],
    current_url_id: 'a',
    current_rank: 4,
  });
  const words = { header: names(KEYWORD_COLUMNS) };
  const table = keywordTable([row], words);

  it('writes the header words and one line per keyword', () => {
    expect(table.header).toEqual(KEYWORD_COLUMNS.map((key) => `H ${key}`));
    expect(table.rows).toHaveLength(1);
  });

  it('keeps numbers as numbers, leaves what is not known empty and lists the pages that count', () => {
    expect(table.rows[0]).toEqual(["'=cmd", 'India', 1, 'A /a', 1200, 34, 6.3, '/a']);
  });

  it('leaves the Search Console cells empty for a project with no numbers', () => {
    const bare = cannKeyword('bare', 'none', { impressions: null, clicks: null, position: null });
    expect(keywordTable([bare], words).rows[0]?.slice(4, 7)).toEqual([null, null, null]);
  });

  it('counts and lists every page of a keyword when none ranked on enough checks', () => {
    const thin = cannKeyword('thin', 'insufficient', {
      pages: [cannPage('b', 'B', 1, { path: '/b' }), cannPage('a', 'A', 2, { path: '/a' })],
    });
    expect(keywordTable([thin], words).rows[0]?.slice(2, 4)).toEqual([2, 'A /a; B /b']);
  });

  it('is written as CSV text that a spreadsheet reads as text for a formula', () => {
    expect(toCsv(table)).toContain("'=cmd");
  });
});
