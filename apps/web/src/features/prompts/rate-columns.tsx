'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { HatchedPill } from './columns/metric-shared';
import { useChangeWords, useComparedWindow, useCompare, type ComparedWindow } from './compare';
import { CELL_OF_METRIC, countText, engineSortId, SORT_ID, type RateMetric } from './prompt-model';
import { PlatformMark } from './platform-mark';
import { useRateWords } from './rate-view';
import { TrendIcon } from './trend-icon';
import { trendPoints } from './trend-model';
import { col } from '@/components/app/data-table/columns';
import type { CellTip, DataTableColumn } from '@/components/app/data-table/types';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import type { EngineSummary, ProjectEngine } from '@/lib/api/types';
import { averageChangeOf, engineChangeOf, type RateChange } from '@/lib/compare/change-model';
import { EMPTY_VALUE, formatDateRange, formatList, formatPercent } from '@/lib/format';
import { SENTENCE_BREAK } from '@/components/app/metric/delta';
import { averageRate, cellFigure, engineRatesOf, hasRate, topEngine, type AverageRate } from '@/lib/rates/rate-model';
import type { RateReading } from '@/lib/rates/strip-model';
import { MIN_OBSERVATIONS } from '@/lib/stats';

/**
 * The rate columns of Topics & Prompts (parity spec G21 to G24, G40 and G41): Mention rate and Citation rate,
 * the average of the engines in scope; Top engine; and, on the Prompts tab, the engines' columns of the metric
 * the switcher chose. Each cell reads the engine cells its row has (`cellsOf`, which must keep its identity
 * between renders: a module-level function), so a topic row reads the server's prompt weighted cells and a
 * prompt row its plain counts, with the same code. A rate over fewer than `MIN_OBSERVATIONS` valid answers is
 * the insufficient pill, not a percent, and sorts with the rows that have none.
 */

/** "Google AI Mode mention" in capitals with its sort arrow needs about 176 px. */
export const ENGINE_COLUMN_WIDTH = 176;

/**
 * The preview's widths of the two rate columns (Mention rate wider while the person compares, for its change icon).
 * The preview's 204 while comparing is 200 here: the table's column type (`volumeTrend`) holds no column past 200 px.
 */
const MENTION_WIDTH = 168;
const MENTION_COMPARE_WIDTH = 200;
const CITATION_WIDTH = 136;

/** What a cell says in place of a rate, and what its tooltip says about why. */
interface Gap {
  label: string;
  tip: string;
}

function Missing({ label }: { label: string }): ReactElement {
  return <span className="text-foreground-tertiary">{label}</span>;
}

const tipOf = (gap: Gap): CellTip => ({ content: gap.tip });

export interface RateColumns<TRow> {
  mention: DataTableColumn<TRow>;
  citation: DataTableColumn<TRow>;
  topEngine: DataTableColumn<TRow>;
}

/**
 * Mention rate, Citation rate and Top engine over the engines shown. The two rates are the equal weight
 * average of the engines that have one: the cell shows the percent alone, and the tooltip names the engines it
 * is over with the count behind each. While the person compares, the Mention rate cell has the trend icon of its
 * change (up, down or a dash), and the figures of the change are in its tooltip. Top engine names the engine with the highest mention rate, ties
 * by the order of the engines shown, and lists every engine's rate in its tooltip: a pointer, not a ranking
 * (ADR-DS-022 decision 5), which sorts by the engine's name.
 */
export function useRateColumns<TRow>(
  engines: readonly ProjectEngine[],
  cellsOf: (row: TRow) => readonly EngineSummary[] | undefined,
  {
    note,
    window,
    byPrompts,
  }: {
    note?: string;
    window?: ComparedWindow | undefined;
    /** A row whose rate on a platform is the mean of its prompts' rates (a group): its tooltip says so. */
    byPrompts?: ((row: TRow) => boolean) | undefined;
  } = {},
): RateColumns<TRow> {
  const t = useTranslations('prompts.columns');
  const metrics = useTranslations('prompts.metrics');
  const shell = useTranslations('prompts.shell.columns');
  const rate = useTranslations('prompts.rate');
  const groupRates = useTranslations('prompts.groupRates');
  const tc = useTranslations('prompts.compare');
  const words = useRateWords();
  const changeWords = useChangeWords();
  const { compare } = useCompare();
  const contextWindow = useComparedWindow();
  // The Prompts tab builds its columns above the page's provider, so the screen hands it the window to use
  const comparedWindow = window ?? contextWindow;
  const locale = useLocale();
  return useMemo(() => {
    const codes = engines.map((engine) => engine.engine.engine_code);
    const range = comparedWindow === null ? null : formatDateRange(comparedWindow.from, comparedWindow.to);
    /** The change of the Mention rate average: only the engines with a rate in both periods take part (D4). */
    const changeOf = (row: TRow): RateChange | null => averageChangeOf(cellsOf(row), codes, 'mentioned');
    /** Why a row has no change while comparison is on: no engine has a previous period, or none has a rate in both. */
    const gapOfChange = (row: TRow): string => {
      const anyPrevious = cellsOf(row)?.some(
        (cell) => codes.some((code) => code === cell.engine_code) && cell.previous != null,
      );
      if (anyPrevious !== true) return changeWords.gap('noPrevious');
      return changeWords.gap(codes.length > 1 ? 'noEngineInBoth' : 'tooFew');
    };
    const labelOf = (code: string): string =>
      engines.find((engine) => engine.engine.engine_code === code)?.engine.label ?? code;
    const withNote = (text: string): string => (note === undefined ? text : `${text}. ${note}`);
    const cellOf = (row: TRow, code: string): EngineSummary | undefined =>
      cellsOf(row)?.find((cell) => cell.engine_code === code);
    const averageOf = (row: TRow, metric: 'mentioned' | 'cited'): AverageRate =>
      averageRate(codes.map((code) => cellOf(row, code)?.[metric]));
    const gapOf = (row: TRow, average: AverageRate): Gap =>
      cellsOf(row) === undefined
        ? { label: EMPTY_VALUE, tip: t('notLoadedTip') }
        : average.reason === 'noAnswers'
          ? { label: EMPTY_VALUE, tip: t('noAnswersTip') }
          : { label: EMPTY_VALUE, tip: t('noValidTip', { count: average.observations }) };

    /** What the icon stands for, in the tooltip: the move in points from and to, the test, the sample and the weekly rates. */
    const trendWords = (change: RateChange, row: TRow): string => {
      const took = codes.filter((code) => engineChangeOf(cellsOf(row), code, 'mentioned') !== null);
      const [only] = took;
      const weekly = trendPoints(codes, cellsOf(row));
      const weeks =
        weekly === null || weekly.every((point) => point.value === null)
          ? null
          : shell('weeklyRates', {
              rates: weekly
                .map((point) => (point.value === null ? EMPTY_VALUE : formatPercent(point.value, { decimals: 0 })))
                .join(', '),
            });
      const detail = changeWords.tip(change, {
        kind: 'average',
        range,
        shown: codes.length,
        move: true,
        ...(took.length === 1 && only !== undefined ? { engine: labelOf(only) } : {}),
      });
      return [detail, weeks].filter((part): part is string => part !== null).join(SENTENCE_BREAK);
    };

    const rateColumn = (
      id: string,
      metric: 'mentioned' | 'cited',
      header: string,
      tip: string,
    ): DataTableColumn<TRow> => {
      // The preview's fixed widths: a column never shrinks with the window, the table scrolls instead (PR-RESP-07)
      const width = metric === 'mentioned' ? (compare ? MENTION_COMPARE_WIDTH : MENTION_WIDTH) : CITATION_WIDTH;
      const base = col.volumeTrend<TRow>(id, (row) => averageOf(row, metric).value, {
        header,
        headerTooltip: withNote(metric === 'mentioned' && compare ? `${tip}. ${shell('mentionChangeTip')}` : tip),
        priority: metric === 'mentioned' ? 1 : 2,
        width,
        minWidth: width,
        sortable: true,
        // The cell is drawn below, for it has the insufficient state too
        known: () => null,
      });
      return {
        ...base,
        cell: (row) => {
          const average = averageOf(row, metric);
          if (average.state === 'insufficient') return <HatchedPill>{metrics('notEnough')}</HatchedPill>;
          if (average.state === 'none') return <Missing label={gapOf(row, average).label} />;
          // The percent keeps a room of its own so the icons of every row start at the same place
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="min-w-7 num">{words.text(average)}</span>
              {metric === 'mentioned' && compare ? <TrendIcon change={changeOf(row)} /> : null}
            </span>
          );
        },
        cellTip: (row) => {
          const average = averageOf(row, metric);
          if (average.state === 'insufficient') {
            return { content: metrics('notEnoughTip', { answers: average.answers, min: MIN_OBSERVATIONS }) };
          }
          if (average.state === 'none') return tipOf(gapOf(row, average));
          // The count of each engine that counts: a pooled count beside an equal weight percent would read as another rate
          const counting = codes.flatMap((code) => {
            const cell = cellOf(row, code)?.[metric];
            return cell !== undefined && hasRate(cell)
              ? [{ name: labelOf(code), count: countText(cell) ?? EMPTY_VALUE }]
              : [];
          });
          const engineNames = formatList(
            counting.map(({ name }) => name),
            locale,
          );
          const avgDetail =
            counting.length === 1
              ? rate('onlyTip', { engines: engineNames })
              : byPrompts?.(row) === true
                ? groupRates('avgTip', { engines: engineNames })
                : rate('avgTip', { engines: engineNames });
          // Every change shows what it rests on: the previous figure with its answers, the window and the test, or why none
          const change = metric === 'mentioned' && compare ? changeOf(row) : null;
          // A row without a change says why only when the response was compared: the read held right after turning
          // comparison on is not, and says nothing yet
          const changeText =
            metric !== 'mentioned' || !compare
              ? null
              : change === null
                ? comparedWindow === null
                  ? null
                  : gapOfChange(row)
                : trendWords(change, row);
          return {
            content: formatList(
              counting.map(({ name, count }) => t('engineCount', { engine: name, count })),
              locale,
            ),
            detail: changeText === null ? avgDetail : tc('cell.detail', { average: avgDetail, change: changeText }),
          };
        },
      };
    };

    const topOf = (row: TRow): string | null => {
      const best = topEngine(engineRatesOf(codes, cellsOf(row) ?? []));
      return best === null ? null : labelOf(best.code);
    };
    const topBase = col.text<TRow>(SORT_ID.topEngine, topOf, {
      header: t('topEngine'),
      headerTooltip: t('topEngineTip'),
      priority: 2,
      // The mark and the name of a bold parent row ("ChatGPT") need about 112 px; the plain 104 px minimum cut it
      width: 140,
      minWidth: 120,
      unknown: (row) => ({
        label: EMPTY_VALUE,
        tooltip: cellsOf(row) === undefined ? t('notLoadedTip') : t('noTopEngineTip'),
      }),
    });
    const topColumn: DataTableColumn<TRow> = {
      ...topBase,
      // The vendor's mark before the name (07-icons.md section 5: engine columns carry it); no engine, the base cell
      cell: (row) => {
        const best = topEngine(engineRatesOf(codes, cellsOf(row) ?? []));
        // A block of its own, so the mark's line box does not lift the name above the cells beside it
        return best === null ? (
          topBase.cell(row)
        ) : (
          <span className="flex min-w-0">
            <EngineLogo engine={best.code} name={labelOf(best.code)} truncate />
          </span>
        );
      },
      cellTip: (row) => {
        if (topOf(row) === null) return topBase.cellTip?.(row);
        const cells = cellsOf(row) ?? [];
        const rates = codes.map((code) => {
          const figure = cellFigure(
            cells.find((cell) => cell.engine_code === code),
            'mentioned',
          );
          return t('topEngineRates', { engine: labelOf(code), rate: words.inline(figure) });
        });
        return { content: formatList(rates, locale), detail: t('topEngineTip') };
      },
    };

    return {
      mention: rateColumn(SORT_ID.mention, 'mentioned', t('mentionRate'), t('mentionRateTip')),
      citation: rateColumn(SORT_ID.citation, 'cited', t('citationRate'), t('citationRateTip')),
      topEngine: topColumn,
    };
  }, [
    engines,
    cellsOf,
    note,
    byPrompts,
    t,
    metrics,
    shell,
    rate,
    groupRates,
    tc,
    words,
    changeWords,
    compare,
    comparedWindow,
    locale,
  ]);
}

const HEADER_KEY = { mention: 'engineMention', citation: 'engineCitation', sov: 'engineShareOfVoice' } as const;
const TIP_KEY = { mention: 'mentionedTip', citation: 'citedTip', sov: 'shareOfVoiceTip' } as const;

/**
 * One column per engine showing the metric the switcher chose: its value as a percent with the count behind
 * it ("75% 6 of 8"; for share of voice "50% 6 of 12 brand mentions", the counts of D17). The percent is the insufficient pill under `MIN_OBSERVATIONS` valid answers; a prompt without an answer
 * on the engine says so, and one whose answers were all invalid, or none naming a brand, shows "Not known" and why.
 * The column sorts by the value, high to low first. With `marks`, the header and the column chooser show the platform's
 * mark before the name.
 */
export function useEngineRateColumns<TRow>(
  engines: readonly ProjectEngine[],
  cellsOf: (row: TRow) => readonly EngineSummary[] | undefined,
  metric: RateMetric,
  { defaultVisible, marks = false }: { defaultVisible?: boolean; marks?: boolean } = {},
): DataTableColumn<TRow>[] {
  const t = useTranslations('prompts.columns');
  const metrics = useTranslations('prompts.metrics');
  const rate = useTranslations('prompts.rate');
  const words = useRateWords();
  return useMemo(
    () =>
      engines.map((engine) => {
        const code = engine.engine.engine_code;
        const key = CELL_OF_METRIC[metric];
        const summaryOf = (row: TRow): EngineSummary | undefined =>
          cellsOf(row)?.find((cell) => cell.engine_code === code);
        const figureOf = (row: TRow): RateReading => cellFigure(summaryOf(row), key);
        const gapOf = (row: TRow): Gap => {
          if (cellsOf(row) === undefined) return { label: EMPTY_VALUE, tip: t('notLoadedTip') };
          const { reason } = figureOf(row);
          if (reason === 'noAnswers') return { label: t('noAnswers'), tip: t('noAnswersTip') };
          // Share of voice without the entity cells of its brands, or with them cut by the cap of 20
          if (reason === 'notCollected') return { label: EMPTY_VALUE, tip: rate('notCollectedTip') };
          if (reason === 'capped') return { label: EMPTY_VALUE, tip: rate('cappedTip') };
          return reason === 'noBrandNamed'
            ? { label: EMPTY_VALUE, tip: t('noBrandTip') }
            : { label: EMPTY_VALUE, tip: t('noValidTip', { count: summaryOf(row)?.mentioned.n_observations ?? 0 }) };
        };
        const base = col.volumeTrend<TRow>(engineSortId(code, 'rate'), (row) => figureOf(row).value, {
          header: t(HEADER_KEY[metric], { engine: engine.engine.label }),
          headerTooltip: t(TIP_KEY[metric]),
          width: ENGINE_COLUMN_WIDTH,
          // The preview's fixed width: a tight table scrolls, it does not squeeze the column toward the type's 152 px
          minWidth: ENGINE_COLUMN_WIDTH,
          sortable: true,
          defaultVisible,
          known: () => null,
          ...(marks ? { headerIcon: <PlatformMark code={code} /> } : {}),
        });
        return {
          ...base,
          cell: (row) => {
            const figure = figureOf(row);
            if (figure.state === 'insufficient') return <HatchedPill>{metrics('notEnough')}</HatchedPill>;
            if (figure.state === 'none') return <Missing label={gapOf(row).label} />;
            const count =
              metric === 'sov'
                ? figure.successes === null
                  ? null
                  : rate('shareBasis', { k: figure.successes, n: figure.answers })
                : countText(summaryOf(row)?.[key]);
            return (
              <span className="inline-flex items-baseline gap-1.5">
                <span className="num">{words.text(figure)}</span>
                {count === null ? null : (
                  <>
                    {' '}
                    <span className="num type-label text-foreground-tertiary">{count}</span>
                  </>
                )}
              </span>
            );
          },
          cellTip: (row): CellTip | undefined => {
            const figure = figureOf(row);
            if (figure.state === 'insufficient') {
              return {
                content:
                  metric === 'sov'
                    ? rate('insufficientShareTip', { count: figure.answers, min: MIN_OBSERVATIONS })
                    : metrics('notEnoughTip', { answers: figure.answers, min: MIN_OBSERVATIONS }),
              };
            }
            if (figure.state === 'none') return tipOf(gapOf(row));
            if (metric === 'sov') {
              return {
                content: rate('shareBasis', { k: figure.successes ?? 0, n: figure.answers }),
              };
            }
            // Where some answers were not valid the cell says how many were
            const all = summaryOf(row)?.[key].n_observations ?? 0;
            return all > figure.answers ? { content: t('validOfTip', { valid: figure.answers, all }) } : undefined;
          },
        };
      }),
    [engines, cellsOf, metric, defaultVisible, marks, t, metrics, rate, words],
  );
}
