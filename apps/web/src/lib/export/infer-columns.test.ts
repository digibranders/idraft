import { describe, expect, it } from 'vitest';

import { inferColumns, sheetFromTable } from './infer-columns';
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
    const sheet = sheetFromTable('Prompts', TABLE, [{ label: 'Prompts', value: 2 }]);
    expect(sheet.name).toBe('Prompts');
    expect(sheet.rows).toBe(TABLE.rows);
    expect(sheet.kpis).toEqual([{ label: 'Prompts', value: 2 }]);
    expect(sheetFromTable('Prompts', TABLE)).not.toHaveProperty('kpis');
  });
});
