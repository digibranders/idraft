'use client';

import type { ReactElement } from 'react';

import { PlatformMarks } from '../platform-marks';
import type { FootprintTranslate } from '../text';
import type { BoardColumn } from '@/components/app/table/board-table';
import { Tooltip } from '@/components/ui/tooltip';
import { formatInteger } from '@/lib/format';
import type { PromptRow } from '@/lib/site-footprint/types';

export interface PromptColumnsContext {
  t: FootprintTranslate;
  /** The Platform column is for All platforms only. */
  allPlatforms: boolean;
  /** The fan-out column is for ChatGPT only: Google AI Overview data has no fan-out queries. */
  chatGpt: boolean;
}

function VolumeCell({ row, t }: { row: PromptRow; t: FootprintTranslate }): ReactElement {
  if (row.volume !== null) return <span className="num text-foreground">{formatInteger(row.volume)}</span>;
  return (
    <Tooltip content={t('prompts.tips.volumeNone')} purpose="description">
      <button type="button" className="rounded-sm text-foreground-tertiary outline-none focus-visible:focus-ring">
        {t('measures.na')}
      </button>
    </Tooltip>
  );
}

/** The columns of the Prompts table; the first is the prompt, pinned. */
export function promptColumns({ t, allPlatforms, chatGpt }: PromptColumnsContext): BoardColumn<PromptRow>[] {
  const columns: BoardColumn<PromptRow>[] = [
    {
      id: 'prompt',
      header: t('prompts.columns.prompt'),
      width: null,
      sortKey: 'query',
      cell: (row) => <span className="min-w-0 truncate text-foreground">{row.query}</span>,
    },
  ];
  if (allPlatforms) {
    columns.push({
      id: 'platform',
      header: t('prompts.columns.platform'),
      width: 96,
      cell: (row) => <PlatformMarks platforms={[row.platform]} />,
    });
  }
  columns.push(
    {
      id: 'volume',
      header: t('prompts.columns.volume'),
      tip: t('prompts.tips.volume'),
      width: 136,
      sortKey: 'volume',
      cell: (row) => <VolumeCell row={row} t={t} />,
    },
    {
      id: 'pagesCited',
      header: t('prompts.columns.pagesCited'),
      tip: t('prompts.tips.pagesCited'),
      width: 120,
      sortKey: 'pages_cited',
      cell: (row) => formatInteger(row.pages_cited),
      cellClassName: 'num text-foreground',
    },
    {
      id: 'sources',
      header: t('prompts.columns.sources'),
      tip: t('prompts.tips.sources'),
      width: 120,
      sortKey: 'sources',
      cell: (row) => formatInteger(row.sources),
      cellClassName: 'num text-foreground-secondary',
    },
  );
  if (chatGpt) {
    columns.push({
      id: 'fanout',
      header: t('prompts.columns.fanout'),
      tip: t('prompts.tips.fanout'),
      width: 136,
      sortKey: 'fanout',
      cell: (row) =>
        row.fanout === null || row.fanout.length === 0 ? (
          <span className="text-foreground-tertiary">{t('prompts.none')}</span>
        ) : (
          formatInteger(row.fanout.length)
        ),
      cellClassName: 'num text-foreground-secondary',
    });
  }
  return columns;
}
