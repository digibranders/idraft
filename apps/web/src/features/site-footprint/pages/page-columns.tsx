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

/** The answers of a page with a bar scaled to the page cited most: the figure is the value, the bar a comparison. */
function AnswersCell({ row, context }: { row: PageRow; context: PageColumnsContext }): ReactElement {
  const share = context.top === 0 ? 0 : row.answers / context.top;
  return (
    <Tooltip
      content={context.t('pages.barLabel', { answers: row.answers, share: formatPercent(share, { decimals: 0 }) })}
      purpose="label"
    >
      <span className="flex items-center gap-2">
        <span className="w-8 shrink-0 num text-foreground">{formatInteger(row.answers)}</span>
        <span aria-hidden="true" className="h-1.5 min-w-0 flex-1 rounded-xs bg-surface-subtle">
          <span
            className="block h-full rounded-xs bg-chart-1"
            style={{ width: `${String(Math.round(share * 100))}%` }}
          />
        </span>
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
      width: 168,
      sortKey: 'answers',
      cell: (row) => <AnswersCell row={row} context={context} />,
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
