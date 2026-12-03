'use client';

import type { ReactElement } from 'react';

import { PlatformMarks } from '../platform-marks';
import type { FootprintTranslate } from '../text';
import type { BoardColumn } from '@/components/app/table/board-table';
import { Tooltip } from '@/components/ui/tooltip';
import { formatBusinessDate, formatInteger, formatPercent } from '@/lib/format';
import type { PageRow, PagesScope } from '@/lib/site-footprint/types';

export interface PageColumnsContext {
  t: FootprintTranslate;
  scope: PagesScope;
  /** The Platform column is for All platforms only: one platform needs no column to say which. */
  allPlatforms: boolean;
  /** The most answers one page has in the list, the full width of a share bar. */
  top: number;
  /** The answers that cite the brand: the whole a share is a part of. */
  total: number;
}

/** What a page is called in the table: its path, with the domain before it for another site's page. */
export function PageIdentity({ row }: { row: PageRow }): ReactElement {
  return (
    <span className="min-w-0 truncate text-foreground">
      {row.owner === 'own' ? null : <span className="text-foreground-tertiary">{row.domain}</span>}
      {row.path}
    </span>
  );
}

/** The share of the answers that cite the brand which cite this page, with a bar scaled to the page cited most. */
function ShareCell({ row, context }: { row: PageRow; context: PageColumnsContext }): ReactElement {
  const bar = context.top === 0 ? 0 : row.answers / context.top;
  const share = context.total === 0 ? 0 : row.answers / context.total;
  return (
    <Tooltip
      content={context.t('pages.barLabel', {
        answers: row.answers,
        share: formatPercent(bar, { decimals: 0 }),
      })}
      purpose="label"
    >
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="h-1.5 w-24 shrink-0 rounded-xs bg-surface-subtle">
          <span className="block h-full rounded-xs bg-chart-1" style={{ width: `${String(Math.round(bar * 100))}%` }} />
        </span>
        <span className="num text-foreground-secondary">{formatPercent(share, { decimals: 0 })}</span>
      </span>
    </Tooltip>
  );
}

function VolumeCell({ row, context }: { row: PageRow; context: PageColumnsContext }): ReactElement {
  if (row.volume !== null) return <span className="num text-foreground">{formatInteger(row.volume)}</span>;
  return (
    <Tooltip content={context.t('pages.tips.volumeNone')} purpose="description">
      <button type="button" className="rounded-sm text-foreground-tertiary outline-none focus-visible:focus-ring">
        {context.t('measures.na')}
      </button>
    </Tooltip>
  );
}

const ownerLabel = (row: PageRow, t: FootprintTranslate): string =>
  row.owner === 'competitor' ? t('pages.competitor') : t('pages.other');

/** The columns of the Pages table. The first is the page, pinned; the rest follow the scope and the platform choice. */
export function pageColumns(context: PageColumnsContext): BoardColumn<PageRow>[] {
  const { t, scope, allPlatforms } = context;
  const columns: BoardColumn<PageRow>[] = [
    {
      id: 'page',
      header: t('pages.columns.page'),
      width: null,
      sortKey: 'path',
      cell: (row) => <PageIdentity row={row} />,
    },
  ];
  if (scope === 'cited-with') {
    columns.push({
      id: 'owner',
      header: t('pages.columns.owner'),
      width: 120,
      sortKey: 'domain',
      cell: (row) => ownerLabel(row, t),
      cellClassName: 'truncate text-foreground-secondary',
    });
  }
  if (allPlatforms) {
    columns.push({
      id: 'platform',
      header: t('pages.columns.platform'),
      tip: t('pages.tips.platform'),
      width: 96,
      cell: (row) => <PlatformMarks platforms={row.platforms} />,
    });
  }
  columns.push(
    {
      id: 'answers',
      header: t('pages.columns.answers'),
      tip: t('pages.tips.answers'),
      width: 104,
      sortKey: 'answers',
      cell: (row) => formatInteger(row.answers),
      cellClassName: 'num text-foreground',
    },
    {
      id: 'share',
      header: t('pages.columns.share'),
      tip: t(scope === 'cited-with' ? 'pages.tips.shareCitedWith' : 'pages.tips.shareOwn'),
      width: 168,
      cell: (row) => <ShareCell row={row} context={context} />,
    },
    {
      id: 'volume',
      header: t('pages.columns.volume'),
      tip: t('pages.tips.volume'),
      width: 136,
      sortKey: 'volume',
      cell: (row) => <VolumeCell row={row} context={context} />,
    },
    {
      id: 'firstSeen',
      header: t('pages.columns.firstSeen'),
      width: 120,
      sortKey: 'first_seen',
      cell: (row) => formatBusinessDate(row.first_seen),
      cellClassName: 'num text-foreground-secondary',
    },
    {
      id: 'lastSeen',
      header: t('pages.columns.lastSeen'),
      width: 120,
      sortKey: 'last_seen',
      cell: (row) => formatBusinessDate(row.last_seen),
      cellClassName: 'num text-foreground-secondary',
    },
  );
  return columns;
}
