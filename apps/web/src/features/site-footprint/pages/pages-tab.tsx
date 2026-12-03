'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { boardSortOf, sortString } from '../list-sort';
import { formatInteger } from '@/lib/format';
import { SEARCH_DELAY_MS, useSearchDraft } from '../use-search-draft';
import type { TabContext } from '../tab-context';
import { TablePanel } from '../table-panel';
import { siteOf } from '../text';
import { pageColumns } from './page-columns';
import { usePages } from './use-pages';
import { PressedGroup } from '@/components/app/filters/pressed-group';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { BoardTable, BoardTableSkeleton, type BoardSort } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';
import { useDebouncedValue } from '@/lib/dom/use-debounced-value';
import type { PagesScope } from '@/lib/site-footprint/types';

const DEFAULT_SORT = '-answers';
const OWNERS: readonly PagesScope[] = ['own', 'cited-with'];

/** "Your pages 26": the label with its count, or the label alone while the count is not known. */
const withCount = (label: string, count: number | null): string =>
  count === null ? label : `${label} ${formatInteger(count)}`;

/**
 * The Pages tab (WP-79 task 7): your pages the answers cite, or the pages of other sites cited with you. The API sorts,
 * searches and pages the list; the search, the sort and the toggle live in the address. A row opens the page drawer.
 */
export function PagesTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('siteFootprint');
  const { state, set, drawer } = context;
  const allPlatforms = state.platform === 'all';
  const commitSearch = useCallback((search: string) => set({ search }), [set]);
  const [searchText, setSearchText] = useSearchDraft(state.search, commitSearch);
  const q = useDebouncedValue(state.search, SEARCH_DELAY_MS);
  const sort = boardSortOf(state.sort, DEFAULT_SORT);
  const params = useMemo(
    () => ({ ...context.scope, scope: state.owner, q, sort: sortString(sort) }),
    // The sort is rebuilt from the address each render; its string is the value that matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context.scope, state.owner, q, state.sort],
  );
  const read = usePages(context.project, params);
  // The own list is the strip's pages. The other list's total comes with the own list's reads, and from this list's
  // own total while it is the one in view and not searched; the last known number stays while a search narrows it
  const cited = state.owner === 'own' ? read.otherTotal : state.search === '' ? read.total : null;
  const [citedWith, setCitedWith] = useState<number | null>(null);
  if (cited !== null && cited !== citedWith) setCitedWith(cited);
  const counts = { own: context.overview.strip?.pages ?? null, citedWith };
  const { setOrder } = drawer;
  useEffect(
    () =>
      setOrder(
        'footprint-page',
        read.rows.map((row) => row.id),
      ),
    [read.rows, setOrder],
  );

  const top = useMemo(() => read.rows.reduce((most, row) => Math.max(most, row.answers), 0), [read.rows]);
  const total = context.overview.strip?.answers ?? 0;
  const columns = useMemo(
    () => pageColumns({ t, scope: state.owner, allPlatforms, top, total }),
    [t, state.owner, allPlatforms, top, total],
  );
  const site = siteOf(context.brand, context.ownSite, t);

  const controls = (
    <PressedGroup<PagesScope>
      label={t('pages.ownerLabel')}
      value={state.owner}
      onValueChange={(owner) => set({ owner, sort: null })}
      items={OWNERS.map((value) => ({
        value,
        label: withCount(
          value === 'own'
            ? t('pages.owners.own', { own: String(context.own), domain: context.brand })
            : t('pages.owners.citedWith', { subject: context.subject }),
          value === 'own' ? counts.own : counts.citedWith,
        ),
      }))}
    />
  );

  let body: ReactNode;
  if (read.status === 'loading') {
    body = <BoardTableSkeleton columns={columns} />;
  } else if (read.status === 'error') {
    body = (
      <InlineError
        title={t('pages.loadFailedTitle')}
        reason={t('pages.loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={t('retry')}
      />
    );
  } else if (read.total === 0) {
    const searching = state.search !== '';
    body = (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={searching ? t('pages.noMatchTitle') : t('pages.emptyTitle')}
        reason={
          searching
            ? t('pages.noMatchReason', { query: state.search })
            : t(state.owner === 'own' ? 'pages.emptyReason' : 'pages.emptyCitedWithReason', { site })
        }
        primaryAction={
          searching ? (
            <Button variant="secondary" size="sm" onClick={() => set({ search: '' })}>
              {t('pages.clearSearch')}
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <BoardTable
        // A new list starts at its top, even when the sort was already the default
        key={state.owner}
        caption={t(state.owner === 'own' ? 'pages.captionOwn' : 'pages.captionCitedWith', {
          own: String(context.own),
          domain: context.brand,
        })}
        columns={columns}
        rows={read.rows}
        rowId={(row) => row.id}
        rowLabel={(row) => t('pages.open', { path: row.path })}
        identityTip={(row) => ({ content: row.title, detail: row.url })}
        onOpen={(row, opener) => drawer.open('footprint-page', row.id, opener)}
        activeId={drawer.activeId('footprint-page')}
        sort={sort}
        onSortChange={(next: BoardSort) => set({ sort: sortString(next) })}
        onEndReached={read.hasMore ? read.loadMore : undefined}
        busy={read.refetching || read.loadingMore}
      />
    );
  }
  return (
    <TablePanel
      search={searchText}
      onSearchChange={setSearchText}
      searchPlaceholder={t('pages.searchPlaceholder')}
      controls={controls}
      refetching={read.refetching}
      footerText={read.total === null ? null : t('panel.footer', { count: read.total })}
    >
      {body}
    </TablePanel>
  );
}
