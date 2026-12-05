import type { PromptRow } from './prompt-columns';
import type { DateRange } from './prompt-model';
import type { MetricCell, ProjectEngine } from '@/lib/api/types';
import type { CsvCell, CsvTable } from '@/lib/csv/csv-write';
import { safeText } from '@/lib/csv/csv-write';
import { sheetFromTable } from '@/lib/export/infer-columns';
import type { ExportSheet } from '@/lib/export/workbook-types';
import { averageRate, validAnswers } from '@/lib/rates/rate-model';

/** The words of the file, from the catalog, so the model holds no text a person reads. */
export interface PromptExportLabels {
  prompt: string;
  topic: string;
  country: string;
  branded: string;
  yes: string;
  no: string;
  mentionRate: string;
  mentionAnswers: string;
  citationRate: string;
  citationAnswers: string;
  /** The header of an engine's Mentioned counts, given the engine's label. */
  mentioned: (engine: string) => string;
  cited: (engine: string) => string;
  /** The valid answers an engine's counts are of. */
  answers: (engine: string) => string;
}

/** A percent to one decimal, as a number a spreadsheet can sum and sort. */
const percentOf = (ratio: number): number => Math.round(ratio * 1000) / 10;

/** The answers that count in a cell, when its figure is whole: a prompt's numerator. */
const hitsOf = (cell: MetricCell | undefined): number | null =>
  cell === undefined || cell.value === null || !Number.isInteger(cell.numerator) ? null : cell.numerator;

/**
 * The prompts as the Prompts table shows them (client side export, parity spec G124): the prompt, its topics,
 * country and whether it is branded, the two rates (the average of the engines shown) as percents with the
 * answers behind each, and each engine's Mentioned and Cited counts over the window with its valid answers, all
 * figures as numbers, as the Rankings export writes its ranks. A figure the summary has none for is an empty cell,
 * and every text cell is written so a spreadsheet does not read it as a formula (12-tables.md section 17).
 */
export function buildPromptExport(
  rows: readonly PromptRow[],
  engines: readonly ProjectEngine[],
  labels: PromptExportLabels,
): CsvTable {
  const codes = engines.map((engine) => engine.engine.engine_code);
  const header = [
    labels.prompt,
    labels.topic,
    labels.country,
    labels.branded,
    labels.mentionRate,
    labels.mentionAnswers,
    labels.citationRate,
    labels.citationAnswers,
    ...engines.flatMap(({ engine }) => [
      labels.mentioned(engine.label),
      labels.cited(engine.label),
      labels.answers(engine.label),
    ]),
  ];
  const body = rows.map((row): CsvCell[] => {
    const cells = row.summary?.engines ?? [];
    const cellOf = (code: string) => cells.find((cell) => cell.engine_code === code);
    const rate = (metric: 'mentioned' | 'cited'): CsvCell[] => {
      const { value, answers } = averageRate(codes.map((code) => cellOf(code)?.[metric]));
      return value === null ? [null, null] : [percentOf(value), answers];
    };
    return [
      safeText(row.prompt.current_version.text),
      row.topicList.length === 0 ? null : safeText(row.topicList.map((topic) => topic.name).join('; ')),
      row.country === null ? null : safeText(row.country),
      row.prompt.is_branded ? labels.yes : labels.no,
      ...rate('mentioned'),
      ...rate('cited'),
      ...codes.flatMap((code) => {
        const mentioned = cellOf(code)?.mentioned;
        return [
          hitsOf(mentioned),
          hitsOf(cellOf(code)?.cited),
          mentioned === undefined || mentioned.value === null ? null : validAnswers(mentioned),
        ];
      }),
    ];
  });
  return { header, rows: body };
}

/** What an export was made from: the Prompts tab, or the prompts of the groups of the Groups tab. */
export type ExportSubject = 'prompts' | 'groups';

/** The name of a file: what it holds and the window its counts are of; the prompts of groups say so. */
export const exportFileName = (range: DateRange, subject: ExportSubject = 'prompts'): string =>
  `${subject === 'groups' ? 'groups-prompts' : 'prompts'}-${range.from}-to-${range.to}.csv`;

/** The name of the workbook of the prompts in scope. */
export const workbookFileName = (range: DateRange): string => `prompts-${range.from}-to-${range.to}.xlsx`;

/** The columns of `buildPromptExport` before the engines' own, and how many each engine has. */
const FIXED_COLUMNS = 8;
const ENGINE_COLUMNS = 3;
/** The group sheets of a workbook at most; the prompts of a group after them are on the first sheet only. */
export const GROUP_SHEETS_MAX = 25;

/** The prompts as one sheet: Branded as a tag, the two rates as percents, each engine's three counts under its name. */
function promptSheet(
  name: string,
  rows: readonly PromptRow[],
  engines: readonly ProjectEngine[],
  labels: PromptExportLabels,
): ExportSheet {
  const sheet = sheetFromTable(name, buildPromptExport(rows, engines, labels), {
    kinds: {
      3: 'tag',
      4: 'percent',
      5: 'integer',
      6: 'percent',
      7: 'integer',
      ...Object.fromEntries(
        Array.from({ length: engines.length * ENGINE_COLUMNS }, (_, at) => [FIXED_COLUMNS + at, 'integer' as const]),
      ),
    },
    kpis: [{ label: labels.prompt, value: rows.length }],
  });
  return {
    ...sheet,
    columns: sheet.columns.map((column, index) => {
      const engine = engines[Math.floor((index - FIXED_COLUMNS) / ENGINE_COLUMNS)];
      return index < FIXED_COLUMNS || engine === undefined ? column : { ...column, band: engine.engine.label };
    }),
  };
}

/**
 * The sheets of the Prompts workbook: every prompt, then, when `groups` is asked for, a sheet for each group in the
 * order the groups first appear in the list. A prompt in two groups is on both sheets.
 */
export function buildPromptSheets(
  name: string,
  rows: readonly PromptRow[],
  engines: readonly ProjectEngine[],
  labels: PromptExportLabels,
  groups: boolean,
): ExportSheet[] {
  const byGroup = new Map<string, PromptRow[]>();
  if (groups) {
    for (const row of rows) {
      for (const group of new Set(row.topicList.map((topic) => topic.name))) {
        const list = byGroup.get(group);
        if (list === undefined) byGroup.set(group, [row]);
        else list.push(row);
      }
    }
  }
  return [
    promptSheet(name, rows, engines, labels),
    ...[...byGroup].slice(0, GROUP_SHEETS_MAX).map(([group, list]) => promptSheet(group, list, engines, labels)),
  ];
}
