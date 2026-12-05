import type { CellObject } from 'write-excel-file/universal';
import { describe, expect, it } from 'vitest';

import {
  aboutLayout,
  buildCsv,
  buildWorkbook,
  ExportError,
  exportFileName,
  MAX_LINKS,
  MAX_ROWS,
  sheetLayout,
  sheetNames,
  tileSpans,
  withLinkTargets,
  withSheetExtras,
} from './build-workbook';
import type { WorkbookColors } from './export-colors';
import type { ExportBook, ExportSheet, ExportWords } from './workbook-types';

// Where no stylesheet is loaded no token resolves, and the workbook keeps the sheet's own colors
const NO_COLORS: WorkbookColors = {
  ink: '',
  muted: '',
  onInk: '',
  brand: '',
  brandSubtle: '',
  stripe: '',
  line: '',
  surface: '',
  positive: '',
  positiveSubtle: '',
  warning: '',
  warningSubtle: '',
  negative: '',
  negativeSubtle: '',
};
// Names stand in for colors: these tests read which token a cell takes, and no file is written with them
const COLORS: WorkbookColors = { ...NO_COLORS, positive: 'positive', negative: 'negative' };

const WORDS: ExportWords = {
  about: 'About',
  sheet: 'Sheet',
  rows: 'Rows',
  notes: ['An empty cell means not known, never zero.'],
  capped: (shown, total) => `First ${String(shown)} of ${String(total)} rows.`,
};

const CHECKED = new Date('2026-12-04T08:10:00Z');
const SHEET: ExportSheet = {
  name: 'Keywords',
  kpis: [
    { label: 'Keywords', value: 3 },
    { label: 'Top 3', value: 1 },
  ],
  columns: [
    { header: 'Keyword', kind: 'title' },
    { header: 'Rank', kind: 'rank' },
    { header: 'URL', kind: 'url' },
    { header: 'Volume', kind: 'integer' },
    { header: 'Share', kind: 'percent' },
    { header: 'Change', kind: 'delta' },
    { header: 'Checked (UTC)', kind: 'datetime' },
  ],
  rows: [
    ['soc service', 2, 'https://example.com/soc?a=1&b=2', 1900, 0.254, 1.5, CHECKED],
    ['=SUM(A1)', '>100', null, null, null, -2, null],
  ],
};
const CONTEXT = [['Location', 'India']] as const;

/** The cells of a body row, by column. */
function body(sheet: ExportSheet, row: number, colors = NO_COLORS): CellObject[] {
  const layout = sheetLayout(sheet, CONTEXT, colors, WORDS);
  return layout.data[layout.headerRow + row] as CellObject[];
}

describe('sheet names', () => {
  it('cuts a name to 31 characters and takes out the characters a sheet name cannot hold', () => {
    expect(sheetNames(['A name that is far too long for a sheet tab'])).toEqual(['A name that is far too long for']);
    expect(sheetNames(["'Core: SOC/SIEM [2026]?*\\'"])).toEqual(['Core SOC SIEM 2026']);
  });

  it('numbers a name that is taken, whatever its case, and names a sheet with no name left', () => {
    expect(sheetNames(['Core', 'core', 'CORE', '[]'])).toEqual(['Core', 'core 2', 'CORE 3', 'Sheet 4']);
  });
});

describe('tile spans', () => {
  it('shares the columns out between tiles of about the same width, each with a column at least', () => {
    const widths = [46, 12, 12, 46, 15, 9, 12, 16, 10, 20, 22];
    const spans = tileSpans(widths, 4);
    expect(spans).toHaveLength(4);
    expect(spans.reduce((sum, span) => sum + span, 0)).toBe(widths.length);
    expect(tileSpans([20, 10, 10, 10], 4)).toEqual([1, 1, 1, 1]);
    expect(tileSpans([20, 10, 10, 10, 10], 4)).toEqual([1, 1, 1, 2]);
  });
});

describe('the layout of a sheet', () => {
  it('puts the title, the facts, the tiles and the header above the rows, and freezes them', () => {
    const layout = sheetLayout(SHEET, CONTEXT, NO_COLORS, WORDS);
    expect((layout.data[0]?.[0] as CellObject).value).toBe('Keywords');
    expect((layout.data[1]?.[0] as CellObject).value).toBe('Location: India');
    expect(layout.data).toHaveLength(layout.headerRow + SHEET.rows.length);
    expect(layout.stickyRowsCount).toBe(layout.headerRow);
    expect((layout.data[layout.headerRow - 1] as CellObject[]).map((cell) => cell.value)).toEqual(
      SHEET.columns.map((column) => column.header),
    );
    expect(layout.widths).toHaveLength(SHEET.columns.length);
  });

  it('names a run of columns that carry the same band in one cell over the header', () => {
    const banded: ExportSheet = {
      name: 'Prompts',
      columns: [
        { header: 'Prompt', kind: 'title' },
        { header: 'Mentioned', kind: 'integer', band: 'ChatGPT' },
        { header: 'Cited', kind: 'integer', band: 'ChatGPT' },
        { header: 'Mentioned', kind: 'integer', band: 'Gemini' },
      ],
      rows: [['a', 1, 2, 3]],
    };
    const layout = sheetLayout(banded, CONTEXT, NO_COLORS, WORDS);
    const band = layout.data[layout.headerRow - 2] as (CellObject | null)[];
    expect(band.map((cell) => cell?.value)).toEqual([undefined, 'ChatGPT', undefined, 'Gemini']);
    expect(band[1]).toMatchObject({ columnSpan: 2 });
    expect(band[2]).toBeNull();
    // The band is frozen with the header, and the filter still sits on the header row
    expect(layout.filter).toBe(`A${String(layout.headerRow)}:D${String(layout.headerRow + 1)}`);
  });

  it('leaves the tile rows out of a sheet without counts', () => {
    const plain: ExportSheet = { name: SHEET.name, columns: SHEET.columns, rows: SHEET.rows };
    expect(sheetLayout(plain, CONTEXT, NO_COLORS, WORDS).headerRow).toBe(
      sheetLayout(SHEET, CONTEXT, NO_COLORS, WORDS).headerRow - 3,
    );
  });

  it('writes each kind with its type and number format', () => {
    const [title, rank, url, volume, share, change, checked] = body(SHEET, 0);
    expect(title).toMatchObject({ value: 'soc service', type: String, fontWeight: 'bold' });
    expect(rank).toMatchObject({ value: 2, type: Number, format: '0', align: 'center' });
    expect(url).toMatchObject({ value: 'https://example.com/soc?a=1&b=2', type: String });
    expect(volume).toMatchObject({ value: 1900, type: Number, format: '#,##0', align: 'right' });
    expect(share).toMatchObject({ value: 0.254, type: Number, format: '0.0%' });
    expect(change).toMatchObject({ value: 1.5, type: Number, format: '+#,##0.0;-#,##0.0;0.0' });
    expect(checked).toMatchObject({ value: CHECKED, type: Date, format: 'yyyy-mm-dd hh:mm' });
  });

  it('an empty value is a cell with no value, never 0, and takes no number format', () => {
    const cells = body(SHEET, 1);
    for (const index of [2, 3, 4, 6]) {
      expect(cells[index]).not.toHaveProperty('value');
      expect(cells[index]).not.toHaveProperty('format');
    }
  });

  it('writes text a spreadsheet would read as a formula as text, and a rank beyond the depth as text', () => {
    const [title, rank] = body(SHEET, 1);
    expect(title).toMatchObject({ value: "'=SUM(A1)", type: String });
    expect(rank).toMatchObject({ value: '>100', type: String });
    expect(rank).not.toHaveProperty('format');
  });

  it('colors a change by its sign', () => {
    expect(body(SHEET, 0, COLORS)[5]).toMatchObject({ textColor: COLORS.positive });
    expect(body(SHEET, 1, COLORS)[5]).toMatchObject({ textColor: COLORS.negative });
  });

  it('puts filter buttons on the header and links the addresses', () => {
    const layout = sheetLayout(SHEET, CONTEXT, NO_COLORS, WORDS);
    const first = layout.headerRow + 1;
    expect(layout.filter).toBe(`A${String(layout.headerRow)}:G${String(layout.headerRow + 2)}`);
    expect(layout.links).toEqual([{ ref: `C${String(first)}`, url: 'https://example.com/soc?a=1&b=2' }]);
  });

  it('has no filter on a sheet without rows, and links only web addresses', () => {
    const empty = sheetLayout({ ...SHEET, rows: [] }, CONTEXT, NO_COLORS, WORDS);
    expect(empty.filter).toBeNull();
    const odd = sheetLayout(
      { name: 'Pages', columns: [{ header: 'URL', kind: 'url' }], rows: [['/path'], ['javascript:alert(1)']] },
      CONTEXT,
      NO_COLORS,
      WORDS,
    );
    expect(odd.links).toEqual([]);
  });

  it('keeps the first rows of a sheet past the cap and says so beside the facts', () => {
    const rows = Array.from({ length: MAX_ROWS + 5 }, (_, index) => [`keyword ${String(index)}`]);
    const layout = sheetLayout(
      { name: 'Big', columns: [{ header: 'Keyword', kind: 'title' }], rows },
      CONTEXT,
      NO_COLORS,
      WORDS,
    );
    expect(layout.data).toHaveLength(layout.headerRow + MAX_ROWS);
    expect((layout.data[1]?.[0] as CellObject).value).toContain(
      `First ${String(MAX_ROWS)} of ${String(MAX_ROWS + 5)} rows.`,
    );
    expect(layout.links.length).toBeLessThanOrEqual(MAX_LINKS);
  });
});

describe('the About sheet', () => {
  it('lists the facts, the rows of each sheet and the notes', () => {
    const layout = aboutLayout(CONTEXT, [{ name: 'Keywords', rows: 2 }], NO_COLORS, WORDS);
    const values = layout.data.flat().map((cell) => (cell as CellObject | null)?.value);
    expect(values).toEqual(expect.arrayContaining(['About', 'Location', 'India', 'Sheet', 'Rows', 'Keywords', 2]));
    expect(values).toContain('An empty cell means not known, never zero.');
  });
});

describe('the parts a sheet gets after it is written', () => {
  const XML = '<worksheet><sheetData></sheetData><mergeCells/><pageMargins/></worksheet>';

  it('adds the filter after the rows and the links before the page setup', () => {
    const out = withSheetExtras(XML, { filter: 'A7:C9', links: [{ ref: 'C8', url: 'https://example.com' }] });
    expect(out).toBe(
      '<worksheet><sheetData></sheetData><autoFilter ref="A7:C9"/><mergeCells/>' +
        '<hyperlinks><hyperlink ref="C8" r:id="rIdLink1"/></hyperlinks><pageMargins/></worksheet>',
    );
  });

  it('leaves a sheet with neither as it is, and ends a sheet without page setup with the links', () => {
    expect(withSheetExtras(XML, { filter: null, links: [] })).toBe(XML);
    expect(
      withSheetExtras('<worksheet><sheetData/></worksheet>', {
        filter: null,
        links: [{ ref: 'A1', url: 'https://x.io' }],
      }),
    ).toBe('<worksheet><sheetData/><hyperlinks><hyperlink ref="A1" r:id="rIdLink1"/></hyperlinks></worksheet>');
  });

  it('writes each address as an outside target, with the characters XML reserves written out', () => {
    expect(withLinkTargets('<Relationships></Relationships>', [{ ref: 'A1', url: 'https://x.io/?a=1&b="<2>"' }])).toBe(
      '<Relationships><Relationship Id="rIdLink1" ' +
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ' +
        'Target="https://x.io/?a=1&amp;b=&quot;&lt;2&gt;&quot;" TargetMode="External"/></Relationships>',
    );
  });
});

describe('the files', () => {
  it('names a file for the day in UTC', () => {
    expect(exportFileName('keywords', 'xlsx', new Date('2026-11-04T23:30:00Z'))).toBe('keywords-2026-11-04.xlsx');
    expect(exportFileName('keywords', 'csv', new Date('2026-11-04T00:00:00Z'))).toBe('keywords-2026-11-04.csv');
  });

  const book: ExportBook = { context: CONTEXT, sheets: [SHEET], words: WORDS };

  it('writes a workbook: a zip that holds the sheet, the About sheet, the filter and the link', async () => {
    const blob = await buildWorkbook(book, NO_COLORS);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // A .xlsx is a zip file: it starts with "PK", and stores the name of each member unpacked
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]);
    const names = new TextDecoder('latin1').decode(bytes);
    expect(names).toContain('xl/worksheets/sheet1.xml');
    expect(names).toContain('xl/worksheets/sheet2.xml');
    expect(names).not.toContain('xl/worksheets/sheet3.xml');
  });

  it('refuses a workbook with no sheet or with too many', async () => {
    await expect(buildWorkbook({ ...book, sheets: [] }, NO_COLORS)).rejects.toBeInstanceOf(ExportError);
    const many = Array.from({ length: 31 }, (_, index) => ({ ...SHEET, name: `Sheet ${String(index)}` }));
    await expect(buildWorkbook({ ...book, sheets: many }, NO_COLORS)).rejects.toMatchObject({
      reason: 'too-many-sheets',
    });
  });

  it('writes the table alone as CSV: a percent as 0 to 100, a time as text in UTC', async () => {
    const text = await buildCsv(SHEET).text();
    expect(text).toContain('Keyword,Rank,URL,Volume,Share,Change,Checked (UTC)\r\n');
    expect(text).toContain('soc service,2,https://example.com/soc?a=1&b=2,1900,25.4,1.5,2026-12-04 08:10 UTC\r\n');
    expect(text).not.toContain('Top 3');
  });

  it('writes a day as a day in CSV', async () => {
    const sheet: ExportSheet = {
      name: 'Pages',
      columns: [{ header: 'First seen', kind: 'date' }],
      rows: [[new Date('2026-12-04T00:00:00Z')]],
    };
    expect(await buildCsv(sheet).text()).toContain('First seen\r\n2026-12-04\r\n');
  });
});
