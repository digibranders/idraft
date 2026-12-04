'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { frameStatus } from './card-kit';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Tooltip } from '@/components/ui/tooltip';
import { formatInteger } from '@/lib/format';
import type { PromptRow } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/**
 * The prompts with the most modeled volume that cite the brand. Under All platforms a prompt has no volume (two
 * algorithms), so its cell says "Not known" with the reason in a tooltip.
 */
export function TopPromptsCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview.topPrompts');
  const root = useTranslations('siteFootprint');
  const site = siteOf(context.brand, context.ownSite, root);
  const title = t('title', { site });
  const columns: readonly PlainColumn<PromptRow>[] = [
    { id: 'prompt', header: t('prompt'), wrap: true, cell: (row) => row.query },
    { id: 'platform', header: t('platform'), cell: (row) => root(`platforms.${messageKey(row.platform)}`) },
    {
      id: 'volume',
      header: t('volume'),
      cell: (row) =>
        row.volume === null ? (
          <Tooltip content={t('volumeNoneReason')} purpose="description">
            <button type="button" className="rounded-sm text-foreground-tertiary outline-none focus-visible:focus-ring">
              {t('volumeNone')}
            </button>
          </Tooltip>
        ) : (
          <span className="num">{formatInteger(row.volume)}</span>
        ),
    },
    {
      id: 'pages',
      header: t('pagesCited'),
      cell: (row) => <span className="num">{formatInteger(row.pages_cited)}</span>,
    },
  ];
  const table = (
    <PlainTable
      caption={t('caption', { site })}
      columns={columns}
      rows={context.overview.top_prompts}
      rowKey={(row) => row.id}
      status="ready"
      errorState={null}
      emptyText={root('overview.noRowsReason', { site })}
    />
  );
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={title}
      height={180}
      fitContent
      info={{ what: t('what', { site }), how: t('how') }}
      summary={t('caption', { site })}
      body={table}
      table={table}
      {...frameStatus(refetching)}
    />
  );
}
