import { describe, expect, it } from 'vitest';

import { sheetNameOf, tableFromCsv } from './csv-workbook';
import { downloadBlob, holdDownloads } from '@/lib/csv/csv-write';

describe('a CSV file as a table', () => {
  it('reads a column as numbers when every cell it has is one, and an empty cell as nothing', () => {
    const table = tableFromCsv(
      'url,status_code,title,depth\r\nhttps://a.io/,200,2024,1.5\r\nhttps://a.io/b,404,Plans,\r\n',
    );
    expect(table.header).toEqual(['url', 'status_code', 'title', 'depth']);
    expect(table.rows).toEqual([
      ['https://a.io/', 200, '2024', 1.5],
      ['https://a.io/b', 404, 'Plans', null],
    ]);
  });

  it('takes off the apostrophe before a cell that looks like a formula, and keeps one that is part of the text', () => {
    expect(tableFromCsv("anchor\n'=SUM(A1)\n'quoted'\n").rows).toEqual([['=SUM(A1)'], ["'quoted'"]]);
  });

  it('names the sheet in words from the name of the file', () => {
    expect(sheetNameOf('internal-links-pages.csv')).toBe('Internal links pages');
  });
});

describe('holding downloads', () => {
  it('keeps the files an export makes and hands none to the browser, then lets downloads through again', async () => {
    const blob = new Blob(['a,b\r\n']);
    const files = await holdDownloads(() => {
      downloadBlob(blob, 'table.csv');
      return Promise.resolve();
    });
    expect(files).toEqual([{ blob, name: 'table.csv' }]);
    await expect(holdDownloads(() => Promise.reject(new Error('read')))).rejects.toThrow('read');
    expect(await holdDownloads(() => Promise.resolve())).toEqual([]);
  });
});
