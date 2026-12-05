import type { ColumnKind } from './workbook-types';

export interface KindRule {
  align: 'left' | 'center' | 'right';
  /** The number format of a number or a moment of this kind; none for text. */
  format?: string;
  /** A width of its own in characters, or the least and the most of a width sized from what the column holds. */
  width: number | readonly [min: number, max: number];
}

export const INTEGER_FORMAT = '#,##0';
export const DATE_FORMAT = 'yyyy-mm-dd';
export const DATETIME_FORMAT = 'yyyy-mm-dd hh:mm';

/** How each kind of column is written (the design's section 4.4 and 4.5). */
export const KIND_RULES: Readonly<Record<ColumnKind, KindRule>> = {
  title: { align: 'left', width: [26, 60] },
  text: { align: 'left', width: [14, 40] },
  url: { align: 'left', width: [30, 46] },
  list: { align: 'left', width: [18, 30] },
  tag: { align: 'center', width: 14 },
  integer: { align: 'right', format: INTEGER_FORMAT, width: 15 },
  decimal: { align: 'right', format: '#,##0.0', width: 12 },
  percent: { align: 'right', format: '0.0%', width: 12 },
  currency: { align: 'right', format: '[$$-409]#,##0.00', width: 12 },
  delta: { align: 'right', format: '+#,##0.0;-#,##0.0;0.0', width: 12 },
  rank: { align: 'center', format: '0', width: 12 },
  score: { align: 'center', format: '0', width: 10 },
  date: { align: 'center', format: DATE_FORMAT, width: 14 },
  datetime: { align: 'center', format: DATETIME_FORMAT, width: 20 },
};
