import { namedPages, type CannState } from './cann-model';
import { safeText, type CsvCell, type CsvTable } from '@/lib/csv/csv-write';
import type { CannKeyword, CannPage } from '@/lib/api/types';
import type { ContextLine } from '@/lib/export/workbook-types';

/**
 * The CSV of the table in view: the rows the page has read, after its filters and in its order, with the header words
 * handed in (they come from the message catalog). A cell with nothing to say is left empty.
 */

type Header<Key extends string> = Readonly<Record<Key, string>>;

export const KEYWORD_COLUMNS = [
  'keyword',
  'location',
  'urls',
  'pages',
  'impressions',
  'clicks',
  'position',
  'rankingPage',
] as const;

export const headerWords = <Key extends string>(columns: readonly Key[], label: (key: Key) => string): Header<Key> =>
  Object.fromEntries(columns.map((key) => [key, label(key)])) as Header<Key>;

const headerOf = <Key extends string>(columns: readonly Key[], words: Header<Key>): string[] =>
  columns.map((key) => words[key]);

const pageLine = (page: Pick<CannPage, 'letter' | 'path'>): string => `${page.letter} ${page.path}`;

export interface KeywordWords {
  header: Header<(typeof KEYWORD_COLUMNS)[number]>;
}

/**
 * One line per keyword, its pages counted and listed as "A /path; B /path". The Search Console cells are empty
 * where the project has no numbers; the position is to one decimal, as the table shows it.
 */
export function keywordTable(rows: readonly CannKeyword[], words: KeywordWords): CsvTable {
  return {
    header: headerOf(KEYWORD_COLUMNS, words.header),
    rows: rows.map((row): CsvCell[] => {
      const current = row.pages.find((page) => page.url_id === row.current_url_id);
      const pages = namedPages(row);
      return [
        safeText(row.keyword),
        safeText(row.location.name),
        pages.length,
        safeText(pages.map(pageLine).join('; ')),
        row.impressions,
        row.clicks,
        row.position === null ? null : Math.round(row.position * 10) / 10,
        current === undefined ? null : safeText(current.path),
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
  /** What the workbook says was exported: the device and the period. */
  context: readonly ContextLine[];
}
