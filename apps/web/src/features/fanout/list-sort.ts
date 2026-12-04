import type { BoardSort } from '@/components/app/table/board-table';

/** A sort as the address and the routes write it: the key, with a `-` before it for descending. */
export const sortString = (sort: BoardSort): string => `${sort.dir === 'desc' ? '-' : ''}${sort.key}`;

/** The sort the address holds, or the tab's default. */
export function boardSortOf(raw: string | null, fallback: string): BoardSort {
  const text = raw ?? fallback;
  return text.startsWith('-') ? { key: text.slice(1), dir: 'desc' } : { key: text, dir: 'asc' };
}
