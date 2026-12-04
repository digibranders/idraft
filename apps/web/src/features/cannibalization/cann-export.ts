import { hasVerdict, namedPages, type CannState, type Verdict } from './cann-model';
import { safeText, type CsvCell, type CsvTable } from '@/lib/csv/csv-write';
import type { CannKeyword, CannPage } from '@/lib/api/types';

/**
 * The CSV of the table in view: the rows the page has read, after its filters and in its order, with the header words
 * handed in (they come from the message catalog). A cell with nothing to say is left empty.
 */

type Header<Key extends string> = Readonly<Record<Key, string>>;

export const KEYWORD_COLUMNS = [
  'keyword',
  'urls',
  'pages',
  'rank',
  'rankingPage',
  'status',
  'gap',
  'switches',
  'together',
  'earlySign',
  'evidence',
] as const;

export const headerWords = <Key extends string>(columns: readonly Key[], label: (key: Key) => string): Header<Key> =>
  Object.fromEntries(columns.map((key) => [key, label(key)])) as Header<Key>;

const headerOf = <Key extends string>(columns: readonly Key[], words: Header<Key>): string[] =>
  columns.map((key) => words[key]);

const pageLine = (page: Pick<CannPage, 'letter' | 'path'>): string => `${page.letter} ${page.path}`;
const percent = (share: number): number => Math.round(share * 100);

export interface KeywordWords {
  header: Header<(typeof KEYWORD_COLUMNS)[number]>;
  status: (verdict: Verdict) => string;
  /** Yes or No. */
  earlySign: (early: boolean) => string;
  /** The sentence of what the checks show, as the table says it. */
  evidence: (row: CannKeyword) => string;
}

/**
 * One line per keyword, its pages counted and listed as "A /path; B /path". A keyword with no verdict
 * has no rank gap, switches or together figure, so those cells are left empty.
 */
export function keywordTable(rows: readonly CannKeyword[], words: KeywordWords): CsvTable {
  return {
    header: headerOf(KEYWORD_COLUMNS, words.header),
    rows: rows.map((row): CsvCell[] => {
      const current = row.pages.find((page) => page.url_id === row.current_url_id);
      const judged = hasVerdict(row.verdict);
      const pages = namedPages(row);
      return [
        safeText(row.keyword),
        pages.length,
        safeText(pages.map(pageLine).join('; ')),
        row.current_rank,
        current === undefined ? null : safeText(current.path),
        words.status(row.verdict),
        judged ? (row.rank_gap > 0 ? Math.round(row.rank_gap) : 0) : null,
        judged ? row.switches.length : null,
        judged ? percent(row.together_rate) : null,
        words.earlySign(row.early_sign),
        safeText(words.evidence(row)),
      ];
    }),
  };
}

/** `cannibalization-keywords-desktop-30d-2026-11-26.csv`: the table, the scope and the last day of the period. */
export function exportFileName(scope: Pick<CannState, 'device' | 'days'>, dateTo: string | undefined): string {
  const parts = [
    'cannibalization',
    'keywords',
    scope.device,
    `${String(scope.days)}d`,
    ...(dateTo === undefined ? [] : [dateTo]),
  ];
  return `${parts.join('-')}.csv`;
}

/** What the Export button needs about the table in view: how to build the file, and how many rows it holds. */
export interface ExportSpec {
  fileName: string;
  /** Rows in the file. */
  rows: number;
  /** Rows the page read, and the rows that exist when the read stopped short. */
  truncated: { read: number; total: number } | null;
  build: () => CsvTable;
}
