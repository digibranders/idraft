import type { useTranslations } from 'next-intl';
import type { CSSProperties, ReactElement } from 'react';

import { DomainChip } from '@/components/app/cells/domain-chip';
import { Favicon } from '@/components/app/cells/domain-cell';
import { URLCell } from '@/components/app/cells/url-cell';
import type { BoardColumn } from '@/components/app/table/board-table';
import { EMPTY_VALUE, formatInteger, formatPercent } from '@/lib/format';
import type { DomainRole, RetrievalRow } from '@/lib/fanout';

/** What the columns need from the tab: its words and the answers a share is of. */
export interface PageColumnsContext {
  level: 'domain' | 'page';
  /** `t` of `fanout.page.pages`. */
  t: ReturnType<typeof useTranslations<'fanout.page.pages'>>;
  /** `meta.answers_with_retrieval`: what a share of answers is of. */
  total: number;
  platform: string;
}

/** Your site is `chart-1`, a competitor `chart-2`, every other domain the neutral token. */
const BAR_TOKEN: Readonly<Record<DomainRole, string>> = {
  own: 'chart-1',
  competitor: 'chart-2',
  third_party: 'chart-other',
};

/** The key a row has in the list: a page by its address, a domain by its registrable name. */
export const rowKey = (row: RetrievalRow): string =>
  row.url_id === null || row.url_id === undefined ? (row.url ?? row.registrable_domain) : String(row.url_id);

function RetrievedCell({ row, total, text }: { row: RetrievalRow; total: number; text: string }): ReactElement {
  const share = total > 0 ? Math.min(1, row.retrieved / total) : null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="w-10 shrink-0 num text-foreground">{formatInteger(row.retrieved)}</span>
      {share === null ? null : (
        <span aria-hidden="true" className="w-20 shrink-0">
          <span
            className="block bar-column"
            style={
              {
                '--bar-color': `var(--${BAR_TOKEN[row.domain_role]})`,
                width: `${String(Math.round(share * 100))}%`,
                minWidth: share > 0 ? '0.875rem' : undefined,
              } as CSSProperties
            }
          />
        </span>
      )}
      <span className="num text-foreground-secondary">
        {share === null ? EMPTY_VALUE : formatPercent(share, { decimals: 0 })}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

export function pageColumns({ level, t, total, platform }: PageColumnsContext): readonly BoardColumn<RetrievalRow>[] {
  const identity: BoardColumn<RetrievalRow> =
    level === 'domain'
      ? {
          id: 'name',
          header: t('columns.domain'),
          width: null,
          sortKey: 'name',
          cell: (row) => (
            <span className="flex min-w-0 items-center gap-1.5">
              <Favicon host={row.registrable_domain} mode="show" />
              <DomainChip domain={row.registrable_domain} />
            </span>
          ),
        }
      : {
          id: 'name',
          header: t('columns.page'),
          width: null,
          sortKey: 'name',
          cell: (row) => (
            <URLCell
              url={row.url ?? null}
              title={row.title}
              hostDisplay="show"
              label={t('pageLabel')}
              favicon="show"
              context="list"
            />
          ),
        };
  return [
    identity,
    {
      id: 'type',
      header: t('columns.type'),
      width: 130,
      cell: (row) => <span className="text-foreground">{t(`types.${row.domain_role}`)}</span>,
    },
    {
      id: 'retrieved',
      header: t('columns.retrieved'),
      tip: t('tips.retrieved', { total }),
      width: 200,
      sortKey: 'retrieved',
      cell: (row) => (
        <RetrievedCell row={row} total={total} text={t('retrievedOf', { retrieved: row.retrieved, total })} />
      ),
    },
    {
      id: 'cited',
      header: t('columns.cited'),
      tip: t('tips.cited'),
      width: 96,
      sortKey: 'cited',
      cell: (row) => <span className="num text-foreground">{formatInteger(row.cited)}</span>,
    },
    {
      id: 'thenCited',
      header: t('columns.thenCited'),
      tip: t('tips.thenCited'),
      width: 150,
      cell: (row) =>
        row.retrieved === 0 ? (
          <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>
        ) : (
          <span className="flex items-baseline gap-1.5 num">
            <span className={row.cited === 0 ? 'text-foreground-tertiary' : 'text-foreground-secondary'}>
              {formatPercent(row.cited / row.retrieved, { decimals: 0 })}
            </span>
            <span className="type-meta">{t('thenCitedOf', { cited: row.cited, retrieved: row.retrieved })}</span>
          </span>
        ),
    },
    ...(level === 'domain'
      ? [
          {
            id: 'pages',
            header: t('columns.pages'),
            tip: t('tips.pages'),
            width: 96,
            cell: (row: RetrievalRow) =>
              row.pages === null || row.pages === undefined ? (
                <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>
              ) : (
                <span className="num text-foreground-secondary">{formatInteger(row.pages)}</span>
              ),
          } satisfies BoardColumn<RetrievalRow>,
        ]
      : []),
    {
      id: 'queries',
      header: t('columns.queries'),
      tip: t('tips.queries', { platform }),
      width: 140,
      sortKey: 'fanout_queries',
      cell: (row) => <span className="num text-foreground-secondary">{formatInteger(row.fanout_queries)}</span>,
    },
  ];
}
