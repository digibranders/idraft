import type { CellObject, Feature, Sheet, SheetData } from 'write-excel-file/universal';

import { DATE_FORMAT, DATETIME_FORMAT, INTEGER_FORMAT, KIND_RULES } from './column-kinds';
import type { WorkbookColors } from './export-colors';
import type {
  ColumnKind,
  ContextLine,
  ExportBook,
  ExportFormat,
  ExportKpi,
  ExportSheet,
  ExportValue,
  ExportWords,
} from './workbook-types';
import { csvBlob, safeText, type CsvCell } from '@/lib/csv/csv-write';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The rows a sheet holds at most: past it the sheet keeps the first rows and says so (the design's section 7.2). */
export const MAX_ROWS = 25_000;
/** The sheets of a workbook at most, the About sheet not counted. */
export const MAX_SHEETS = 30;
/** Excel opens a sheet with at most 65,530 links; the addresses after them stay text. */
export const MAX_LINKS = 65_530;
/** The longest address Excel takes as a link. */
const MAX_LINK_LENGTH = 2000;
const MAX_KPIS = 6;
const SHEET_NAME_LENGTH = 31;

export type ExportErrorReason = 'no-sheets' | 'too-many-sheets';

/** A workbook that cannot be written as it was asked for. */
export class ExportError extends Error {
  constructor(readonly reason: ExportErrorReason) {
    super(`The workbook cannot be written: ${reason}`);
    this.name = 'ExportError';
  }
}

/** Row heights in points. The rows above the table are frozen with it, so they stay compact. */
const HEIGHT = {
  title: 30,
  context: 18,
  gap: 6,
  kpiLabel: 15,
  kpiValue: 28,
  gapBeforeTable: 8,
  band: 20,
  header: 26,
  row: 20,
};

const FONT = 'Calibri';
const BODY_SIZE = 11;
const SMALL_SIZE = 10;
const KPI_FORMAT: Readonly<Record<NonNullable<ExportKpi['kind']>, string>> = {
  integer: '#,##0',
  decimal: '#,##0.0',
  percent: '0.0%',
};

const PLAIN: CellObject = { fontFamily: FONT, alignVertical: 'center' };

/** A color as a cell style; no style where the color could not be read, so the sheet keeps its default. */
const textOf = (color: string): Partial<CellObject> => (color === '' ? {} : { textColor: color });
const fillOf = (color: string): Partial<CellObject> => (color === '' ? {} : { backgroundColor: color });

/** Ranks in the top 3, the top 10 and the top 20 get a color; beyond that a rank is plain. */
function rankStyle(value: ExportValue, colors: WorkbookColors): Partial<CellObject> {
  if (typeof value !== 'number') return textOf(colors.muted);
  if (value <= 3) return { ...textOf(colors.positive), ...fillOf(colors.positiveSubtle), fontWeight: 'bold' };
  if (value <= 10) return { ...textOf(colors.brand), ...fillOf(colors.brandSubtle), fontWeight: 'bold' };
  if (value <= 20) return { ...textOf(colors.warning), ...fillOf(colors.warningSubtle) };
  return {};
}

/** What a kind adds to the style of a body cell, given its value. */
function kindStyle(kind: ColumnKind, value: ExportValue, colors: WorkbookColors): Partial<CellObject> {
  if (kind === 'title') return { fontWeight: 'bold' };
  if (kind === 'url') return { ...textOf(colors.brand), fontSize: SMALL_SIZE };
  if (kind === 'datetime') return { ...textOf(colors.muted), fontSize: SMALL_SIZE };
  if (kind === 'rank') return rankStyle(value, colors);
  if (kind === 'delta' && typeof value === 'number' && value !== 0) {
    return textOf(value > 0 ? colors.positive : colors.negative);
  }
  return {};
}

/** Text that starts at the left edge of its cell is set in by one step, so it does not touch a figure beside it. */
const indentOf = (kind: ColumnKind): number => (KIND_RULES[kind].align === 'left' ? 1 : 0);

const WINDOWS_EPOCH_YEAR = 1900;

/** A value as its cell: typed, with the format of its kind. Nothing is a cell with a style and no value. */
function valueCell(value: ExportValue, kind: ColumnKind): Partial<CellObject> {
  // An empty cell takes no number format: the writer refuses a format on a cell without a type
  if (value === null) return {};
  const { format } = KIND_RULES[kind];
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { value, type: Number, ...(format === undefined ? {} : { format }) } : {};
  }
  if (value instanceof Date) {
    // A moment a sheet cannot hold (no date, or one before its calendar starts) is no cell
    if (Number.isNaN(value.getTime()) || value.getUTCFullYear() < WINDOWS_EPOCH_YEAR) return {};
    return { value, type: Date, format: kind === 'date' ? DATE_FORMAT : DATETIME_FORMAT };
  }
  return { value: safeText(value), type: String };
}

function widthOf(column: number, sheet: ExportSheet, rows: ExportSheet['rows']): number {
  const kind = sheet.columns[column]?.kind ?? 'text';
  const header = (sheet.columns[column]?.header ?? '').length + 3;
  const rule = KIND_RULES[kind].width;
  if (typeof rule === 'number') return Math.max(rule, header);
  const [min, max] = rule;
  let longest = header;
  for (const row of rows) {
    const value = row[column];
    if (typeof value === 'string' && value.length + 2 > longest) longest = value.length + 2;
    if (longest >= max) break;
  }
  return Math.min(max, Math.max(min, longest));
}

/** A cell that covers `span` columns: the cell, then the cells it covers, which a workbook leaves empty. */
const spanned = (cell: CellObject, span: number): (CellObject | null)[] => [
  { ...cell, columnSpan: span },
  ...Array.from({ length: Math.max(0, span - 1) }, () => null),
];

/**
 * How many columns each tile covers, so the tiles are about as wide as one another: a tile takes columns
 * until it reaches its share of the table's width, and leaves at least one column for each tile after it.
 */
export function tileSpans(widths: readonly number[], tiles: number): number[] {
  const share = widths.reduce((sum, width) => sum + width, 0) / tiles;
  const spans: number[] = [];
  let next = 0;
  for (let tile = 0; tile < tiles; tile += 1) {
    const last = tile === tiles - 1;
    const room = widths.length - next - (tiles - 1 - tile);
    let span = 1;
    let covered = widths[next] ?? 0;
    while (!last && span < room && covered + (widths[next + span] ?? 0) / 2 < share) {
      covered += widths[next + span] ?? 0;
      span += 1;
    }
    spans.push(last ? Math.max(1, widths.length - next) : span);
    next += spans[tile] ?? 1;
  }
  return spans;
}

/**
 * The names of the tabs: what a sheet name can hold (31 characters, none of `: \ / ? * [ ]`, no apostrophe at
 * either end), a name that is taken numbered whatever its case, and a name with nothing left a sheet number.
 */
export function sheetNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name, index) => {
    const position = String(index + 1);
    const clean = name
      .replaceAll(/[:\\/?*[\]]/g, ' ')
      .replaceAll(/\s+/g, ' ')
      .trim()
      .replaceAll(/^'+|'+$/g, '')
      .trim();
    const base = clean === '' ? `Sheet ${position}` : clean.slice(0, SHEET_NAME_LENGTH).trim();
    const suffix = ` ${position}`;
    const unique = taken.has(base.toLowerCase())
      ? `${base.slice(0, SHEET_NAME_LENGTH - suffix.length).trim()}${suffix}`
      : base;
    taken.add(unique.toLowerCase());
    return unique;
  });
}

/** The letters of a column: A for the first, AA for the 27th. */
function columnLetters(index: number): string {
  let letters = '';
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters;
}

export interface SheetLink {
  /** The cell, as `C8`. */
  ref: string;
  url: string;
}

export interface SheetLayout {
  data: SheetData;
  widths: number[];
  /** The rows above the body, the header among them: the header is row `headerRow`, counted from 1. */
  headerRow: number;
  stickyRowsCount: number;
  /** The range the filter buttons cover, or null on a sheet without rows. */
  filter: string | null;
  links: SheetLink[];
}

const contextText = (context: readonly ContextLine[]): string =>
  context.map(([label, value]) => `${label}: ${value}`).join('     |     ');

function tileRow(
  kpis: readonly ExportKpi[],
  spans: readonly number[],
  colors: WorkbookColors,
  cellOf: (kpi: ExportKpi) => CellObject,
): (CellObject | null)[] {
  return kpis.flatMap((kpi, index) => {
    const cell: CellObject = {
      ...cellOf(kpi),
      ...fillOf(colors.brandSubtle),
      ...(index === 0 || colors.surface === ''
        ? {}
        : { leftBorderStyle: 'thick' as const, leftBorderColor: colors.surface }),
    };
    return spanned(cell, spans[index] ?? 1);
  });
}

/** The row over the header: each run of columns that carry the same band under one cell with its name. */
function bandRow(sheet: ExportSheet, colors: WorkbookColors): (CellObject | null)[] {
  const row: (CellObject | null)[] = [];
  for (let start = 0; start < sheet.columns.length;) {
    const band = sheet.columns[start]?.band;
    let end = start + 1;
    while (band !== undefined && sheet.columns[end]?.band === band) end += 1;
    const cell: CellObject = { ...PLAIN, height: HEIGHT.band };
    row.push(
      ...(band === undefined
        ? [cell]
        : spanned(
            {
              ...cell,
              ...textOf(colors.ink),
              ...fillOf(colors.stripe),
              value: safeText(band),
              type: String,
              fontSize: SMALL_SIZE,
              fontWeight: 'bold',
              align: 'center',
            },
            end - start,
          )),
    );
    start = end;
  }
  return row;
}

/**
 * One sheet, as the writer takes it: the title and what was exported, the figures as tiles, then the table under a
 * frozen header. Figures carry their number format, text is written so a spreadsheet does not read it as a formula,
 * a value that is not known is an empty cell, and the first column is frozen.
 */
export function sheetLayout(
  sheet: ExportSheet,
  context: readonly ContextLine[],
  colors: WorkbookColors,
  words: ExportWords,
): SheetLayout {
  const columns = sheet.columns.length;
  const rows = sheet.rows.length > MAX_ROWS ? sheet.rows.slice(0, MAX_ROWS) : sheet.rows;
  const widths = sheet.columns.map((_, index) => widthOf(index, sheet, rows));
  // A tile needs a column of its own
  const kpis = (sheet.kpis ?? []).slice(0, Math.min(MAX_KPIS, columns));
  const facts = [
    contextText(context),
    ...(rows.length < sheet.rows.length ? [words.capped(rows.length, sheet.rows.length)] : []),
  ].filter((text) => text !== '');

  const gap = (height: number): CellObject[] => [{ ...PLAIN, height }];
  const above: SheetData = [
    spanned(
      {
        ...PLAIN,
        ...textOf(colors.ink),
        value: safeText(sheet.title ?? sheet.name),
        type: String,
        fontSize: 18,
        fontWeight: 'bold',
        height: HEIGHT.title,
      },
      columns,
    ),
    spanned(
      {
        ...PLAIN,
        ...textOf(colors.muted),
        value: safeText(facts.join('     |     ')),
        type: String,
        fontSize: SMALL_SIZE,
        height: HEIGHT.context,
      },
      columns,
    ),
  ];
  if (kpis.length > 0) {
    const spans = tileSpans(widths, kpis.length);
    above.push(
      gap(HEIGHT.gap),
      tileRow(kpis, spans, colors, (kpi) => ({
        ...PLAIN,
        ...textOf(colors.muted),
        value: safeText(kpi.label),
        type: String,
        fontSize: SMALL_SIZE,
        indent: 1,
        height: HEIGHT.kpiLabel,
      })),
      tileRow(kpis, spans, colors, (kpi) => ({
        ...PLAIN,
        ...textOf(colors.brand),
        ...(kpi.value === null ? {} : { value: kpi.value, type: Number, format: KPI_FORMAT[kpi.kind ?? 'integer'] }),
        align: 'left',
        fontSize: 20,
        fontWeight: 'bold',
        indent: 1,
        height: HEIGHT.kpiValue,
      })),
    );
  }
  above.push(gap(HEIGHT.gapBeforeTable));
  if (sheet.columns.some((column) => column.band !== undefined)) above.push(bandRow(sheet, colors));
  above.push(
    sheet.columns.map((column): CellObject => ({
      ...PLAIN,
      ...textOf(colors.onInk),
      ...fillOf(colors.ink),
      value: safeText(column.header),
      type: String,
      fontSize: 10.5,
      fontWeight: 'bold',
      align: KIND_RULES[column.kind].align,
      indent: indentOf(column.kind),
      height: HEIGHT.header,
    })),
  );

  const headerRow = above.length;
  const lastRow = rows.length - 1;
  const links: SheetLink[] = [];
  const body = rows.map((row, rowIndex) =>
    sheet.columns.map((column, index): CellObject => {
      const value = row[index] ?? null;
      const { kind } = column;
      if (
        kind === 'url' &&
        typeof value === 'string' &&
        links.length < MAX_LINKS &&
        value.length <= MAX_LINK_LENGTH &&
        /^https?:\/\//i.test(value)
      ) {
        links.push({ ref: `${columnLetters(index)}${String(headerRow + rowIndex + 1)}`, url: value });
      }
      return {
        ...PLAIN,
        ...textOf(colors.ink),
        fontSize: BODY_SIZE,
        align: KIND_RULES[kind].align,
        indent: indentOf(kind),
        height: HEIGHT.row,
        ...(rowIndex % 2 === 1 ? fillOf(colors.stripe) : {}),
        ...(rowIndex === lastRow && colors.line !== ''
          ? { bottomBorderStyle: 'thin' as const, bottomBorderColor: colors.line }
          : {}),
        ...kindStyle(kind, value, colors),
        ...valueCell(value, kind),
      };
    }),
  );

  return {
    data: [...above, ...body],
    widths,
    headerRow,
    stickyRowsCount: headerRow,
    filter:
      rows.length === 0 || columns === 0
        ? null
        : `A${String(headerRow)}:${columnLetters(columns - 1)}${String(headerRow + rows.length)}`,
    links,
  };
}

const ABOUT_WIDTHS = [30, 70];

/** The last sheet: what was exported, how many rows each sheet holds, and the notes every workbook carries. */
export function aboutLayout(
  context: readonly ContextLine[],
  sheets: readonly { name: string; rows: number }[],
  colors: WorkbookColors,
  words: ExportWords,
): SheetLayout {
  const label = (value: string): CellObject => ({
    ...PLAIN,
    ...textOf(colors.muted),
    value: safeText(value),
    type: String,
    fontSize: BODY_SIZE,
    // An indent is drawn only on a cell that names its alignment
    align: 'left',
    indent: 1,
    height: HEIGHT.row,
  });
  const text = (value: string): CellObject => ({ ...label(value), ...textOf(colors.ink) });
  const head = (value: string, align: 'left' | 'right'): CellObject => ({
    ...label(value),
    ...textOf(colors.onInk),
    ...fillOf(colors.ink),
    fontSize: 10.5,
    fontWeight: 'bold',
    align,
    height: HEIGHT.header,
  });
  const gap: CellObject[] = [{ ...PLAIN, height: HEIGHT.gapBeforeTable }];
  const data: SheetData = [
    spanned({ ...text(words.about), fontSize: 18, fontWeight: 'bold', indent: 0, height: HEIGHT.title }, 2),
    gap,
    ...context.map(([name, value]) => [label(name), text(value)]),
    gap,
    [head(words.sheet, 'left'), head(words.rows, 'right')],
    ...sheets.map((sheet) => [
      text(sheet.name),
      { ...text(''), value: sheet.rows, type: Number, format: INTEGER_FORMAT, align: 'right' as const },
    ]),
    gap,
    ...words.notes.map((note) => spanned({ ...label(note), wrap: true }, 2)),
  ];
  return { data, widths: ABOUT_WIDTHS, headerRow: 0, stickyRowsCount: 0, filter: null, links: [] };
}

const xmlText = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const linkId = (index: number): string => `rIdLink${String(index + 1)}`;

/**
 * A written sheet with its filter buttons and its links. The writer has neither, so they are put into its XML in the
 * order the format asks for: the filter right after the rows, the links before the page setup.
 */
export function withSheetExtras(xml: string, extras: Pick<SheetLayout, 'filter' | 'links'>): string {
  let out = xml;
  if (extras.filter !== null) {
    out = out.replace('</sheetData>', `</sheetData><autoFilter ref="${extras.filter}"/>`);
  }
  if (extras.links.length > 0) {
    const links = extras.links.map((link, index) => `<hyperlink ref="${link.ref}" r:id="${linkId(index)}"/>`).join('');
    const before = ['<printOptions', '<pageMargins', '<pageSetup', '<drawing', '</worksheet>'].find((tag) =>
      out.includes(tag),
    );
    if (before !== undefined) out = out.replace(before, `<hyperlinks>${links}</hyperlinks>${before}`);
  }
  return out;
}

/** The relationships of a sheet with the address of each of its links, as a target outside the file. */
export function withLinkTargets(xml: string, links: readonly SheetLink[]): string {
  const targets = links
    .map(
      (link, index) =>
        `<Relationship Id="${linkId(index)}" ` +
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ' +
        `Target="${xmlText(link.url)}" TargetMode="External"/>`,
    )
    .join('');
  return xml.replace('</Relationships>', `${targets}</Relationships>`);
}

/** Puts each sheet's filter and links into the files the writer made for it. */
function extrasFeature(layouts: readonly SheetLayout[]): Feature<Blob> {
  const none: Pick<SheetLayout, 'filter' | 'links'> = { filter: null, links: [] };
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform: (content, _options, { sheetIndex }) => withSheetExtras(content, layouts[sheetIndex] ?? none),
        },
        'xl/worksheets/_rels/sheet{id}.xml.rels': {
          transform: (content, _options, { sheetIndex }) => withLinkTargets(content, layouts[sheetIndex]?.links ?? []),
        },
      },
    },
  };
}

/**
 * The workbook: one sheet for each table, then the About sheet. Every sheet has its title, what was exported, its
 * figures as tiles and its table under a frozen header with filter buttons; addresses are links. The writer loads on
 * first use.
 */
export async function buildWorkbook(book: ExportBook, colors: WorkbookColors): Promise<Blob> {
  if (book.sheets.length === 0) throw new ExportError('no-sheets');
  if (book.sheets.length > MAX_SHEETS) throw new ExportError('too-many-sheets');
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const names = sheetNames([...book.sheets.map((sheet) => sheet.name), book.words.about]);
  const layouts = [
    ...book.sheets.map((sheet) => sheetLayout(sheet, book.context, colors, book.words)),
    aboutLayout(
      book.context,
      book.sheets.map((sheet, index) => ({
        name: names[index] ?? sheet.name,
        rows: Math.min(sheet.rows.length, MAX_ROWS),
      })),
      colors,
      book.words,
    ),
  ];
  const sheets = layouts.map((layout, index): Sheet<Blob> => ({
    data: layout.data,
    sheet: names[index] ?? '',
    columns: layout.widths.map((width) => ({ width })),
    showGridLines: false,
    orientation: 'landscape',
    ...(layout.stickyRowsCount > 0 ? { stickyRowsCount: layout.stickyRowsCount, stickyColumnsCount: 1 } : {}),
  }));
  return writeExcelFile(sheets, { fontFamily: FONT, fontSize: BODY_SIZE, features: [extrasFeature(layouts)] }).toBlob();
}

const TEN = 10;
const PERCENT = 100;

/** A value as the CSV has it: a percent as 0 to 100 to one decimal, a day as a day and a moment in whole minutes, UTC. */
function csvCell(value: ExportValue, kind: ColumnKind): CsvCell {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const iso = value.toISOString();
    return kind === 'date' ? iso.slice(0, 10) : `${iso.slice(0, 16).replace('T', ' ')} UTC`;
  }
  if (typeof value === 'number' && kind === 'percent') return Math.round(value * PERCENT * TEN) / TEN;
  return typeof value === 'string' ? safeText(value) : value;
}

/** The table alone: the figures above it would break it for most tools, so they are left to the workbook. */
export const buildCsv = (sheet: ExportSheet): Blob =>
  csvBlob({
    header: sheet.columns.map((column) => column.header),
    rows: sheet.rows.map((row) => sheet.columns.map((column, index) => csvCell(row[index] ?? null, column.kind))),
  });

/** The name of a file: what it holds and the day, in UTC. */
export const exportFileName = (subject: string, format: ExportFormat, now: Date): string =>
  `${subject}-${now.toISOString().slice(0, 10)}.${format}`;
