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
  const words = {
    header: names(KEYWORD_COLUMNS),
    status: (verdict: string) => `S ${verdict}`,
    earlySign: (early: boolean) => (early ? 'Yes' : 'No'),
    evidence: (kw: { keyword: string }) => `E ${kw.keyword}`,
  };
  const table = keywordTable([row], words);

  it('writes the header words and one line per keyword', () => {
    expect(table.header).toEqual(KEYWORD_COLUMNS.map((key) => `H ${key}`));
    expect(table.rows).toHaveLength(1);
  });

  it('keeps numbers as numbers, leaves what is not known empty and lists the pages that count', () => {
    expect(table.rows[0]).toEqual(["'=cmd", 1, 'A /a', 4, '/a', 'S likely', 6, 0, 46, 'No', 'E =cmd']);
  });

  it('leaves the gap, switches and together empty for a keyword with no verdict, and says the early sign', () => {
    const early = cannKeyword('early', 'insufficient', { early_sign: true, rank_gap: 9, together_rate: 0.5 });
    const [line] = keywordTable([early], words).rows;
    expect(line?.slice(6, 9)).toEqual([null, null, null]);
    expect(line?.slice(9)).toEqual(['Yes', 'E early']);
  });

  it('counts and lists every page of a keyword when none ranked on enough checks', () => {
    const thin = cannKeyword('thin', 'insufficient', {
      pages: [cannPage('b', 'B', 1, { path: '/b' }), cannPage('a', 'A', 2, { path: '/a' })],
    });
    expect(keywordTable([thin], words).rows[0]?.slice(1, 3)).toEqual([2, 'A /a; B /b']);
  });

  it('is written as CSV text that a spreadsheet reads as text for a formula', () => {
    expect(toCsv(table)).toContain("'=cmd");
  });
});
