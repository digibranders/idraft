'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, type ReactElement, type ReactNode } from 'react';

import { boardSortOf, sortString } from '../list-sort';
import { SEARCH_DELAY_MS, useSearchDraft } from '../use-search-draft';
import type { TabContext } from '../tab-context';
import { TablePanel } from '../table-panel';
import { siteOf } from '../text';
import { promptColumns } from './prompt-columns';
import { usePrompts } from './use-prompts';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { BoardTable, BoardTableSkeleton, type BoardSort } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';
import { useDebouncedValue } from '@/lib/dom/use-debounced-value';

const DEFAULT_SORT = '-volume';

/**
 * The Prompts tab (WP-79 task 8): the prompts whose answers cite the brand, with the modeled volume ("Not known" under All
 * platforms), the pages and sites each answer cites and, for ChatGPT only, the searches it ran. A row opens the prompt drawer.
 */
export function PromptsTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('siteFootprint');
  const { state, set, drawer } = context;
  const commitSearch = useCallback((search: string) => set({ search }), [set]);
  const [searchText, setSearchText] = useSearchDraft(state.search, commitSearch);
  const q = useDebouncedValue(state.search, SEARCH_DELAY_MS);
  const sort = boardSortOf(state.sort, DEFAULT_SORT);
  const params = useMemo(
    () => ({ ...context.scope, q, sort: state.sort ?? DEFAULT_SORT }),
    [context.scope, q, state.sort],
  );
  const read = usePrompts(context.project, params);
  const { setOrder } = drawer;
  useEffect(
    () =>
      setOrder(
        'footprint-prompt',
        read.rows.map((row) => row.id),
      ),
    [read.rows, setOrder],
  );
  const columns = useMemo(
    () => promptColumns({ t, allPlatforms: state.platform === 'all', chatGpt: state.platform === 'chatgpt_web' }),
    [t, state.platform],
  );
  const site = siteOf(context.brand, context.ownSite, t);

  let body: ReactNode;
  if (read.status === 'loading') {
    body = <BoardTableSkeleton columns={columns} />;
  } else if (read.status === 'error') {
    body = (
      <InlineError
        title={t('prompts.loadFailedTitle')}
        reason={t('prompts.loadFailedReason')}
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
        title={searching ? t('prompts.noMatchTitle') : t('prompts.emptyTitle')}
        reason={searching ? t('prompts.noMatchReason', { query: state.search }) : t('prompts.emptyReason', { site })}
        primaryAction={
          searching ? (
            <Button variant="secondary" size="sm" onClick={() => set({ search: '' })}>
              {t('prompts.clearSearch')}
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <BoardTable
        caption={t('prompts.caption', { own: String(context.own), domain: context.brand })}
        columns={columns}
        rows={read.rows}
        rowId={(row) => row.id}
        rowLabel={(row) => t('prompts.open', { query: row.query })}
        identityTip={(row) => ({ content: row.query })}
        onOpen={(row, opener) => drawer.open('footprint-prompt', row.id, opener)}
        activeId={drawer.activeId('footprint-prompt')}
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
      searchPlaceholder={t('prompts.searchPlaceholder')}
      refetching={read.refetching}
      footerText={read.total === null ? null : t('panel.footer', { count: read.total })}
    >
      {body}
    </TablePanel>
  );
}
