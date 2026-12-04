'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { changeOf, decimalOf, engagementRate, pathOf } from './traffic-model';
import { GROUPS, type TrafficGroup, type TrafficGroupBy } from './types';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { EmptyState } from '@/components/app/status/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { formatDecimal, formatInteger, formatMetricDelta, formatPercent } from '@/lib/format';

export interface TrafficTableProps {
  group: TrafficGroupBy;
  onGroupChange: (group: TrafficGroupBy) => void;
  rows: readonly TrafficGroup[];
  /** The groups the period has, of which `rows` holds the largest. */
  groupsTotal: number;
  /** Landing page rows are stored; false says they are not, in place of a table with no row. */
  landingCollected: boolean;
  status: 'loading' | 'ready';
}

const number = (text: string): ReactElement => <span className="num">{text}</span>;

/** The change of the visits against the previous period; "Not known" when it cannot be told, never 0. */
function changeText(row: TrafficGroup): string {
  const input = changeOf(row.sessions, row.previous?.sessions ?? null);
  return input === null ? formatInteger(null) : formatMetricDelta(input).text;
}

function useColumns(group: TrafficGroupBy): PlainColumn<TrafficGroup>[] {
  const t = useTranslations('traffic.table');
  const first: PlainColumn<TrafficGroup>[] =
    group === 'channel'
      ? [{ id: 'channel', header: t('channel'), cell: (row) => row.channel_group ?? '' }]
      : group === 'source'
        ? [
            { id: 'source', header: t('source'), cell: (row) => row.source ?? '' },
            { id: 'medium', header: t('medium'), cell: (row) => row.medium ?? '' },
          ]
        : [
            {
              id: 'landingPage',
              header: t('landingPage'),
              wrap: true,
              cell: (row) =>
                row.url === null ? (
                  ''
                ) : (
                  <span title={row.url} className="break-all">
                    {pathOf(row.url)}
                  </span>
                ),
            },
          ];
  return [
    ...first,
    { id: 'visits', header: t('visits'), cell: (row) => number(formatInteger(row.sessions)) },
    { id: 'change', header: t('change'), cell: (row) => number(changeText(row)) },
    { id: 'engaged', header: t('engaged'), cell: (row) => number(formatInteger(row.engaged_sessions)) },
    { id: 'rate', header: t('rate'), cell: (row) => number(formatPercent(engagementRate(row))) },
    { id: 'keyEvents', header: t('keyEvents'), cell: (row) => number(formatDecimal(decimalOf(row.key_events), 2)) },
    { id: 'revenue', header: t('revenue'), cell: (row) => number(formatDecimal(decimalOf(row.revenue), 2)) },
  ];
}

/**
 * The table of the page: the largest channels, sources (with their medium) or landing pages of the period, by visits,
 * with the change against the previous period. The route sends at most the `limit` largest groups, and the table says
 * "Top n of N" when there are more. Landing pages exist only once the run stored them: until then the page says so,
 * instead of drawing a table that looks empty.
 */
export function TrafficTable({
  group,
  onGroupChange,
  rows,
  groupsTotal,
  landingCollected,
  status,
}: TrafficTableProps): ReactElement {
  const t = useTranslations('traffic.table');
  const columns = useColumns(group);
  const title = group === 'channel' ? t('titleChannel') : group === 'source' ? t('titleSource') : t('titleLandingPage');
  const items = GROUPS.map((value) => ({
    value,
    label: value === 'channel' ? t('channels') : value === 'source' ? t('sources') : t('landingPages'),
  }));
  const notCollected = group === 'landing_page' && !landingCollected && status === 'ready';
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-section-title text-foreground">{title}</h2>
        <SegmentedControl
          semantics="radio"
          label={t('showBy')}
          size="sm"
          value={group}
          onValueChange={(value) => onGroupChange(GROUPS.find((candidate) => candidate === value) ?? group)}
          items={items}
        />
      </div>
      {notCollected ? (
        <EmptyState
          variant="table"
          title={t('landingNotCollectedTitle')}
          reason={t('landingNotCollectedReason')}
          headingLevel={3}
        />
      ) : (
        <PlainTable<TrafficGroup>
          caption={t('caption', { title })}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.key}
          status={status}
          errorState={null}
          emptyText={t('empty')}
        />
      )}
      {!notCollected && status === 'ready' && groupsTotal > rows.length ? (
        <p className="type-meta text-foreground-secondary">{t('top', { shown: rows.length, total: groupsTotal })}</p>
      ) : null}
    </section>
  );
}
