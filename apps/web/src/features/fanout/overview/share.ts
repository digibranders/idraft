import { formatInteger, formatPercent } from '@/lib/format';

/** A count against its whole, as "12 · 34%"; the share is "Not known" when the whole is 0, never 0%. */
export function countAndShare(count: number, whole: number): string {
  return `${formatInteger(count)} · ${formatPercent(whole > 0 ? count / whole : null, { decimals: 0 })}`;
}
