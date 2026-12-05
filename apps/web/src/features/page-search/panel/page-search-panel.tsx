'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { BreakdownTabs } from './breakdown-tabs';
import { MetricCharts } from './metric-charts';
import { MetricTiles } from './metric-tiles';
import { Busy, LoadError, NotConnected, NotLive, Pending, StaleBanner } from './panel-states';
import { PeriodControls } from './period-controls';
import { usePanelState } from './use-panel-state';
import { Verdict } from './verdict';
import { monthDataStarts, periodParams, periodRange, periodValue } from '../period';
import { pageSearchQuery } from '../queries';
import type { PeriodParams } from '../types';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { CEILING_RANGE_DAYS, readRangeParams, type DateRangeValue } from '@/components/app/date-range/range-model';
import { EmptyState } from '@/components/app/status/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useZoneDay } from '@/lib/dom/use-zone-day';
import { formatBusinessDate } from '@/lib/format';

export interface PageSearchPanelProps {
  workspaceId: string;
  projectId: string;
  workspaceSlug: string;
  projectSlug: string;
  /** The page, as every url id of the API. */
  urlId: string;
  /** The page's status in the crawl; anything but 200 shows one sentence and reads nothing. `null`: unknown, read. */
  statusCode: number | null;
  /** The project's time zone: This month and Last month follow its calendar. Search Console's days are Pacific Time. */
  timeZone: string;
}

/**
 * The Search tab of a page (spec 10.3): the period, the verdict, the four numbers and their charts. It is content for
 * the shared inspector, so it sets no width. The first read sends no dates and learns the last final day from the
 * answer; the picker is drawn once it is known.
 */
export function PageSearchPanel(props: PageSearchPanelProps): ReactElement {
  if (props.statusCode !== null && props.statusCode !== 200) return <NotLive />;
  return <LivePanel {...props} />;
}

function PanelSkeleton(): ReactElement {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <Skeleton shape="block" height="row" />
      <Skeleton shape="block" height="chart-140" />
      <Skeleton shape="block" height="chart-140" />
    </div>
  );
}

/** The period of the address, or `null` for the default (Last 30 days): a range the app refuses is the default too. */
function addressPeriod(
  address: { win: string | null; from: string | null; to: string | null },
  finalThrough: string,
  calendarDay: string,
): DateRangeValue | null {
  const { value, dropped } = readRangeParams(address, {
    today: finalThrough,
    calendarDay,
    maxDays: CEILING_RANGE_DAYS,
  });
  return dropped === null ? value : null;
}

function LivePanel({
  workspaceId,
  projectId,
  workspaceSlug,
  projectSlug,
  urlId,
  timeZone,
}: PageSearchPanelProps): ReactElement {
  const t = useTranslations('pageSearch');
  const scope = useMemo(() => ({ workspaceId, projectId }), [workspaceId, projectId]);
  const state = usePanelState();
  // This month and Last month follow the project's calendar; the days of the data are Search Console's
  const calendarDay = useZoneDay(timeZone);

  // The read with no dates only tells the last final day, which every period ends on, so the comparison does not matter
  const defaults: PeriodParams = { compare: 'none' };
  const probe = useQuery(pageSearchQuery(scope, urlId, defaults));
  const finalThrough = probe.data?.meta.final_through ?? null;
  const range = finalThrough === null ? null : addressPeriod(state.address, finalThrough, calendarDay);
  // Until the last final day is known the read is switched off; its key differs from the probe's, which it must not share
  const params =
    finalThrough === null ? { compare: state.compare } : periodParams(range, state.compare, finalThrough, calendarDay);
  // This month on the first days has no final day yet: nothing is read and the page says when data starts
  const monthNotStarted = finalThrough !== null && periodRange(range, finalThrough, calendarDay).days === 0;
  // A period cannot be sent before the last final day is known
  const waiting = probe.data === undefined;
  const read = useQuery({
    ...pageSearchQuery(scope, urlId, params),
    enabled: !waiting && !monthNotStarted,
    placeholderData: keepPreviousData,
  });

  const failed = waiting ? probe : read;
  const answer = waiting ? undefined : read.data;
  const controls =
    finalThrough === null ? null : (
      <PeriodControls
        value={periodValue(range)}
        onValueChange={state.setPeriod}
        compare={state.compare}
        onCompareChange={state.setCompare}
        finalThrough={finalThrough}
        calendarDay={calendarDay}
      />
    );
  if (monthNotStarted && finalThrough !== null) {
    return (
      <div className="flex flex-col gap-4">
        {controls}
        <EmptyState
          variant="inline"
          title={t('monthStarts', { date: formatBusinessDate(monthDataStarts(finalThrough, calendarDay)) })}
          reason={t('monthStartsReason')}
          headingLevel={3}
        />
      </div>
    );
  }
  if (answer === undefined) {
    return failed.isError ? (
      <div className="flex flex-col gap-4">
        {controls}
        <LoadError
          error={failed.error}
          retrying={failed.isFetching}
          onRetry={() => {
            void failed.refetch();
          }}
        />
      </div>
    ) : (
      <PanelSkeleton />
    );
  }

  const { data: detail, meta } = answer;
  if (meta.state === 'not_connected') return <NotConnected workspaceSlug={workspaceSlug} projectSlug={projectSlug} />;
  if (meta.state === 'pending') return <Pending />;

  const banner =
    meta.state === 'reauth_required' || meta.state === 'no_access' ? (
      <StaleBanner
        state={meta.state}
        finalThrough={meta.final_through}
        workspaceSlug={workspaceSlug}
        projectSlug={projectSlug}
      />
    ) : null;

  const current = detail.current;
  const window = meta.window;
  if (current === null || window === null) {
    return (
      <div className="flex flex-col gap-4">
        {banner}
        {controls}
        {meta.retry_after === null ? (
          <Pending />
        ) : (
          <Busy
            seconds={meta.retry_after}
            onRetry={() => {
              void read.refetch();
            }}
          />
        )}
      </div>
    );
  }

  const status = read.isFetching ? 'refetching' : 'ready';
  const noImpressions = current.impressions === 0;
  return (
    <div className="flex flex-col gap-4">
      {banner}
      {controls}
      {detail.health === null ? null : (
        <Verdict
          health={detail.health}
          current={current}
          previous={detail.previous}
          window={window}
          compareWindow={meta.compare_window}
        />
      )}
      <MetricTiles
        current={current}
        previous={detail.previous}
        window={window}
        compareWindow={meta.compare_window}
        status={status}
      />
      <InspectorSection
        title={t('overTime')}
        status={noImpressions ? 'empty' : 'ready'}
        empty={
          <EmptyState variant="inline" title={t('states.notCollected')} reason={t('overTimeEmpty')} headingLevel={3} />
        }
      >
        <MetricCharts
          current={current}
          series={detail.series}
          previousSeries={detail.previous_series}
          window={window}
          compareWindow={meta.compare_window}
          metrics={state.metrics}
          onToggle={state.toggleMetric}
          status={status}
        />
      </InspectorSection>
      <BreakdownTabs
        scope={scope}
        urlId={urlId}
        period={params}
        metric={state.metrics[0] ?? 'clicks'}
        tab={state.tab}
        onTabChange={state.setTab}
      />
      {meta.final_through === null ? null : (
        <p className="type-meta text-foreground-tertiary">
          {meta.first_provisional_date === null
            ? t('note', { date: formatBusinessDate(meta.final_through) })
            : t('noteFresh', {
                date: formatBusinessDate(meta.final_through),
                fresh: formatBusinessDate(detail.series.at(-1)?.date ?? meta.first_provisional_date),
              })}
        </p>
      )}
    </div>
  );
}
