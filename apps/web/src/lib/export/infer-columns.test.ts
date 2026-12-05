import { describe, expect, it } from 'vitest';

import { inferColumns, sheetFromTable, sumOf } from './infer-columns';
import type { CsvTable } from '@/lib/csv/csv-write';

const TABLE: CsvTable = {
  header: ['Prompt', 'Topic', 'Answers', 'Rate', 'Page', 'Mixed', 'Empty'],
  rows: [
    ['Which agency is best?', 'SEO', 8, 50.5, 'https://example.com/a', 1, null],
    ['Is it good?', null, null, 20, 'https://example.com/b', '>100', null],
  ],
};

describe('the kinds of a table that names none', () => {
  it('reads whole numbers, numbers and web addresses, and takes the rest for text', () => {
    expect(inferColumns(TABLE).map((column) => column.kind)).toEqual([
      'title',
      'text',
      'integer',
      'decimal',
      'url',
      'text',
      'text',
    ]);
  });

  it('takes a first column of numbers for numbers, not for the title', () => {
    expect(inferColumns({ header: ['Count'], rows: [[1], [2]] })[0]?.kind).toBe('integer');
  });

  it('makes a sheet of the table, with its rows as they are and its counts when it has any', () => {
    const sheet = sheetFromTable('Prompts', TABLE, { kpis: [{ label: 'Prompts', value: 2 }] });
    expect(sheet.name).toBe('Prompts');
    expect(sheet.rows).toBe(TABLE.rows);
    expect(sheet.kpis).toEqual([{ label: 'Prompts', value: 2 }]);
    expect(sheetFromTable('Prompts', TABLE)).not.toHaveProperty('kpis');
  });

  it('takes the kinds a table names, and turns its percents into fractions and its ISO days into dates', () => {
    const sheet = sheetFromTable(
      'Pages',
      {
        header: ['Page', 'CTR', 'First seen'],
        rows: [
          ['/a', 25.4, '2026-12-04'],
          ['/b', null, 'never'],
        ],
      },
      { kinds: { 1: 'percent', 2: 'date' } },
    );
    expect(sheet.columns.map((column) => column.kind)).toEqual(['title', 'percent', 'date']);
    expect(sheet.rows[0]).toEqual(['/a', 0.254, new Date('2026-12-04T00:00:00Z')]);
    expect(sheet.rows[1]).toEqual(['/b', null, 'never']);
  });

  it('sums the known cells of a column, and has no sum when none is known', () => {
    const table = {
      header: ['A', 'B'],
      rows: [
        [1, null],
        [2, null],
        [null, 'x'],
      ],
    };
    expect(sumOf(table, 0)).toBe(3);
    expect(sumOf(table, 1)).toBeNull();
  });
});
