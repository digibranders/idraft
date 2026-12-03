import { formatInteger, formatPercent } from '@/lib/format';
import type { FootprintOverview } from '@/lib/site-footprint/types';

/** An answer count of a card row against the answers that cite the brand, as "20 · 21%". `answers` is the strip's. */
export function shareOf(count: number, strip: FootprintOverview['strip']): { text: string; percent: string } {
  const percent = formatPercent(strip !== null && strip.answers > 0 ? count / strip.answers : 0, { decimals: 0 });
  return { text: `${formatInteger(count)} \u00b7 ${percent}`, percent };
}
