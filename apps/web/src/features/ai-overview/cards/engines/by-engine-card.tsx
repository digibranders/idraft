'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement, type ReactNode } from 'react';

import {
  aiOverviewLongRow,
  aiOverviewRow,
  buildByEngine,
  longRows,
  type EngineRow,
  type LongRow,
  type OwnCitation,
  type RateCell,
  type RateKind,
  type SourcesState,
} from './by-engine-model';
import { useCardMeta } from './card-meta';
import { percentNumber } from './percent';
import { useCardData } from './use-card-data';
import { useCardDrill, useCardExport } from './use-card-seams';
import { useFrameState } from './use-frame-state';
import { useOverviewSummary as useOverviewSummaryOf } from '../../data/use-overview-reads';
import { useOverview } from '../../overview-context';
import { compareWord, singlePlatform, type CompareWord } from '../../scope/scope-model';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { SmallSampleMarker } from '@/components/app/chart/small-sample-marker';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import { DeltaCell } from '@/components/app/metric/delta-cell';
import { SampleCount } from '@/components/app/metric/sample-count';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { LinkButton } from '@/components/ui/link-button';
import { TextLink } from '@/components/ui/text-link';
import type { CardProps } from '@/features/layouts';
import type { CsvCell } from '@/lib/csv/csv-write';
import { safeText } from '@/lib/csv/csv-write';
import { aiOverviewFigure, aiOverviewTotalsOf, type AiOverviewFigure } from '@/lib/rates/ai-overview';
import { EMPTY_VALUE, formatInteger, formatInterval, formatList, formatPercent, formatPointsDelta } from '@/lib/format';

const AI_OVERVIEW = 'google_ai_overview';

type Translate = ReturnType<typeof useTranslations<'aiOverview.engines.byEngine'>>;

const METRIC_KEY = {
  mention: 'metricMention',
  citation: 'metricCitation',
  shareOfVoice: 'metricShareOfVoice',
  ownCitation: 'metricOwnCitation',
} as const satisfies Record<RateKind | 'ownCitation', string>;

const REASON_KEY = {
  noAnswers: 'noAnswers',
  noneValid: 'noneValid',
  noBrandNamed: 'noBrandNamed',
  notCollected: 'notCollected',
  capped: 'capped',
} as const;

const STATUS_KEY = {
  no_answers: 'noAnswers',
  no_valid_answers: 'noneValid',
  no_brand_named: 'noBrandNamed',
  not_collected: 'notCollected',
  over_cap: 'capped',
  branded_only: 'ownBrandedOnly',
  not_read: 'ownNotRead',
  not_tracked: 'aiNotTracked',
  no_overview: 'aiNoOverview',
} as const;

/** The name of the downloaded file, without its extension. */
const FILE_NAME = 'ai-by-engine';

/** What a cell of a rate says in one line, for the summary: the percent with its counts, or why there is none. */
function figureText(cell: RateCell, kind: RateKind, t: Translate): string {
  if (cell.state === 'insufficient') return t(kind === 'shareOfVoice' ? 'thinShare' : 'thin', { count: cell.answers });
  if (cell.state === 'none') return t(REASON_KEY[cell.reason ?? 'noAnswers']);
  const value = formatPercent(cell.value);
  if (cell.successes === null) return value;
  return kind === 'shareOfVoice'
    ? t('figureShare', { value, k: cell.successes, n: cell.answers })
    : t('figure', { value, k: cell.successes, n: cell.answers });
}

/** The Google AI Overview citation cell: the cited share of the prompts whose keyword shows one, counted in prompts. */
function AiOverviewCellView({ figure, t }: { figure: AiOverviewFigure; t: Translate }): ReactElement {
  if (figure.state === 'none') {
    return (
      <span className="text-foreground-tertiary">
        {t(figure.reason === 'notTracked' ? 'aiNotTracked' : 'aiNoOverview')}
      </span>
    );
  }
  if (figure.state === 'insufficient') {
    return <span className="type-table text-foreground-tertiary">{t('aiThin', { count: figure.shown })}</span>;
  }
  return (
    <div className="flex flex-col">
      <span className="num type-table text-foreground">{formatPercent(figure.value)}</span>
      <span className="num type-table text-foreground-tertiary">
        {t('aiCounts', { k: figure.cited, n: figure.shown, keywords: figure.keywords })}
      </span>
    </div>
  );
}

function RateCellView({
  cell,
  kind,
  t,
  compare,
}: {
  cell: RateCell;
  kind: RateKind;
  t: Translate;
  /** What the previous figure of the tooltip is of: the period before or the same period last year. */
  compare: CompareWord;
}): ReactElement {
  if (cell.state === 'insufficient') {
    return kind === 'shareOfVoice' ? (
      <span className="type-table text-foreground-tertiary">{t('thinShare', { count: cell.answers })}</span>
    ) : (
      <SmallSampleMarker answers={cell.answers} form="text" />
    );
  }
  if (cell.state === 'none') {
    return <span className="text-foreground-tertiary">{t(REASON_KEY[cell.reason ?? 'noAnswers'])}</span>;
  }
  const before = cell.previous;
  const previousText =
    before === null || before.value === null || before.successes === null
      ? undefined
      : t(kind === 'shareOfVoice' ? 'previousShare' : 'previousText', {
          kind: compare,
          value: formatPercent(before.value),
          k: before.successes,
          n: before.answers,
        });
  return (
    <div className="flex flex-col">
      {/* The rate and its change stay on one line; the counts under them are what wraps */}
      <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="num type-table text-foreground">{formatPercent(cell.value)}</span>
        <DeltaCell
          input={cell.change}
          test="interim"
          {...(previousText === undefined ? {} : { tip: { previousText } })}
        />
      </span>
      <SampleCount k={cell.successes} n={cell.answers} noun={kind === 'shareOfVoice' ? 'brandMentions' : 'answers'} />
    </div>
  );
}

function OwnCitationView({ own, t }: { own: OwnCitation; t: Translate }): ReactElement {
  if (own.status !== 'read') {
    return (
      <div className="flex flex-col">
        <span className="text-foreground-tertiary">{EMPTY_VALUE}</span>
        <span className="type-table text-foreground-tertiary">
          {t(own.status === 'brandedOnly' ? 'ownBrandedOnly' : 'ownNotRead')}
        </span>
      </div>
    );
  }
  if (own.state === 'none') return <span className="text-foreground-tertiary">{t('noAnswers')}</span>;
  return (
    <div className="flex flex-col">
      <span className="num type-table text-foreground">
        {own.state === 'ok' ? formatPercent(own.value) : t('thin', { count: own.n })}
      </span>
      <span className="num type-table text-foreground-tertiary">{t('units', { k: own.k, n: own.n })}</span>
    </div>
  );
}

/** The words of one row of the long table, which the CSV repeats. */
function longCells(row: LongRow, t: Translate): string[] {
  const rate =
    row.status === 'ok'
      ? formatPercent(row.value)
      : row.status === 'insufficient'
        ? t('thin', { count: row.n ?? 0 })
        : t(STATUS_KEY[row.status as keyof typeof STATUS_KEY] ?? 'noAnswers');
  const change =
    row.change === null || row.change.value === null
      ? EMPTY_VALUE
      : t('changeText', {
          points: formatPointsDelta(row.change.value),
          test:
            row.change.isDetectable === true ? 'detectable' : row.change.isDetectable === false ? 'within' : 'other',
        });
  return [
    row.label,
    t(METRIC_KEY[row.metric]),
    rate,
    row.k === null ? EMPTY_VALUE : formatInteger(row.k),
    row.n === null ? EMPTY_VALUE : formatInteger(row.n),
    row.prompts === null ? EMPTY_VALUE : formatInteger(row.prompts),
    row.interval === null ? EMPTY_VALUE : formatInterval(row.interval.low, row.interval.high),
    change,
  ];
}

/** The row of the export block: raw numbers, an unknown value empty and the status says why. */
function exportCells(row: LongRow): CsvCell[] {
  const shown = row.status === 'ok' && row.value !== null;
  const change = row.change?.value ?? null;
  return [
    row.label,
    row.metric,
    shown && row.value !== null ? percentNumber(row.value) : null,
    row.k,
    row.n,
    row.prompts,
    row.interval === null ? null : percentNumber(row.interval.low),
    row.interval === null ? null : percentNumber(row.interval.high),
    change === null ? null : percentNumber(change),
    row.change?.isDetectable == null ? null : row.change.isDetectable ? 'true' : 'false',
    row.status,
  ];
}

const EXPORT_HEADER = [
  'engine',
  'metric',
  'value_percent',
  'k',
  'n',
  'prompts',
  'interval_low_percent',
  'interval_high_percent',
  'change_points',
  'change_detectable',
  'status',
] as const;

/**
 * AI by engine (WB-OV-06): mention, citation and share of voice of each asked engine with the counts they rest on and
 * how they moved, and the own citation share, in one plain table. The engines are never pooled: the equal-weight line
 * sits under the rows and names the engines it averages. There is no Recommendation column: nothing classifies a
 * recommendation yet (plan D2).
 */
export default function ByEngineCard({ item, live }: CardProps): ReactElement {
  const t = useTranslations('aiOverview.engines.byEngine');
  const common = useTranslations('aiOverview.engines.common');
  const meta = useCardMeta();
  const drill = useCardDrill();
  const data = useCardData({
    previous: 'optional',
    include: ['ai_overview'],
    sources: true,
    counts: true,
    subscribed: live,
  });
  const { scope, aggregates } = data;
  const compare = compareWord(scope);

  // The sources of the last scope are not read for this one: the citation column says "not read" until they arrive
  const sourcesRead = data.sources;
  const sources: SourcesState =
    scope.branded === 'only'
      ? 'brandedOnly'
      : sourcesRead?.data === undefined || sourcesRead.placeholder
        ? 'notRead'
        : 'read';
  const model = useMemo(
    () => (aggregates === null ? null : buildByEngine({ aggregates, sources })),
    [aggregates, sources],
  );
  // Google AI Overview is a platform of the project but has no answers: its row is read from the rank checks of the
  // prompts' linked keywords, shown while it is on and every platform or it alone is in view, and never joins an
  // average. Alone, no answer based read runs, so its figure is read over every platform (the figure is the prompts')
  const { workspaceId, enabledEngines } = useOverview();
  const platform = singlePlatform(scope);
  const overviewOn = (data.engines.data ?? []).some(
    (engine) => engine.is_enabled && engine.engine.engine_code === AI_OVERVIEW,
  );
  const overviewAlone = overviewOn && platform === AI_OVERVIEW;
  const aloneRead = useOverviewSummaryOf(
    {
      project: { workspaceId, projectId: data.project.id },
      scope: { ...scope, engines: null, compare: false },
      enabledEngines,
    },
    { subscribed: live && overviewAlone, include: ['ai_overview'] },
  );
  const promptRows = overviewAlone ? aloneRead.data?.prompts : data.current.data?.prompts;
  const overview = useMemo(
    () =>
      overviewOn && (platform === null || overviewAlone)
        ? aiOverviewFigure(aiOverviewTotalsOf(promptRows ?? []))
        : null,
    [overviewOn, platform, overviewAlone, promptRows],
  );
  const overviewLabel = t('aiOverviewLabel');
  const bodyRows = useMemo(
    () => [...(model?.rows ?? []), ...(overview === null ? [] : [aiOverviewRow(overview, overviewLabel)])],
    [model, overview, overviewLabel],
  );
  const rows = useMemo(
    () => [
      ...(model === null ? [] : longRows(model)),
      ...(overview === null ? [] : [aiOverviewLongRow(overview, overviewLabel)]),
    ],
    [model, overview, overviewLabel],
  );

  const noValidAnswers = model !== null && model.rows.every((row) => row.validAnswers === 0);
  // Alone, the card is the keyword figure's: it waits for that read and never for the answer based ones
  const phase = overviewAlone
    ? aloneRead.status === 'error'
      ? 'error'
      : aloneRead.status === 'loading'
        ? 'loading'
        : overview === null
          ? 'empty'
          : 'ready'
    : data.phase === 'ready' && noValidAnswers
      ? 'empty'
      : data.phase;
  const notValid =
    model === null ? 0 : model.rows.reduce((total, row) => total + (row.allAnswers - row.validAnswers), 0);
  const runs = data.canViewRuns ? drill('runs') : null;
  const frame = useFrameState(
    { ...data, phase },
    {
      name: t('title'),
      empty:
        data.asked.length === 0
          ? { title: t('emptyNoEngineTitle'), reason: t('emptyNoEngineReason') }
          : {
              title: t('emptyTitle', { days: scope.range.days }),
              reason: notValid > 0 ? t('emptyReasonInvalid', { count: notValid }) : t('emptyReasonNone'),
              action:
                runs === null ? undefined : (
                  <LinkButton size="sm" render={<Link href={runs} />}>
                    {common('viewRuns')}
                  </LinkButton>
                ),
            },
    },
  );

  const header = [
    t('engine'),
    t('metric'),
    t('rate'),
    t('counted'),
    t('valid'),
    t('prompts'),
    t('interval'),
    t('change'),
  ];
  const tableRows = useMemo(() => rows.map((row) => ({ row, cells: longCells(row, t) })), [rows, t]);

  useCardExport(item.id, () =>
    model === null || phase === 'loading' || phase === 'error'
      ? null
      : { id: item.id, header: EXPORT_HEADER, rows: rows.map(exportCells) },
  );

  const columns: readonly PlainColumn<EngineRow>[] = [
    {
      id: 'engine',
      header: t('engine'),
      cell: (row): ReactNode => {
        const logo = <EngineLogo engine={row.engineCode} name={row.label} />;
        const href = drill('prompts', { engine: row.engineCode });
        return href === null ? (
          logo
        ) : (
          <TextLink tone="inherit" render={<Link href={href} />}>
            {logo}
          </TextLink>
        );
      },
    },
    {
      id: 'mention',
      header: t('mention'),
      wrap: true,
      cell: (row) =>
        row.aiOverview === undefined ? (
          <RateCellView cell={row.mention} kind="mention" t={t} compare={compare} />
        ) : (
          <span className="text-foreground-tertiary">{t('notCollected')}</span>
        ),
    },
    {
      id: 'citation',
      header: t('citation'),
      wrap: true,
      cell: (row) =>
        row.aiOverview === undefined ? (
          <RateCellView cell={row.citation} kind="citation" t={t} compare={compare} />
        ) : (
          <AiOverviewCellView figure={row.aiOverview} t={t} />
        ),
    },
    {
      id: 'shareOfVoice',
      header: t('shareOfVoice'),
      wrap: true,
      cell: (row) =>
        row.aiOverview === undefined ? (
          <RateCellView cell={row.shareOfVoice} kind="shareOfVoice" t={t} compare={compare} />
        ) : (
          <span className="text-foreground-tertiary">{t('notCollected')}</span>
        ),
    },
    {
      id: 'ownCitation',
      header: t('ownCitation'),
      wrap: true,
      cell: (row) =>
        row.aiOverview === undefined ? (
          <OwnCitationView own={row.ownCitation} t={t} />
        ) : (
          <span className="text-foreground-tertiary">{t('notCollected')}</span>
        ),
    },
  ];
  const longColumns: readonly PlainColumn<{ row: LongRow; cells: string[] }>[] = header.map((text, index) => ({
    id: `col-${String(index)}`,
    header: text,
    wrap: true,
    cell: (entry) => entry.cells[index] ?? EMPTY_VALUE,
  }));

  const label = (code: string): string => model?.rows.find((row) => row.engineCode === code)?.label ?? code;
  const averageNote = (() => {
    const groups = new Map<string, { engines: string[]; parts: string[] }>();
    for (const average of model?.averages ?? []) {
      const key = average.engines.join(',');
      const group = groups.get(key) ?? { engines: [...average.engines], parts: [] };
      group.parts.push(t('avgPart', { metric: t(METRIC_KEY[average.metric]), value: formatPercent(average.value) }));
      groups.set(key, group);
    }
    return [...groups.values()].map((group) =>
      t('avgLine', {
        avg: common('avg', { count: group.engines.length }),
        engines: formatList(group.engines.map(label)),
        parts: group.parts.join(', '),
      }),
    );
  })();
  const summary = [
    t('summaryIntro', { engines: formatList((model?.rows ?? []).map((row) => row.label)) }),
    ...(model?.rows ?? []).map((row) =>
      t('summaryEngine', {
        engine: row.label,
        mention: figureText(row.mention, 'mention', t),
        citation: figureText(row.citation, 'citation', t),
        sov: figureText(row.shareOfVoice, 'shareOfVoice', t),
      }),
    ),
  ].join(' ');

  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={t('title')}
      meta={meta({
        range: scope.range,
        prompts: model?.promptCount ?? null,
        // Not summed over the engines: the rows never pool engines, and each cell states its own counts
        answers: null,
        branded: scope.branded,
        promptWeighted: true,
      })}
      footnote={[...averageNote, t('footnote')].join(' ')}
      height={180}
      summary={summary}
      body={
        <PlainTable<EngineRow>
          caption={t('title')}
          columns={columns}
          rows={bodyRows}
          rowKey={(row) => row.engineCode}
          status="ready"
          errorState={null}
          emptyText={t('noAnswers')}
        />
      }
      table={
        <PlainTable<{ row: LongRow; cells: string[] }>
          caption={t('title')}
          columns={longColumns}
          rows={tableRows}
          rowKey={(entry) => `${entry.row.engineCode}-${entry.row.metric}`}
          status="ready"
          errorState={null}
          emptyText={t('noAnswers')}
        />
      }
      menu={{
        fileName: FILE_NAME,
        csv: { header, rows: tableRows.map((entry) => entry.cells.map((cell) => safeText(cell))) },
      }}
      {...frame}
    />
  );
}
