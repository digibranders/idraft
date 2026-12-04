import type { useTranslations } from 'next-intl';

import type { BoardColumn } from '@/components/app/table/board-table';
import type { FanoutPromptRow } from '@/lib/fanout';
import { EMPTY_VALUE, formatDecimal, formatInteger, formatPercent } from '@/lib/format';

type Words = ReturnType<typeof useTranslations<'fanout.page.prompts'>>;

const NUM = 'num text-foreground';

/** The seven columns of the Prompts table; the prompt is the pinned first one. Null numbers read "Not known", never 0. */
export function promptColumns(t: Words): BoardColumn<FanoutPromptRow>[] {
  return [
    {
      id: 'prompt',
      header: t('columns.prompt'),
      width: null,
      sortKey: 'text',
      cell: (row) => <span className="min-w-0 truncate text-foreground">{row.text}</span>,
    },
    {
      id: 'ran',
      header: t('columns.ran'),
      tip: t('tips.ran'),
      width: 168,
      sortKey: 'answers_with_fanout',
      cell: (row) =>
        t('cells.ran', {
          k: row.answers_with_fanout,
          n: row.answers,
          share: formatPercent(row.answers === 0 ? null : row.answers_with_fanout / row.answers, { decimals: 0 }),
        }),
      cellClassName: NUM,
    },
    {
      id: 'perAnswer',
      header: t('columns.perAnswer'),
      tip: t('tips.perAnswer'),
      width: 112,
      sortKey: 'fanout_mean',
      cell: (row) => formatDecimal(row.fanout_mean, 1),
      cellClassName: NUM,
      cellTip: (row) => (row.fanout_mean === null ? t('tips.perAnswerNone') : undefined),
    },
    {
      id: 'distinct',
      header: t('columns.distinct'),
      tip: t('tips.distinct'),
      width: 128,
      sortKey: 'distinct_queries',
      cell: (row) => formatInteger(row.distinct_queries),
      cellClassName: NUM,
    },
    {
      id: 'stable',
      header: t('columns.stable'),
      tip: t('tips.stable'),
      width: 136,
      cell: (row) =>
        row.stable_queries === null
          ? EMPTY_VALUE
          : t('cells.stable', { k: row.stable_queries, n: row.distinct_queries }),
      cellClassName: 'num text-foreground-secondary',
      cellTip: (row) => (row.stable_queries === null ? t('tips.stableNone') : undefined),
    },
    {
      id: 'top',
      header: t('columns.top'),
      tip: t('tips.top'),
      width: 248,
      cell: (row) =>
        row.top_query === null ? (
          <span className="text-foreground-tertiary">{t('cells.noSearch')}</span>
        ) : (
          <span className="block truncate text-foreground-secondary">{row.top_query}</span>
        ),
      cellTip: (row) => (row.top_query === null ? t('tips.topNone') : row.top_query),
    },
    {
      id: 'yourSite',
      header: t('columns.yourSite'),
      tip: t('tips.yourSite'),
      width: 200,
      cell: (row) => t('cells.yourSite', { retrieved: row.own_retrieved, cited: row.own_cited }),
      cellClassName: 'num text-foreground-secondary',
    },
  ];
}
