'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import { frameStatus } from './card-kit';
import type { TabContext } from '../tab-context';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import type { CoverageRow } from '@/lib/site-footprint/types';

/**
 * Which data set covers which platform (the coverage matrix, a full-width card). A cell that no data set covers says so
 * in words, never as a blank: "Not covered" is an answer.
 */
export function CoverageCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview.coverage');
  const rows = context.overview.coverage;
  const cell = (value: string | null): ReactNode =>
    value === null ? <span className="text-foreground-tertiary">{t('notCovered')}</span> : value;
  const columns: readonly PlainColumn<CoverageRow>[] = [
    { id: 'platform', header: t('platform'), cell: (row) => <span className="type-body-strong">{row.engine}</span> },
    { id: 'sample', header: t('sample'), cell: (row) => cell(row.sample) },
    { id: 'searchConsole', header: t('searchConsole'), cell: (row) => cell(row.search_console) },
    { id: 'bing', header: t('bing'), cell: (row) => cell(row.bing) },
    { id: 'tracked', header: t('tracked'), cell: (row) => cell(row.tracked) },
  ];
  const table = (
    <PlainTable
      caption={t('caption')}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.engine}
      status="ready"
      errorState={null}
      emptyText={t('notCovered')}
    />
  );
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={t('title')}
      height={180}
      fitContent
      info={{ what: t('what'), how: t('how') }}
      summary={t('caption')}
      body={table}
      table={table}
      {...frameStatus(refetching)}
    />
  );
}
