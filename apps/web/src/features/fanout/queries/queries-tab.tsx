'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, type ReactElement, type ReactNode } from 'react';

import { queryTargetId } from '../drawers/targets';
import { boardSortOf, sortString } from '../list-sort';
import type { TabContext } from '../tab-context';
import { TablePanel } from '../toolbar';
import { queryColumns } from './query-columns';
import { useQueryRows } from './use-queries';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { BoardTable, BoardTableSkeleton, type BoardSort } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { rowKey, type FanoutQueryRow } from '@/lib/fanout';
import { formatTableDate } from '@/lib/format';

const DEFAULT_SORT = '-observations';
const FILTERS = ['all', 'none', 'retrieved', 'cited'] as const;
type OwnFilter = (typeof FILTERS)[number];
const SKELETON_COLUMNS = [
  ['query', null],
  ['answers', 152],
  ['trend', 112],
  ['prompts', 112],
  ['own', 184],
  ['pages', 176],
  ['lastSeen', 128],
] as const;
const DAY_MS = 86_400_000;

/** The Fan-out queries tab: every fan-out query of the window, with your site's standing in the answers that issued it. */
export function QueriesTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.queries');
  const page = useTranslations('fanout.page');
  const common = useTranslations('common');
  const fanout = useTranslations('fanout');
  const { state, set, drawer, filters, platform, timeZone } = context;
  const sort = boardSortOf(state.sort, DEFAULT_SORT);
  const read = useQueryRows(context.source, filters, { sort: sortString(sort), search: state.search, own: state.own });
  const engine = filters.engine.engine_code;
  const windowDays = Math.round((Date.parse(filters.to) - Date.parse(filters.from)) / DAY_MS) + 1;

  const ids = useMemo(() => read.rows.map((row) => queryTargetId(engine, row.normalized_text)), [read.rows, engine]);
  const { setOrder } = drawer;
  useEffect(() => setOrder('fanout-query', ids), [ids, setOrder]);

  const { meta, verdict } = read;
  const columns = useMemo(
    () => (meta === null ? [] : queryColumns({ t, meta, verdict, timeZone, platform })),
    [t, meta, verdict, timeZone, platform],
  );
  const onSortChange = useCallback(
    (next: BoardSort) => set({ sort: sortString(next) === DEFAULT_SORT ? null : sortString(next) }),
    [set],
  );

  const controls = (
    <Select<OwnFilter>
      size="sm"
      aria-label={t('filterLabel')}
      value={state.own ?? 'all'}
      onValueChange={(next) => set({ own: next === 'all' ? null : next })}
      placeholder={t('filters.all')}
      options={FILTERS.map((value) => ({ value, label: t(`filters.${value}`) }))}
    />
  );

  let body: ReactNode;
  if (read.status === 'loading') {
    body = (
      <BoardTableSkeleton
        columns={SKELETON_COLUMNS.map(([id, width]) => ({ id, width, header: t(`columns.${id}`) }))}
      />
    );
  } else if (read.status === 'error' || meta === null) {
    body = (
      <InlineError
        title={page('loadFailedTitle')}
        reason={page('loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={common('retry')}
      />
    );
  } else if (read.rows.length === 0) {
    const searching = state.search !== '';
    let title = t('noneTitle');
    let reason = t('noneReason', { answers: meta.answers, platform });
    let action: ReactElement | undefined;
    if (searching) {
      title = t('noMatchTitle');
      reason = t('noMatchReason', { query: state.search });
      action = (
        <Button variant="secondary" size="sm" onClick={() => set({ search: '' })}>
          {t('clearSearch')}
        </Button>
      );
    } else if (state.own !== null) {
      title = t('noFitTitle');
      reason = t('noFitReason');
      action = (
        <Button variant="secondary" size="sm" onClick={() => set({ own: null })}>
          {t('showAll')}
        </Button>
      );
    } else if (meta.answers === 0) {
      title = t('noAnswersTitle', { platform });
      reason = t('noAnswersReason');
    }
    body = <EmptyState variant="table" headingLevel={2} title={title} reason={reason} primaryAction={action} />;
  } else {
    const tipOf = (row: FanoutQueryRow): { content: string; detail?: string } => {
      const isNew = verdict.kind === 'known' && verdict.newKeys.has(rowKey(row));
      return isNew
        ? {
            content: row.query_text,
            detail: fanout('newTip', { date: formatTableDate(row.first_seen_at, timeZone), days: windowDays }),
          }
        : { content: row.query_text };
    };
    body = (
      <>
        <BoardTable
          caption={t('caption')}
          columns={columns}
          rows={read.rows}
          rowId={(row) => queryTargetId(engine, row.normalized_text)}
          rowLabel={(row) => t('open', { text: row.query_text })}
          identityTip={tipOf}
          onOpen={(row, opener) => drawer.open('fanout-query', queryTargetId(engine, row.normalized_text), opener)}
          activeId={drawer.activeId('fanout-query')}
          sort={sort}
          onSortChange={onSortChange}
          busy={read.refetching || read.loadingMore}
        />
        {read.hasMore ? (
          <div className="flex shrink-0 justify-center border-t border-border-subtle p-2">
            <Button variant="secondary" size="sm" onClick={read.showMore} disabled={read.loadingMore}>
              {t('showMore')}
            </Button>
          </div>
        ) : null}
      </>
    );
  }
  const footerText =
    read.total === null
      ? null
      : read.rows.length < read.total
        ? t('footerCut', { shown: read.rows.length, total: read.total })
        : t('footer', { total: read.total });
  return (
    <TablePanel
      search={state.search}
      onSearchChange={(search) => set({ search })}
      searchLabel={t('searchLabel')}
      controls={controls}
      refetching={read.refetching}
      footerText={footerText}
    >
      {body}
    </TablePanel>
  );
}
