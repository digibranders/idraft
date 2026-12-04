'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { ROLE_KEYS } from '../state';
import type { TabContext } from '../tab-context';
import { tabHref } from '../tab-href';
import { DomainChip } from '@/components/app/cells/domain-chip';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { TextLink } from '@/components/ui/text-link';
import { useRead } from '../reads';
import { formatInteger } from '@/lib/format';
import { retrievalQuery, type RetrievalRow } from '@/lib/fanout';

const LIMIT = 8;

/** The domains the searches land on, the most retrieved first: what a domain is to the project, and how often it was cited. */
export function DomainsCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.domains');
  const common = useTranslations('common');
  const address = useSearchParams().toString();
  const read = useRead(
    useQuery({
      ...retrievalQuery(context.source, context.filters, { level: 'domain', sort: '-retrieved', limit: LIMIT }),
      placeholderData: keepPreviousData,
    }),
  );
  const rows = useMemo(() => read.data?.data ?? [], [read.data]);
  const columns: readonly PlainColumn<RetrievalRow>[] = [
    { id: 'domain', header: t('domain'), cell: (row) => <DomainChip domain={row.registrable_domain} /> },
    { id: 'type', header: t('type'), cell: (row) => t(`types.${ROLE_KEYS[row.domain_role]}`) },
    {
      id: 'retrieved',
      header: t('retrieved'),
      cell: (row) => <span className="num">{formatInteger(row.retrieved)}</span>,
    },
    { id: 'cited', header: t('cited'), cell: (row) => <span className="num">{formatInteger(row.cited)}</span> },
  ];
  const table = (
    <div className="flex flex-col gap-2">
      <PlainTable
        caption={t('title')}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.registrable_domain}
        status="ready"
        errorState={null}
        emptyText={t('emptyTitle')}
      />
      <TextLink render={<Link href={tabHref(context.workspaceSlug, context.projectSlug, 'pages', address)} />}>
        {t('all')}
      </TextLink>
    </div>
  );
  const frame = {
    kind: 'html' as const,
    variant: 'panel' as const,
    title: t('title'),
    meta: t('meta', { count: context.overview.totals.answers_with_fanout }),
    height: 180 as const,
    loadingHeight: 280,
    fitContent: true,
    keepHeaderWhenEmpty: true,
    info: { what: t('what'), how: t('how') },
    summary: t('title'),
    body: table,
    table,
  };
  if (read.status === 'error') {
    return (
      <ChartFrame
        {...frame}
        status="error"
        error={{
          title: t('failedTitle'),
          reason: t('failedReason'),
          errorId: read.errorId,
          onRetry: read.retry,
          retrying: read.retrying,
          retryLabel: common('retry'),
        }}
      />
    );
  }
  if (read.status === 'loading') return <ChartFrame {...frame} status="loading" />;
  if (rows.length === 0) {
    return <ChartFrame {...frame} status="empty" empty={{ title: t('emptyTitle'), reason: t('emptyReason') }} />;
  }
  return <ChartFrame {...frame} status={read.refetching ? 'refetching' : 'ready'} />;
}
