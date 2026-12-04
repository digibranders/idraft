'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TabContext } from '../tab-context';
import { EngineBadge } from '@/components/app/engine/engine-badge';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { EMPTY_VALUE, formatDecimal, formatInteger } from '@/lib/format';
import { projectEnginesQuery, type FanoutOverview } from '@/lib/fanout';
import { countAndShare } from './share';

type EngineRow = FanoutOverview['engines'][number];

/** Every platform the project asks with answers in the window. A platform that does not show its searches says so, never 0. */
export function PlatformsCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.platforms');
  const engines = useQuery(projectEnginesQuery(context.source));
  const rows = context.overview.engines.filter((engine) => engine.answers > 0);
  const labelOf = (code: string): string =>
    engines.data?.data.find((entry) => entry.engine.engine_code === code)?.engine.label ?? code;
  const notShown = (row: EngineRow): boolean => !row.exposes_fanout;
  const columns: readonly PlainColumn<EngineRow>[] = [
    {
      id: 'platform',
      header: t('platform'),
      cell: (row) => <EngineBadge engine={row.engine_code} name={labelOf(row.engine_code)} logo />,
    },
    { id: 'answers', header: t('answers'), cell: (row) => <span className="num">{formatInteger(row.answers)}</span> },
    {
      id: 'searched',
      header: t('searched'),
      cell: (row) =>
        notShown(row) ? (
          t('notShown')
        ) : row.answers_with_fanout === null ? (
          EMPTY_VALUE
        ) : (
          <span className="num">{countAndShare(row.answers_with_fanout, row.answers)}</span>
        ),
    },
    {
      id: 'perAnswer',
      header: t('perAnswer'),
      cell: (row) =>
        notShown(row) ? (
          t('notShown')
        ) : (
          <span className="num">{row.fanout_mean === null ? EMPTY_VALUE : formatDecimal(row.fanout_mean, 1)}</span>
        ),
    },
  ];
  const table = (
    <PlainTable
      caption={t('title')}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.engine_code}
      status="ready"
      errorState={null}
      emptyText={t('emptyTitle')}
    />
  );
  const frame = {
    kind: 'html' as const,
    variant: 'panel' as const,
    title: t('title'),
    meta: t('meta'),
    height: 180 as const,
    fitContent: true,
    keepHeaderWhenEmpty: true,
    info: { what: t('what'), how: t('how') },
    summary: t('title'),
    body: table,
    table,
  };
  return rows.length === 0 ? (
    <ChartFrame {...frame} status="empty" empty={{ title: t('emptyTitle'), reason: t('emptyReason') }} />
  ) : (
    <ChartFrame {...frame} status="ready" />
  );
}
