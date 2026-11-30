'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { readChangeLinks } from '../changes/change-links-panel';
import {
  changeLinksQuery,
  changesSummaryQuery,
  DEFAULT_PAGE_QUERY,
  isPageRowPage,
  pagesQuery,
} from '@/lib/internal-links/queries';
import type { LinksScope } from '@/lib/internal-links/types';

/** Rows asked for at a time: the API's most. */
const WINDOW = 200;
/** The most windows read for each kind, so a very changed crawl cannot start an unbounded run of reads. */
const MAX_LOST_WINDOWS = 10;
const MAX_PAGE_WINDOWS = 15;
const STALE_MS = 60_000;

export interface MapChanges {
  /** False for a crawl with no crawl before it to compare with: there is nothing to show. */
  compared: boolean;
  /** Pages added since the previous crawl, as url ids. */
  added: ReadonlySet<string>;
  /** Editorial links the previous crawl had and this one lost. */
  lost: readonly { from: string; to: string }[];
  /** A kind was cut at its limit: the overlay does not show every change. */
  cut: boolean;
}

const NOTHING: MapChanges = { compared: false, added: new Set(), lost: [], cut: false };

/**
 * What changed since the previous crawl, read with the reads the Changes tab uses (plan 13, P6): the summary, the
 * lost editorial links window by window, and the pages list with its change flag until the summary's count of added
 * pages is found. Nothing is read until `enabled`.
 */
async function readChanges(
  client: QueryClient,
  scope: LinksScope,
  run: string | null,
  signal: AbortSignal,
): Promise<MapChanges> {
  const summary = (await client.fetchQuery({ ...changesSummaryQuery(scope, run), staleTime: STALE_MS })).data;
  if (summary.previous_run_id === null || !summary.links_compared) return NOTHING;

  const lost: { from: string; to: string }[] = [];
  let cut = false;
  for (let window = 0; window < MAX_LOST_WINDOWS; window += 1) {
    signal.throwIfAborted();
    const offset = window * WINDOW;
    if (offset >= summary.editorial_lost) break;
    const page = readChangeLinks(
      await client.fetchQuery({
        ...changeLinksQuery(scope, { change: 'lost', linkScope: 'editorial', only: 'all', offset, limit: WINDOW }, run),
        staleTime: STALE_MS,
      }),
    );
    for (const row of page.data) lost.push({ from: row.source.url_id, to: row.target.url_id });
    if (page.data.length < WINDOW) break;
    if (window === MAX_LOST_WINDOWS - 1 && offset + WINDOW < summary.editorial_lost) cut = true;
  }

  const added = new Set<string>();
  let cursor: string | null = null;
  for (let window = 0; window < MAX_PAGE_WINDOWS && added.size < summary.pages_added; window += 1) {
    signal.throwIfAborted();
    const answer: unknown = await client.fetchQuery({
      ...pagesQuery(scope, { ...DEFAULT_PAGE_QUERY, include: ['changes'], limit: WINDOW, cursor }, run),
      staleTime: STALE_MS,
    });
    if (!isPageRowPage(answer)) throw new Error('The pages answer is not a page of rows');
    for (const row of answer.data) if (row.extras?.change?.is_new === true) added.add(row.url_id);
    if (!answer.page.has_more) break;
    cursor = answer.page.next_cursor;
    // Cut only when the list had more to give and the added pages were not all found
    if (window === MAX_PAGE_WINDOWS - 1 && added.size < summary.pages_added) cut = true;
  }
  return { compared: true, added, lost, cut };
}

export function useMapChanges(
  scope: LinksScope,
  run: string | null,
  enabled: boolean,
): { changes: MapChanges | undefined; loading: boolean; failed: boolean } {
  const client = useQueryClient();
  const read = useQuery({
    queryKey: ['internal-links', 'map-changes', scope, run],
    queryFn: ({ signal }) => readChanges(client, scope, run, signal),
    // A failed read says so at once instead of starting a dozen reads again
    retry: false,
    enabled,
    staleTime: STALE_MS,
  });
  return {
    changes: enabled ? read.data : undefined,
    loading: enabled && read.isPending,
    failed: enabled && read.isError,
  };
}
