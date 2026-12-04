'use client';

import type { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { OwnCell } from './own-cell';
import { SparklineCell } from '@/components/app/sparkline/sparkline-cell';
import type { BoardColumn } from '@/components/app/table/board-table';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import { rowKey, type FanoutMeta, type FanoutQueryRow, type NewVerdict } from '@/lib/fanout';
import { formatInteger, formatPercent, formatTableDate } from '@/lib/format';

type Translate = ReturnType<typeof useTranslations<'fanout.page.queries'>>;

export interface QueryColumnsContext {
  t: Translate;
  meta: FanoutMeta;
  verdict: NewVerdict;
  timeZone: string;
  platform: string;
}

/** Answers that issued the query as a bar of the answers read, the AI visibility bar style (`chart-1`), with its count. */
function AnswersCell({ row, context }: { row: FanoutQueryRow; context: QueryColumnsContext }): ReactElement {
  const { t, meta, platform } = context;
  const share = meta.answers === 0 ? 0 : row.observations / meta.answers;
  return (
    <Tooltip
      content={t('answersTip', {
        count: row.observations,
        total: meta.answers,
        platform,
        share: formatPercent(share, { decimals: 0 }),
      })}
      purpose="label"
    >
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="h-1.5 w-20 shrink-0 rounded-xs bg-surface-subtle">
          <span
            className="block h-full rounded-xs bg-chart-1"
            style={{ width: `${String(Math.round(share * 100))}%` }}
          />
        </span>
        <span className="num text-foreground">{formatInteger(row.observations)}</span>
      </span>
    </Tooltip>
  );
}

function TrendCell({ row, t }: { row: FanoutQueryRow; t: Translate }): ReactElement {
  const weeks = row.weeks ?? [];
  return (
    <SparklineCell
      values={weeks}
      width={80}
      tone="own"
      label={weeks.length === 0 ? t('trendNone') : t('trendLabel', { values: weeks.join(', ') })}
    />
  );
}

/**
 * The columns of the Fan-out queries table. The first is the fan-out query (provider text, shown as text) and sits
 * inside the row's button, so the New badge is a plain badge there: its tip (first seen) is the row's tooltip.
 */
export function queryColumns(context: QueryColumnsContext): BoardColumn<FanoutQueryRow>[] {
  const { t, meta, verdict, timeZone, platform } = context;
  return [
    {
      id: 'query',
      header: t('columns.query'),
      width: null,
      sortKey: 'query_text',
      cell: (row) => (
        <span className="flex min-w-0 items-center gap-2">
          <span dir="auto" className="min-w-0 truncate text-foreground">
            {row.query_text}
          </span>
          {verdict.kind === 'known' && verdict.newKeys.has(rowKey(row)) ? (
            <Badge variant="outline">{t('new')}</Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'answers',
      header: t('columns.answers'),
      tip: t('tips.answers', { total: meta.answers, platform }),
      width: 152,
      sortKey: 'observations',
      cell: (row) => <AnswersCell row={row} context={context} />,
    },
    {
      id: 'trend',
      header: t('columns.trend'),
      tip: t('tips.trend'),
      width: 112,
      cell: (row) => <TrendCell row={row} t={t} />,
    },
    {
      id: 'prompts',
      header: t('columns.prompts'),
      tip: t('tips.prompts'),
      width: 112,
      sortKey: 'prompts',
      cell: (row) => formatInteger(row.prompts),
      cellClassName: 'num text-foreground',
    },
    {
      id: 'own',
      header: t('columns.own'),
      tip: t('tips.own'),
      width: 184,
      cell: (row) => <OwnCell row={row} meta={meta} />,
    },
    {
      id: 'pages',
      header: t('columns.pages'),
      tip: t('tips.pages'),
      width: 176,
      cell: (row) =>
        row.pages_retrieved === null || row.pages_retrieved === undefined || meta.answers_with_retrieval === 0
          ? t('own.notKnown')
          : formatInteger(row.pages_retrieved),
      cellClassName: 'num text-foreground-secondary',
    },
    {
      id: 'lastSeen',
      header: t('columns.lastSeen'),
      width: 128,
      sortKey: 'last_seen_at',
      cell: (row) => formatTableDate(row.last_seen_at, timeZone),
      cellClassName: 'num text-foreground-secondary',
    },
  ];
}
