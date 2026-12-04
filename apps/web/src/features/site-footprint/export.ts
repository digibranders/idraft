import type { FootprintTranslate } from './text';
import { safeText, type CsvCell, type CsvTable } from '@/lib/csv/csv-write';
import type { CompetitorRow, PageRow, PromptRow } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/**
 * The CSV of the table on screen. Text cells go through `safeText`, so a cell a spreadsheet would read as a formula is
 * text. A volume the page shows as "Not known" is an empty cell, never a zero.
 */

const text = (value: string): CsvCell => safeText(value);
const platforms = (ids: readonly string[], t: FootprintTranslate): string =>
  ids.map((id) => t(`platforms.${messageKey(id as 'chatgpt_web' | 'google_ai_overview')}`)).join(', ');

export function pagesCsv(rows: readonly PageRow[], t: FootprintTranslate): CsvTable {
  return {
    header: [
      t('export.page'),
      t('export.title'),
      t('export.domain'),
      t('export.answers'),
      t('export.volume'),
      t('export.firstSeen'),
      t('export.lastSeen'),
      t('export.platforms'),
    ],
    rows: rows.map((row) => [
      text(row.url),
      text(row.title),
      text(row.domain),
      row.answers,
      row.volume,
      row.first_seen,
      row.last_seen,
      text(platforms(row.platforms, t)),
    ]),
  };
}

export function promptsCsv(rows: readonly PromptRow[], t: FootprintTranslate): CsvTable {
  return {
    header: [
      t('export.prompt'),
      t('export.platform'),
      t('export.volume'),
      t('export.pagesCited'),
      t('export.citations'),
      t('export.firstSeen'),
      t('export.lastSeen'),
      t('export.fanout'),
    ],
    rows: rows.map((row) => [
      text(row.query),
      text(platforms([row.platform], t)),
      row.volume,
      row.pages_cited,
      row.sources,
      row.first_seen,
      row.last_seen,
      row.fanout === null ? null : text(row.fanout.join(' | ')),
    ]),
  };
}

export function competitorsCsv(rows: readonly CompetitorRow[], t: FootprintTranslate): CsvTable {
  return {
    header: [t('export.competitor'), t('export.type'), t('export.answers'), t('export.volume')],
    rows: rows.map((row) => [text(row.domain), row.owner, row.answers, row.volume]),
  };
}
