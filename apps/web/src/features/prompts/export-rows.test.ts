import { describe, expect, it } from 'vitest';

import { buildPromptExport, buildPromptSheets, exportFileName, type PromptExportLabels } from './export-rows';
import type { PromptRow } from './prompt-columns';
import type { EngineSummary, MetricCell, ProjectEngine } from '@/lib/api/types';

const LABELS: PromptExportLabels = {
  prompt: 'Prompt',
  topic: 'Group',
  country: 'Location',
  branded: 'Branded',
  yes: 'Yes',
  no: 'No',
  mentionRate: 'Mention rate (%)',
  mentionAnswers: 'Mention answers',
  citationRate: 'Citation rate (%)',
  citationAnswers: 'Citation answers',
  mentioned: (engine) => `${engine} mentioned`,
  cited: (engine) => `${engine} cited`,
  answers: (engine) => `${engine} valid answers`,
};

const ENGINES = [{ engine: { engine_code: 'chatgpt_web', label: 'ChatGPT' } }] as unknown as ProjectEngine[];

const cell = (numerator: number, denominator: number): MetricCell =>
  ({
    value: numerator / denominator,
    numerator,
    denominator,
    n_observations: denominator,
    pooled: null,
  }) as unknown as MetricCell;

const row = (text: string, over: Partial<PromptRow> = {}, engines: EngineSummary[] | null = null): PromptRow =>
  ({
    prompt: { prompt_id: text, current_version: { text }, is_branded: false },
    summary: engines === null ? undefined : { prompt_id: text, engines },
    countsLoaded: true,
    topics: null,
    topicList: [],
    country: null,
    ...over,
  }) as unknown as PromptRow;

const chatgpt = (mentioned: MetricCell, cited: MetricCell): EngineSummary =>
  ({ engine_code: 'chatgpt_web', mentioned, cited }) as unknown as EngineSummary;

describe('the CSV of prompts', () => {
  it('has the columns of the Prompts table, the rates and counts as numbers with the answers behind them in their own columns', () => {
    const table = buildPromptExport(
      [
        row(
          'Which agency is best?',
          {
            topicList: [
              { name: 'SEO', path: 'SEO' },
              { name: 'Local', path: 'SEO / Local' },
            ],
            country: 'Germany',
          },
          [chatgpt(cell(4, 8), cell(2, 8))],
        ),
      ],
      ENGINES,
      LABELS,
    );
    expect(table.header).toEqual([
      'Prompt',
      'Group',
      'Location',
      'Branded',
      'Mention rate (%)',
      'Mention answers',
      'Citation rate (%)',
      'Citation answers',
      'ChatGPT mentioned',
      'ChatGPT cited',
      'ChatGPT valid answers',
    ]);
    expect(table.rows).toEqual([['Which agency is best?', 'SEO; Local', 'Germany', 'No', 50, 8, 25, 8, 4, 2, 8]]);
  });

  it('rounds a rate to one decimal of a percent', () => {
    const table = buildPromptExport([row('A?', {}, [chatgpt(cell(2, 6), cell(4, 6))])], ENGINES, LABELS);
    expect(table.rows[0]?.slice(4, 8)).toEqual([33.3, 6, 66.7, 6]);
  });

  it('leaves the cells that have no figure empty, and says Yes for a branded prompt', () => {
    const branded = row('Is Fynix good?', {
      prompt: { prompt_id: 'b', current_version: { text: 'Is Fynix good?' }, is_branded: true },
    } as Partial<PromptRow>);
    const table = buildPromptExport([branded], ENGINES, LABELS);
    expect(table.rows).toEqual([['Is Fynix good?', null, null, 'Yes', null, null, null, null, null, null, null]]);
  });

  it('writes every text cell that a spreadsheet would read as a formula as text: the prompt, the topics and the country', () => {
    const table = buildPromptExport(
      [
        row('=HYPERLINK("x")', {
          topicList: [{ name: '=HYPERLINK("http://x","click")', path: 'x' }],
          country: '+Atlantis',
        }),
      ],
      ENGINES,
      LABELS,
    );
    expect(table.rows[0]?.slice(0, 3)).toEqual(['\'=HYPERLINK("x")', '\'=HYPERLINK("http://x","click")', "'+Atlantis"]);
  });

  it('names the file for the window of the answers', () => {
    expect(exportFileName({ from: '2026-10-16', to: '2026-11-12' })).toBe('prompts-2026-10-16-to-2026-11-12.csv');
    expect(exportFileName({ from: '2026-10-16', to: '2026-11-12' }, 'groups')).toBe(
      'groups-prompts-2026-10-16-to-2026-11-12.csv',
    );
  });
});

describe('the sheets of the Prompts workbook', () => {
  const inGroups = (text: string, names: readonly string[]): PromptRow =>
    row(text, { topicList: names.map((name) => ({ name, path: name })) }, [chatgpt(cell(4, 8), cell(2, 8))]);
  const rows = [inGroups('a', ['SEO']), inGroups('b', ['Pricing', 'SEO']), inGroups('c', [])];

  it('holds every prompt, then a sheet for each group in the order the groups appear', () => {
    const sheets = buildPromptSheets('Prompts', rows, ENGINES, LABELS, true);
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Prompts', 'SEO', 'Pricing']);
    expect(sheets.map((sheet) => sheet.rows.length)).toEqual([3, 2, 1]);
    expect(sheets[1]?.kpis).toEqual([{ label: 'Prompt', value: 2 }]);
  });

  it('is one sheet for a selection', () => {
    expect(buildPromptSheets('Prompts', rows, ENGINES, LABELS, false)).toHaveLength(1);
  });

  it('writes the rates as fractions and names each engine over its three counts', () => {
    const [sheet] = buildPromptSheets('Prompts', rows, ENGINES, LABELS, false);
    expect(sheet?.columns.slice(3, 8).map((column) => column.kind)).toEqual([
      'tag',
      'percent',
      'integer',
      'percent',
      'integer',
    ]);
    expect(sheet?.columns.slice(8).map((column) => column.band)).toEqual(['ChatGPT', 'ChatGPT', 'ChatGPT']);
    expect(sheet?.columns.slice(0, 8).every((column) => column.band === undefined)).toBe(true);
    expect(sheet?.rows[0]?.[4]).toBe(0.5);
    expect(sheet?.rows[0]?.[6]).toBe(0.25);
  });
});
