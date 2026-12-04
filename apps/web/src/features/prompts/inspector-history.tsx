'use client';

import {
  Check,
  CircleSlash,
  History,
  LineChart,
  ListChecks,
  Minus,
  Plus,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useMemo, type ReactElement } from 'react';

import {
  engineRole,
  historyEvents,
  modelBoundaries,
  pooledWeeks,
  rateCeiling,
  staleEvents,
  staleWindow,
  weeklyHistory,
  type HistoryEvent,
  type WeekPoint,
} from './history-model';
import type { PromptAnswers, PromptCounts } from './inspector-reads';
import { isValidAnswer } from './latest-model';
import { outcomeKey, type DateRange } from './prompt-model';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TextLink } from '@/components/ui/text-link';
import type { ObservationFactsWithExtra } from '@/lib/api/prompt-facts';
import type { ObservationSummary, ProjectEngine } from '@/lib/api/types';
import type { ChartBoundary } from '@/lib/charts/boundaries';
import { rateBandOption, type RateBandPoint } from '@/lib/charts/rate-band-chart';
import type { ChartTokens } from '@/lib/design/read-tokens';
import {
  EMPTY_VALUE,
  formatChartDate,
  formatDateRange,
  formatInterval,
  formatPercent,
  formatTableDate,
  formatTableDateTime,
} from '@/lib/format';
import { MIN_OBSERVATIONS } from '@/lib/stats';

/** The answers the table lists. */
const LAST_ANSWERS = 10;
/** Room above the plot for a model change label, in px (as `small-multiples.tsx` gives its panels). */
const BOUNDARY_ROOM = 24;
/** An event is no detectable change of the brand's rate, so no icon carries a colour. */
const EVENT_ICON = { added: Plus, model: Sparkles, stale: CircleSlash } as const satisfies Record<
  HistoryEvent['kind'],
  LucideIcon
>;

const formatRate = (value: number): string => formatPercent(value, { decimals: 0 });

export interface InspectorHistoryProps {
  counts: PromptCounts;
  /** The enabled engines, in order: one line each. */
  engines: readonly ProjectEngine[];
  range: DateRange;
  timeZone: string;
  /** When the prompt was added; `null` until it is read. */
  createdAt: string | null;
  answers: PromptAnswers;
  /** The name of an engine by its code, for engines that are off too. */
  labelOf: (code: string) => string;
  noCountsReason: string;
  onOpenAnswer: ((observationId: string, observedAt: string) => void) | undefined;
  /** The page of the prompt, which opens on Compare days; none where the address cannot name it. */
  compareHref?: Route | undefined;
}

/**
 * The History tab of the prompt inspector (parity spec G94 to G96): the weekly mention rate of each engine over the
 * window with its 95 percent Wilson band (computed in the browser from each week's counts, from the summary's
 * series: no read of its own), the latest 10 answers, and the events the page can tell (the prompt was added, an
 * engine reports another model, an engine has had no valid answer for 7 days), with a mark on the chart for each
 * change of model. The chart's numbers are also a table that is read to assistive technology.
 */
export function InspectorHistory({
  counts,
  engines,
  range,
  timeZone,
  createdAt,
  answers,
  labelOf,
  noCountsReason,
  onOpenAnswer,
  compareHref,
}: InspectorHistoryProps): ReactElement {
  const t = useTranslations('prompts.inspector');
  const history = useTranslations('prompts.inspector.history');
  const drawer = useTranslations('prompts.drawer.history');
  const compare = useTranslations('prompts.dayCompare');
  const rate = useTranslations('prompts.rate');
  const common = useTranslations('common');
  const model = useMemo(
    () =>
      weeklyHistory(
        engines.map((engine) => engine.engine.engine_code),
        counts.row?.engines,
      ),
    [engines, counts.row],
  );

  /** The words of one week of one engine: the same in the tooltip and in the table. */
  const weekText = useCallback(
    (point: WeekPoint | null): string => {
      if (point === null || point.value === null) return history('cellNone');
      const values = {
        value: formatRate(point.value),
        basis: rate('basis', { successes: point.k, answers: point.n }),
      };
      if (point.thin) return history('cellThin', values);
      return point.band === null
        ? history('cellPlain', values)
        : history('cell', { ...values, interval: formatInterval(point.band.low, point.band.high) });
    },
    [history, rate],
  );
  /** What each point pools, in words: "4 weeks to Oct 26" (fewer where the window opens; the most the engines pool). */
  const titles = useMemo(
    () =>
      (model?.weeks ?? []).map((week, at) =>
        history('pointTitle', {
          weeks: Math.max(1, ...(model?.engines ?? []).map((engine) => engine.points[at]?.span ?? 1)),
          date: formatChartDate(week),
        }),
      ),
    [model, history],
  );
  const cellText = useCallback(
    (seriesId: string, index: number): string | null => {
      const point = model?.engines.find((engine) => engine.engineCode === seriesId)?.points[index] ?? null;
      return point === null ? null : weekText(point);
    },
    [model, weekText],
  );
  const bands = useMemo((): Record<string, (RateBandPoint | null)[]> => {
    const bySeries: Record<string, (RateBandPoint | null)[]> = {};
    for (const engine of model?.engines ?? []) {
      bySeries[engine.engineCode] = engine.points.map((point) =>
        point === null ? null : { value: point.value, band: point.band, thin: point.thin, tip: weekText(point) },
      );
    }
    return bySeries;
  }, [model, weekText]);
  const weeks = pooledWeeks(model);
  const ceiling = rateCeiling(model);
  // A list that is not read (loading, failed) says nothing of silence: no answers there would read as all engines stale
  const events = useMemo(
    (): HistoryEvent[] =>
      createdAt === null
        ? []
        : [
            ...historyEvents(createdAt, answers.rows),
            ...(answers.status === 'ready'
              ? staleEvents(
                  engines.map((engine) => engine.engine.engine_code),
                  answers.rows,
                  staleWindow(range, createdAt, timeZone, new Date()),
                  !answers.hasMore,
                )
              : []),
          ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    [createdAt, answers.rows, answers.status, answers.hasMore, engines, range, timeZone],
  );
  /** One mark for each model change, on the week it happened in; the words are also under the chart. */
  const changes = useMemo(() => modelBoundaries(events, model?.weeks ?? [], timeZone), [events, model, timeZone]);
  const boundaries = useMemo(
    (): ChartBoundary[] =>
      changes.map((change) => ({
        at: formatChartDate(change.week),
        label: history('markerModel', { engine: labelOf(change.engineCode), model: change.to }),
      })),
    [changes, history, labelOf],
  );
  const extendOption = useCallback(
    (option: Record<string, unknown>, tokens: ChartTokens): Record<string, unknown> => {
      const banded = rateBandOption(option, tokens, {
        points: bands,
        titles,
        ceiling,
        boundaries,
        // The band is a little stronger on the dark ground (15 section 4); the theme is a class of the page
        dark: document.documentElement.classList.contains('dark'),
      });
      // The label of a mark sits above the plot, outside the grid: room for it only when one is drawn
      return boundaries.length === 0
        ? banded
        : { ...banded, grid: { ...(banded.grid as Record<string, unknown> | undefined), top: BOUNDARY_ROOM } };
    },
    [bands, titles, ceiling, boundaries],
  );

  const chartTitle = history('chartTitle');
  const chartLoading =
    counts.status === 'loading' ? (
      <InspectorSection title={chartTitle} icon={LineChart} status="loading" />
    ) : counts.status === 'failed' ? (
      <InspectorSection
        title={chartTitle}
        icon={LineChart}
        status="error"
        error={
          <InlineError
            title={t('countsFailed')}
            reason={t('loadFailedReason')}
            errorId={counts.errorId}
            onRetry={counts.retry}
            retrying={counts.retrying}
            retryLabel={common('retry')}
          />
        }
      />
    ) : null;
  const chart =
    chartLoading ??
    (model === null || counts.row === undefined ? (
      <InspectorSection
        title={chartTitle}
        icon={LineChart}
        status="empty"
        empty={
          <EmptyState
            variant="inline"
            title={counts.row === undefined ? t('noCounts') : history('noSeriesTitle')}
            reason={noCountsReason}
            headingLevel={3}
          />
        }
      />
    ) : (
      <div className="rounded-lg border border-border bg-surface px-4 pt-3 pb-4">
        <ChartFrame
          title={chartTitle}
          variant="inspector"
          meta={formatDateRange(range.from, range.to)}
          footnote={
            <>
              <p>{history('chartFootnote', { min: MIN_OBSERVATIONS, weeks, days: weeks * 7 })}</p>
              {changes.length === 0 ? null : (
                <ul className="mt-1">
                  {changes.map((change) => (
                    <li key={`${change.engineCode}:${change.week}:${change.to}`}>
                      {history('markerNote', {
                        engine: labelOf(change.engineCode),
                        date: formatChartDate(change.week),
                        from: change.from,
                        to: change.to,
                      })}
                    </li>
                  ))}
                </ul>
              )}
            </>
          }
          kind="line"
          categories={model.weeks.map((week) => formatChartDate(week))}
          categoryHeader={history('weekColumn')}
          cellText={cellText}
          series={model.engines.map((engine) => ({
            id: engine.engineCode,
            name: labelOf(engine.engineCode),
            role: engineRole(engine.engineCode),
            values: engine.points.map((point) => point?.value ?? null),
          }))}
          formatValue={formatRate}
          height={180}
          summary={history('chartSummary', {
            weeks,
            engines: model.engines.map((engine) => labelOf(engine.engineCode)).join(', '),
            from: formatChartDate(model.weeks[0] ?? range.from),
            to: formatChartDate(model.weeks.at(-1) ?? range.to),
          })}
          status="ready"
          extendOption={extendOption}
        />
      </div>
    ));

  const lastRows = answers.rows.slice(0, LAST_ANSWERS);
  /** Yes or no as an icon with its words for assistive technology; Not known for an answer that is not counted. */
  const yesNo = (row: ObservationSummary, value: boolean, noun: string): ReactElement =>
    isValidAnswer(row) ? (
      <>
        <Icon icon={value ? Check : Minus} size="sm" className={value ? 'text-foreground' : 'text-foreground-muted'} />
        <span className="sr-only">{drawer(value ? 'answerYes' : 'answerNo', { fact: noun })}</span>
      </>
    ) : (
      <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>
    );
  /** The facts the backend has not built yet are absent, not false: the cell says Not known and the note under the table says why. */
  const extraOf = (row: ObservationSummary): ObservationFactsWithExtra | null => row.facts;
  const recommendedCell = (row: ObservationSummary): ReactElement => {
    const recommended = extraOf(row)?.recommended;
    if (recommended === undefined) {
      return (
        <>
          <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>
          <span className="sr-only">{drawer('recommendedNotCollected')}</span>
        </>
      );
    }
    if (recommended === null || !isValidAnswer(row))
      return <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>;
    return yesNo(row, recommended, drawer('recommendedLabel'));
  };
  const recommendedKnown = lastRows.some((row) => extraOf(row)?.recommended !== undefined);
  const answerColumns: PlainColumn<ObservationSummary>[] = [
    {
      id: 'answer',
      header: drawer('answerColumn'),
      wrap: true,
      cell: (row) => {
        const date = formatTableDateTime(row.observed_at, timeZone);
        const dateText = <span className="num">{date}</span>;
        return (
          <span className="flex min-w-0 flex-col">
            <span className="flex flex-wrap items-baseline gap-x-2">
              {onOpenAnswer === undefined ? (
                dateText
              ) : (
                <Button
                  variant="link"
                  aria-label={t('openAnswer', { engine: labelOf(row.engine_code), date })}
                  onClick={() => onOpenAnswer(row.observation_id, row.observed_at)}
                >
                  {dateText}
                </Button>
              )}
              <span>{labelOf(row.engine_code)}</span>
            </span>
            {/* An answer that does not count says why in words, never as a miss */}
            {isValidAnswer(row) ? null : (
              <span className="type-meta">{t(`outcomes.${outcomeKey(row.status, row.facts)}`)}</span>
            )}
          </span>
        );
      },
    },
    {
      id: 'mentioned',
      header: drawer('mentionedColumn'),
      cell: (row) => yesNo(row, row.facts?.own_mentioned === true, drawer('mentionedLabel')),
    },
    {
      id: 'cited',
      header: drawer('citedColumn'),
      cell: (row) => yesNo(row, row.facts?.own_domain_cited === true, drawer('citedLabel')),
    },
    { id: 'recommended', header: drawer('recommendedColumn'), cell: recommendedCell },
  ];
  return (
    <>
      {compareHref === undefined ? null : (
        <TextLink render={<Link href={compareHref} />} className="self-start type-body-strong">
          {compare('open')}
        </TextLink>
      )}
      {chart}
      <InspectorSection
        title={drawer('answersTitle')}
        icon={ListChecks}
        action={<span className="type-meta">{drawer('answersScope', { count: LAST_ANSWERS })}</span>}
        status={answers.status === 'ready' && lastRows.length === 0 ? 'empty' : answers.status}
        error={
          <InlineError
            title={t('answersFailed')}
            reason={t('loadFailedReason')}
            errorId={answers.errorId}
            onRetry={answers.retry}
            retrying={answers.retrying}
            retryLabel={common('retry')}
          />
        }
        empty={
          <EmptyState variant="inline" title={t('answersEmpty')} reason={t('answersEmptyReason')} headingLevel={3} />
        }
      >
        <div className="-mx-4 -mb-4 [&>div]:rounded-none [&>div]:border-x-0 [&>div]:border-b-0">
          <PlainTable<ObservationSummary>
            caption={t('answersCaption')}
            columns={answerColumns}
            rows={lastRows}
            rowKey={(row) => row.observation_id}
            status="ready"
            errorState={null}
            emptyText={t('answersEmpty')}
          />
        </div>
        {lastRows.length > 0 && !recommendedKnown ? (
          <p className="mt-6 type-meta">{drawer('recommendedNote')}</p>
        ) : null}
      </InspectorSection>
      <InspectorSection
        title={history('events')}
        icon={History}
        // The events are read over the window of the page, so the card says that window, not a fixed number of days
        action={<span className="num type-meta">{formatDateRange(range.from, range.to)}</span>}
        status={createdAt === null ? 'loading' : answers.status === 'loading' ? 'loading' : 'ready'}
      >
        <ul aria-label={history('eventsLabel')} className="flex flex-col gap-2">
          {events.map((event) => (
            <li key={event.id} className="flex items-start gap-3">
              <span className="w-16 shrink-0 num type-meta">{formatTableDate(event.at, timeZone)}</span>
              <Icon icon={EVENT_ICON[event.kind]} size="default" className="mt-0.5 shrink-0 text-foreground-tertiary" />
              <span className="min-w-0 type-body wrap-anywhere">
                {event.kind === 'added'
                  ? history('eventAdded')
                  : event.kind === 'stale'
                    ? history('eventStale', { engine: labelOf(event.engineCode ?? ''), days: event.days ?? 0 })
                    : history('eventModel', {
                        engine: labelOf(event.engineCode ?? ''),
                        from: event.from ?? '',
                        to: event.to ?? '',
                      })}
              </span>
            </li>
          ))}
        </ul>
      </InspectorSection>
    </>
  );
}
