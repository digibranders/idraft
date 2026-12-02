import type { LinkIndex } from './graph-view';

/**
 * The Link map's Click paths view (no drawing): a ladder of clicks. The first row is the start page; each row
 * below holds the pages the chosen page of the row above links to, and the last row holds the choices after the
 * chain. The links are the ones the map has, so a path here is a path a visitor can click.
 */
export interface PathRow {
  /** 0 for the start page, then the number of clicks from it. */
  step: number;
  ids: string[];
  /** The page of this row on the chain, null in the row of choices after the last page. */
  picked: string | null;
  /** Pages the row leaves out to stay short. */
  more: number;
}

/** The most pages a row shows: more would not fit one line of the view, and the panel lists the rest. */
export const ROW_MAX = 18;

/** The fewest clicks from `from` to `to`, both included, or null when the links never lead there. */
export function shortestChain(index: LinkIndex, from: string, to: string): string[] | null {
  if (from === to) return [from];
  const before = new Map<string, string>();
  const queue = [from];
  for (let at = 0; at < queue.length; at += 1) {
    const page = queue[at] ?? '';
    for (const next of index.linksOut.get(page) ?? []) {
      if (next === from || before.has(next)) continue;
      before.set(next, page);
      if (next === to) {
        const chain = [to];
        for (let back = before.get(to); back !== undefined; back = before.get(back)) chain.unshift(back);
        return chain;
      }
      queue.push(next);
    }
  }
  return null;
}

/** True while every page of the chain is linked from the page before it. */
export function validChain(index: LinkIndex, chain: readonly string[]): boolean {
  return (
    chain.length > 0 && chain.every((id, at) => at === 0 || (index.linksOut.get(chain[at - 1] ?? '')?.has(id) ?? false))
  );
}

export interface PathRowsInput {
  index: LinkIndex;
  /** The pages clicked, the start page first. */
  chain: readonly string[];
  /** The page with the largest weight comes first in a row. */
  weight: (id: string) => number;
}

export function pathRows({ index, chain, weight }: PathRowsInput): PathRow[] {
  const first = chain[0];
  if (first === undefined) return [];
  const rows: PathRow[] = [{ step: 0, ids: [first], picked: first, more: 0 }];
  for (let step = 1; step <= chain.length; step += 1) {
    const parent = chain[step - 1] ?? '';
    const picked = chain[step] ?? null;
    const behind = new Set(chain.slice(0, step));
    const options = [...(index.linksOut.get(parent) ?? [])]
      .filter((id) => !behind.has(id) || id === picked)
      .sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
    const kept = options.slice(0, ROW_MAX);
    // The chosen page stays in sight, in the place its weight gives it, even when it would be cut
    if (picked !== null && !kept.includes(picked)) kept[ROW_MAX - 1] = picked;
    rows.push({ step, ids: kept, picked, more: options.length - kept.length });
  }
  return rows;
}
