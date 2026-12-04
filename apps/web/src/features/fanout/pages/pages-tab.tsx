'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { boardSortOf, sortString } from '../list-sort';
import { ROLE_FILTERS, ROLE_KEYS, type Level, type RoleFilter } from '../state';
import type { TabContext } from '../tab-context';
import { TablePanel } from '../toolbar';
import { pageColumns, rowKey } from './page-columns';
import { RetrievalTable } from './retrieval-table';
import { useRetrieval } from './use-retrieval';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { BoardTableSkeleton } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { LEVELS } from '../state';

const DEFAULT_SORT = '-retrieved';
const ALL = 'all';
type RoleChoice = RoleFilter | typeof ALL;
const ROLE_CHOICES: readonly RoleChoice[] = [ALL, ...ROLE_FILTERS];

/** The Pages tab: the domains or the pages the answers retrieved, how often they were cited, and by how many fan-out queries. */
export function PagesTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.pages');
  const common = useTranslations('common');
  const { state, set } = context;
  const { level, role, search } = state;
  const read = useRetrieval(context);
  const page = read.data;
  const total = page?.meta.answers_with_retrieval ?? 0;

  const columns = useMemo(
    () => pageColumns({ level, t, total, platform: context.platform }),
    [level, t, total, context.platform],
  );

  const levelControl = (
    <SegmentedControl<Level>
      semantics="view"
      size="sm"
      label={t('level.label')}
      value={level}
      onValueChange={(next) => set({ level: next })}
      items={LEVELS.map((value) => ({ value, label: t(`level.${value}`) }))}
    />
  );
  const roleControl = (
    <Select<RoleChoice>
      size="sm"
      className="w-56"
      aria-label={t('role.label')}
      placeholder={t('role.all')}
      value={role ?? ALL}
      onValueChange={(next) => set({ role: next === ALL ? null : next })}
      options={ROLE_CHOICES.map((value) => ({ value, label: t(`role.${value === ALL ? ALL : ROLE_KEYS[value]}`) }))}
    />
  );

  let body: ReactElement;
  if (read.status === 'loading') {
    body = <BoardTableSkeleton columns={columns} />;
  } else if (read.status === 'error' || page === undefined) {
    body = (
      <InlineError
        title={t('failed.title')}
        reason={t('failed.reason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={common('retry')}
      />
    );
  } else if (page.page.total === 0) {
    const filtered = search !== '' || role !== null;
    body = filtered ? (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={t(`empty.noMatchTitle.${level}`)}
        reason={search !== '' ? t('empty.noMatchSearch', { query: search }) : t('empty.noMatchRole')}
        primaryAction={
          <Button variant="secondary" size="sm" onClick={() => set(search !== '' ? { search: '' } : { role: null })}>
            {search !== '' ? t('empty.clearSearch') : t('empty.showAll')}
          </Button>
        }
      />
    ) : (
      <EmptyState variant="table" headingLevel={2} title={t('empty.title')} reason={t('empty.reason')} />
    );
  } else {
    body = (
      <RetrievalTable
        caption={t(`caption.${level}`)}
        columns={columns}
        rows={page.data}
        rowId={rowKey}
        sort={boardSortOf(state.sort, DEFAULT_SORT)}
        onSortChange={(next) => set({ sort: sortString(next) })}
        busy={read.refetching}
      />
    );
  }

  const count = page?.page.total;
  const shown = page?.data.length ?? 0;
  let footerText: string | null = null;
  if (count !== undefined) {
    footerText = shown < count ? t(`footer.capped.${level}`, { shown, total: count }) : t(`footer.${level}`, { count });
  }
  return (
    <TablePanel
      search={search}
      onSearchChange={(next) => set({ search: next })}
      searchLabel={t(`searchLabel.${level}`)}
      controls={
        <>
          {levelControl}
          {roleControl}
        </>
      }
      refetching={read.refetching}
      footerText={footerText}
    >
      {body}
    </TablePanel>
  );
}
