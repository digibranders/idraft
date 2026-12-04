'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, type ReactElement, type ReactNode } from 'react';

import { boardSortOf, sortString } from '../list-sort';
import type { TabContext } from '../tab-context';
import { TablePanel } from '../toolbar';
import { promptColumns } from './prompt-columns';
import { usePrompts } from './use-prompts';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { BoardTable, BoardTableSkeleton, type BoardSort } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';

const DEFAULT_SORT = '-answers_with_fanout';

/**
 * The Prompts tab: one row per prompt with answers in the window, from `fanout-prompts`. A row opens the prompt drawer
 * and sets the order the drawer steps through.
 */
export function PromptsTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.prompts');
  const common = useTranslations('common');
  const { state, set, drawer, filters, source } = context;
  const read = usePrompts(source, filters, { sort: state.sort ?? DEFAULT_SORT, search: state.search });
  const { setOrder } = drawer;
  useEffect(
    () =>
      setOrder(
        'fanout-prompt',
        read.rows.map((row) => row.prompt_id),
      ),
    [read.rows, setOrder],
  );
  const columns = useMemo(() => promptColumns(t), [t]);
  const sort = boardSortOf(state.sort, DEFAULT_SORT);

  let body: ReactNode;
  if (read.status === 'loading') {
    body = <BoardTableSkeleton columns={columns} />;
  } else if (read.status === 'error') {
    body = (
      <InlineError
        title={t('loadFailedTitle')}
        reason={t('loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={common('retry')}
      />
    );
  } else if (read.rows.length === 0) {
    const searching = state.search !== '';
    body = (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={searching ? t('noMatchTitle') : t('emptyTitle')}
        reason={searching ? t('noMatchReason', { query: state.search }) : t('emptyReason')}
        primaryAction={
          searching ? (
            <Button variant="secondary" size="sm" onClick={() => set({ search: '' })}>
              {t('clearSearch')}
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <BoardTable
        caption={t('caption')}
        columns={columns}
        rows={read.rows}
        rowId={(row) => row.prompt_id}
        rowLabel={(row) => t('open', { prompt: row.text })}
        identityTip={(row) => ({ content: row.text })}
        onOpen={(row, opener) => drawer.open('fanout-prompt', row.prompt_id, opener)}
        activeId={drawer.activeId('fanout-prompt')}
        sort={sort}
        onSortChange={(next: BoardSort) => set({ sort: sortString(next) })}
        onEndReached={read.hasMore ? read.loadMore : undefined}
        busy={read.refetching}
      />
    );
  }
  return (
    <TablePanel
      search={state.search}
      onSearchChange={(search) => set({ search })}
      searchLabel={t('searchLabel')}
      refetching={read.refetching}
      footerText={read.total === null ? null : t('footer', { count: read.total })}
    >
      {body}
    </TablePanel>
  );
}
