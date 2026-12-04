'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { CSSProperties, ReactElement } from 'react';

import { useFootprintRead } from '../reads';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import { formatInteger, formatPercent } from '@/lib/format';
import { competitionQuery } from '@/lib/site-footprint/queries';
import type { CoDomainRow, CompetitorRow } from '@/lib/site-footprint/types';

/** The most cited sites listed on the tab: the full list is the CSV of Export. */
const CO_DOMAIN_ROWS = 25;

/** A bar in the column look, scaled to the row with the most answers; the colour is a chart token. */
function AnswerBar({
  answers,
  top,
  color,
}: {
  answers: number;
  top: number;
  color: 'chart-1' | 'chart-2';
}): ReactElement {
  const pct = top === 0 ? 0 : Math.round((answers / top) * 100);
  return (
    <div aria-hidden="true" className="w-40">
      <div
        className="bar-column"
        style={
          {
            '--bar-color': `var(--${color})`,
            width: `${String(pct)}%`,
            minWidth: pct > 0 ? '0.875rem' : undefined,
          } as CSSProperties
        }
      />
    </div>
  );
}

/**
 * The Competition tab (WP-79 task 9): the competitors the project tracks, with the answers that cite each next to the
 * brand's own count, and the sites cited in the same answers. Rows come from the API; none is invented here.
 */
export function CompetitionTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('siteFootprint');
  const read = useFootprintRead(useQuery(competitionQuery(context.project, context.scope)));
  const data = read.data;
  const site = siteOf(context.brand, context.ownSite, t);

  const topCompetitor = Math.max(0, ...(data?.competitors ?? []).map((row) => row.answers));
  const topCoDomain = Math.max(0, ...(data?.co_domains ?? []).map((row) => row.answers));
  const volume = (value: number | null): ReactElement =>
    value === null ? (
      <Tooltip content={t('prompts.tips.volumeNone')} purpose="description">
        <button type="button" className="rounded-sm text-foreground-tertiary outline-none focus-visible:focus-ring">
          {t('competition.volumeNone')}
        </button>
      </Tooltip>
    ) : (
      <span className="num">{formatInteger(value)}</span>
    );
  const competitorColumns: readonly PlainColumn<CompetitorRow>[] = [
    {
      id: 'site',
      header: t('competition.competitorColumns.site'),
      cell: (row) => (
        <span className={row.owner === 'own' ? 'type-body-strong text-foreground' : 'text-foreground'}>
          {row.domain}
        </span>
      ),
    },
    {
      id: 'type',
      header: t('competition.competitorColumns.type'),
      cell: (row) =>
        row.owner === 'own' ? (
          <Badge tone="positive">{t('competition.you', { own: String(context.own), domain: context.brand })}</Badge>
        ) : (
          t('competition.competitor')
        ),
    },
    {
      id: 'answers',
      header: t('competition.competitorColumns.answers'),
      cell: (row) => <span className="num">{formatInteger(row.answers)}</span>,
    },
    {
      id: 'bar',
      header: t('competition.competitorColumns.bar'),
      hideHeader: true,
      cell: (row) => (
        <AnswerBar answers={row.answers} top={topCompetitor} color={row.owner === 'own' ? 'chart-1' : 'chart-2'} />
      ),
    },
    { id: 'volume', header: t('competition.competitorColumns.volume'), cell: (row) => volume(row.volume) },
  ];
  const total = context.overview.strip?.answers ?? 0;
  const coColumns: readonly PlainColumn<CoDomainRow>[] = [
    { id: 'site', header: t('competition.coDomainColumns.site'), cell: (row) => row.domain },
    {
      id: 'type',
      header: t('competition.coDomainColumns.type'),
      cell: (row) => (row.owner === 'competitor' ? t('competition.competitor') : t('competition.other')),
    },
    {
      id: 'answers',
      header: t('competition.coDomainColumns.answers'),
      cell: (row) => <span className="num">{formatInteger(row.answers)}</span>,
    },
    {
      id: 'share',
      header: t('competition.coDomainColumns.share'),
      cell: (row) => (
        <span className="flex items-center gap-2">
          <AnswerBar answers={row.answers} top={topCoDomain} color="chart-2" />
          <span className="num text-foreground-secondary">
            {formatPercent(total === 0 ? 0 : row.answers / total, { decimals: 0 })}
          </span>
        </span>
      ),
    },
    { id: 'volume', header: t('competition.coDomainColumns.volume'), cell: (row) => volume(row.volume) },
  ];

  if (read.status === 'error') {
    return (
      <InlineError
        title={t('competition.loadFailedTitle')}
        reason={t('competition.loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={t('retry')}
      />
    );
  }
  const competitors = data?.competitors ?? [];
  const coDomains = data?.co_domains.filter((row) => row.owner !== 'own') ?? [];
  const status = data === undefined ? 'loading' : 'ready';
  const competitorsEmpty = (
    <EmptyState
      variant="inline"
      headingLevel={3}
      title={t('competition.competitorsEmptyTitle')}
      reason={t(!context.own ? 'competition.competitorsEmptyBrand' : 'competition.competitorsEmptyChatGpt')}
    />
  );
  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t('tabs.competition')}</h2>
      <InspectorSection
        title={t('competition.competitorsTitle')}
        titleSize="section"
        flush
        meta={t('competition.competitorsMeta', { location: context.overview.market.location })}
        status={status === 'ready' && competitors.length === 0 ? 'empty' : status}
        empty={competitorsEmpty}
      >
        <PlainTable
          caption={t('competition.competitorsCaption')}
          columns={competitorColumns}
          rows={competitors}
          rowKey={(row) => row.domain}
          status="ready"
          errorState={null}
          emptyText={t('competition.competitorsEmptyTitle')}
          bare
        />
      </InspectorSection>
      <InspectorSection
        title={t('competition.coDomainsTitle')}
        titleSize="section"
        flush
        meta={t('competition.coDomainsMeta', {
          shown: Math.min(coDomains.length, CO_DOMAIN_ROWS),
          total: coDomains.length,
        })}
        status={status === 'ready' && coDomains.length === 0 ? 'empty' : status}
        empty={
          <EmptyState
            variant="inline"
            headingLevel={3}
            title={t('competition.coDomainsTitle')}
            reason={t('competition.coDomainsEmpty', { site })}
          />
        }
      >
        <PlainTable
          caption={t('competition.coDomainsCaption', { site })}
          columns={coColumns}
          rows={coDomains.slice(0, CO_DOMAIN_ROWS)}
          rowKey={(row) => row.domain}
          status="ready"
          errorState={null}
          emptyText={t('competition.coDomainsEmpty', { site })}
          bare
        />
      </InspectorSection>
    </div>
  );
}
