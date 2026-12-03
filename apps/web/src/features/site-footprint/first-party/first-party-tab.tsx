'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import { useFootprintRead } from '../reads';
import type { TabContext } from '../tab-context';
import { BarList, type ComparisonRow } from '@/components/app/chart/bar-list';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Badge } from '@/components/ui/badge';
import { TextLink } from '@/components/ui/text-link';
import { displayUrl, formatBusinessDate, formatInteger, formatPercent, formatRelativeChange } from '@/lib/format';
import { integrationsPath } from '@/lib/routes/paths';
import { firstPartyQuery } from '@/lib/site-footprint/queries';
import type { BingReport, FirstPartyConnection, SearchConsoleReport, ShareRow } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

type Report = 'searchConsole' | 'bing';
const REPORT_IDS: readonly Report[] = ['searchConsole', 'bing'];

/** A fact of a report: a small label over a metric figure, with an optional change beside it. */
function Fact({ label, value, extra }: { label: string; value: string; extra?: ReactNode }): ReactElement {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="type-label text-foreground-tertiary">{label}</dt>
      <dd className="flex items-baseline gap-1.5 num type-metric-sm text-foreground">
        {value}
        {extra}
      </dd>
    </div>
  );
}

/** Shares of a whole as flat bars, each with its exact figure as text. */
function Shares({
  title,
  rows,
  caption,
}: {
  title: string;
  rows: readonly ShareRow[];
  caption: (row: ShareRow) => string;
}): ReactElement {
  const list: ComparisonRow[] = rows.map((row) => ({
    id: row.label,
    label: row.label,
    own: true,
    value: { kind: 'value', value: row.share, valueText: formatPercent(row.share, { decimals: 0 }), contextText: null },
    accessibleText: caption(row),
  }));
  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-subsection-title">{title}</h3>
      <BarList
        mode="comparison"
        caption={title}
        labelHeader={title}
        valueHeader={title}
        contextHeader={title}
        max={1}
        rows={list}
      />
    </div>
  );
}

function SearchConsoleBody({ report }: { report: SearchConsoleReport }): ReactElement {
  const t = useTranslations('siteFootprint.firstParty');
  const change = report.previous === 0 ? null : (report.impressions - report.previous) / report.previous;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3">
        <Fact
          label={t('gsc.impressions')}
          value={formatInteger(report.impressions)}
          extra={
            change === null ? null : (
              <span className="type-meta">{t('gsc.change', { change: formatRelativeChange(change) })}</span>
            )
          }
        />
        <Fact label={t('gsc.previous')} value={formatInteger(report.previous)} />
      </dl>
      <Shares
        title={t('gsc.countries')}
        rows={report.countries}
        caption={(row) => t('gsc.share', { label: row.label, share: formatPercent(row.share, { decimals: 0 }) })}
      />
      <Shares
        title={t('gsc.devices')}
        rows={report.devices}
        caption={(row) => t('gsc.share', { label: row.label, share: formatPercent(row.share, { decimals: 0 }) })}
      />
      <p className="type-meta">{t('gsc.note', { since: formatBusinessDate(report.since) })}</p>
    </div>
  );
}

function BingBody({ report }: { report: BingReport }): ReactElement {
  const t = useTranslations('siteFootprint.firstParty');
  const change = report.previous === 0 ? null : (report.citations - report.previous) / report.previous;
  const queryColumns: readonly PlainColumn<BingReport['queries'][number]>[] = [
    { id: 'query', header: t('bingReport.query'), wrap: true, cell: (row) => row.query },
    {
      id: 'citations',
      header: t('bingReport.citedIn'),
      cell: (row) => <span className="num">{formatInteger(row.citations)}</span>,
    },
  ];
  const pageColumns: readonly PlainColumn<BingReport['pages'][number]>[] = [
    { id: 'page', header: t('bingReport.page'), wrap: true, cell: (row) => displayUrl(row.url).display },
    {
      id: 'citations',
      header: t('bingReport.citedIn'),
      cell: (row) => <span className="num">{formatInteger(row.citations)}</span>,
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3">
        <Fact
          label={t('bingReport.citations')}
          value={formatInteger(report.citations)}
          extra={
            change === null ? null : (
              <span className="type-meta">{t('gsc.change', { change: formatRelativeChange(change) })}</span>
            )
          }
        />
        <Fact label={t('bingReport.previous')} value={formatInteger(report.previous)} />
      </dl>
      <PlainTable
        caption={t('bingReport.queriesCaption')}
        columns={queryColumns}
        rows={report.queries}
        rowKey={(row) => row.query}
        status="ready"
        errorState={null}
        emptyText={t('noFigures')}
      />
      <PlainTable
        caption={t('bingReport.pagesCaption')}
        columns={pageColumns}
        rows={report.pages}
        rowKey={(row) => row.url}
        status="ready"
        errorState={null}
        emptyText={t('noFigures')}
      />
      <p className="type-meta">{t('bingReport.note')}</p>
    </div>
  );
}

/**
 * The First-party tab (WP-79 D-6, owner answer of 2026-12-03): Search Console impressions with countries and devices, and
 * Bing citations with sample queries and pages, in the layout of the preview. Figures draw only when the API returns a
 * report for a connected source; until WP-81 the MSW fixture returns Search Console figures marked `sample`, which the card
 * labels as sample data. Any other state is a composed one with its reason and the date it was checked. A brand other than the
 * own site shows that the reports cover the own site only.
 */
export function FirstPartyTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('siteFootprint');
  const read = useFootprintRead(useQuery(firstPartyQuery(context.project, context.state.brand ?? undefined)));
  if (read.status === 'error') {
    return (
      <InlineError
        title={t('firstParty.loadFailedTitle')}
        reason={t('firstParty.loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={t('retry')}
      />
    );
  }
  const data = read.data;
  if (data?.state === 'own_site_only') {
    return (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={t('firstParty.ownSiteOnlyTitle')}
        reason={t('firstParty.ownSiteOnlyReason', { domain: context.brand })}
      />
    );
  }
  const connection = (id: Report): FirstPartyConnection<SearchConsoleReport | BingReport> | null =>
    data === undefined ? null : id === 'searchConsole' ? data.search_console : data.bing;

  const bodyOf = (id: Report, source: FirstPartyConnection<SearchConsoleReport | BingReport>): ReactNode => {
    const report = source.state === 'connected' ? source.report : null;
    if (report !== null && id === 'searchConsole' && 'impressions' in report)
      return <SearchConsoleBody report={report} />;
    if (report !== null && id === 'bing' && 'citations' in report) return <BingBody report={report} />;
    return (
      <div className="flex flex-col gap-2">
        <p className="type-body text-foreground">
          {source.reason ??
            (id === 'bing' && source.state === 'not_connected'
              ? t('firstParty.bingNotConnected')
              : t('firstParty.noFigures'))}
        </p>
        {source.state === 'not_connected' && id === 'searchConsole' ? (
          <TextLink href={integrationsPath(context.workspaceSlug, context.projectSlug)}>
            {t('firstParty.connect')}
          </TextLink>
        ) : null}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <h2 className="sr-only">{t('tabs.firstParty')}</h2>
      <p className="type-body text-foreground-secondary">{t('firstParty.intro')}</p>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {REPORT_IDS.map((id) => {
          const source = connection(id);
          if (source === null)
            return <InspectorSection key={id} title={t(`firstParty.${id}`)} titleSize="section" status="loading" />;
          const sample = source.report?.sample === true && source.state === 'connected';
          return (
            <InspectorSection
              key={id}
              title={t(`firstParty.${id}`)}
              titleSize="section"
              meta={`${t(id === 'searchConsole' ? 'firstParty.gsc.meta' : 'firstParty.bingReport.meta')}, ${t('firstParty.checked', { date: formatBusinessDate(source.checked_at.slice(0, 10)) })}`}
              action={
                sample ? (
                  <Badge tone="warning">{t('firstParty.sample')}</Badge>
                ) : (
                  <Badge tone={source.state === 'connected' ? 'positive' : 'neutral'}>
                    {t(`firstParty.states.${messageKey(source.state)}`)}
                  </Badge>
                )
              }
              status="ready"
            >
              {sample ? <p className="pb-2 type-meta">{t('firstParty.sampleNote')}</p> : null}
              {bodyOf(id, source)}
            </InspectorSection>
          );
        })}
      </div>
    </div>
  );
}
