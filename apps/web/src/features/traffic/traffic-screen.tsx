'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { LoadFailed, NoAccess, NotCollected, NotConnected } from './traffic-states';
import { periodRange, useTrafficState } from './traffic-period';
import { TrafficChart } from './traffic-chart';
import { TrafficNotes } from './traffic-notes';
import { TrafficTable } from './traffic-table';
import { TrafficTiles } from './traffic-tiles';
import { useTraffic } from './traffic-read';
import { PERIOD_DAYS, ROW_LIMIT, type TrafficProject } from './types';
import { PageToolbar } from '@/components/app/page-toolbar';
import { PAGE_CLASS } from '@/components/app/shell/page-header';
import { SyncStatus } from '@/components/app/status/sync-status';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { formatDateRange } from '@/lib/format';
import { integrationsQuery } from '@/lib/integrations/queries';
import { useProductSync } from '@/lib/integrations/use-product-sync';
import { useCan } from '@/lib/permissions';

export interface TrafficScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: TrafficProject;
}

/**
 * SEO > Traffic (GA4 all traffic, spec section 6.4): the visits to the project's site from every channel, from the
 * project's Google Analytics property. The page is the period and the sync control above the tiles of the period, the
 * daily chart by channel and the table of channels, sources or landing pages. Numbers that are summed or compared are
 * final days; the property's current day is only in the chart, marked.
 */
export function TrafficScreen(props: TrafficScreenProps): ReactElement {
  const t = useTranslations('traffic');
  if (!useCan('data:read')) {
    return (
      <div className={PAGE_CLASS}>
        <PageToolbar title={t('title')} />
        <NoAccess />
      </div>
    );
  }
  return <TrafficContent {...props} />;
}

function TrafficContent({ workspaceId, workspaceSlug, project }: TrafficScreenProps): ReactElement {
  const t = useTranslations('traffic');
  const scope = useMemo(() => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const state = useTrafficState();
  const integrations = useQuery(integrationsQuery(scope));
  // A switched off property is history, not state
  const linked = (integrations.data?.data ?? []).some(
    (integration) => integration.kind === 'ga4' && integration.status !== 'disabled',
  );
  const sync = useProductSync(scope, 'ga4', project.timeZone);
  const range = useMemo(() => periodRange(state.days, project.timeZone, new Date()), [state.days, project.timeZone]);
  const read = useTraffic({ ...scope, ...range, groupBy: state.group, limit: ROW_LIMIT }, linked);
  const answer = read.data;

  const periodLabel = t('period.label');
  const periods = PERIOD_DAYS.map((days) => ({
    value: String(days),
    label: t(`period.days${String(days)}` as 'period.days7'),
  }));

  const loading = (
    <>
      <TrafficTiles totals={null} status="loading" />
      <TrafficChart points={[]} from={range.from} to={range.to} partialDate={null} status="loading" />
      <TrafficTable
        group={state.group}
        onGroupChange={state.setGroup}
        rows={[]}
        groupsTotal={0}
        landingCollected
        status="loading"
      />
    </>
  );
  let body: ReactElement;
  if (integrations.isPending) {
    body = loading;
  } else if (integrations.isError) {
    body = <LoadFailed onRetry={() => void integrations.refetch()} retrying={integrations.isFetching} />;
  } else if (!linked) {
    body = <NotConnected workspaceSlug={workspaceSlug} projectSlug={project.slug} />;
  } else if (answer === undefined) {
    body = read.isError ? <LoadFailed onRetry={() => void read.refetch()} retrying={read.isFetching} /> : loading;
  } else if (!answer.meta.connected) {
    // The route knows better than the list of integrations, which may be a moment older
    body = <NotConnected workspaceSlug={workspaceSlug} projectSlug={project.slug} />;
  } else if (answer.meta.traffic_since === null) {
    body = <NotCollected />;
  } else {
    body = (
      <>
        <TrafficTiles totals={answer.data.totals} status={read.isFetching ? 'refetching' : 'ready'} />
        <TrafficNotes meta={answer.meta} />
        <TrafficChart
          points={answer.data.series}
          from={range.from}
          to={range.to}
          partialDate={answer.meta.partial_date}
          status={read.isFetching ? 'refetching' : 'ready'}
        />
        <TrafficTable
          group={state.group}
          onGroupChange={state.setGroup}
          rows={answer.data.rows}
          groupsTotal={answer.meta.groups_total}
          landingCollected={answer.meta.landing_pages_through !== null}
          status="ready"
        />
      </>
    );
  }

  return (
    <div className={PAGE_CLASS}>
      <PageToolbar
        title={t('title')}
        filters={
          linked ? (
            <SegmentedControl
              semantics="radio"
              label={periodLabel}
              size="sm"
              value={String(state.days)}
              onValueChange={(value) => state.setDays(PERIOD_DAYS.find((days) => String(days) === value) ?? state.days)}
              items={periods}
            />
          ) : undefined
        }
        status={
          answer?.meta.totals_window == null
            ? undefined
            : formatDateRange(answer.meta.totals_window.from, answer.meta.totals_window.to)
        }
        actions={sync === null ? undefined : <SyncStatus {...sync} />}
      />
      {body}
    </div>
  );
}
