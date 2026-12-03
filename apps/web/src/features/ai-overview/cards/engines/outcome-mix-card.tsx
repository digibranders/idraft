'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { engineLabel } from './engine-role';
import {
  OutcomeBars,
  type OutcomeRow,
  type OutcomeRowValue,
  type OutcomeSegment,
  type OutcomeToken,
} from './outcome-bars';
import { OUTCOME_PARTS, outcomeMix, type EngineOutcome, type OutcomePart } from './outcome-model';
import { percentNumber } from './percent';
import { useCardData } from './use-card-data';
import { useCardExport } from './use-card-seams';
import { useFrameState } from './use-frame-state';
import { singlePlatform } from '../../scope/scope-model';
import { useScopeUnavailable } from '../../states/scope-unavailable';
import { ChartFrame, type ChartEmpty } from '@/components/app/chart/chart-frame';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import type { CardProps } from '@/features/layouts';
import { safeText, type CsvTable } from '@/lib/csv/csv-write';
import { hasSummaryAnswers } from '@/lib/engines/keyword-level';
import { formatInteger, formatList, formatPercent } from '@/lib/format';

const PART_WORDS = {
  mentioned_and_cited: 'partBoth',
  mentioned_only: 'partMentionedOnly',
  cited_only: 'partCitedOnly',
  neither: 'partNeither',
} as const satisfies Record<OutcomePart, string>;

/** Tokens only (OV-OUT-04): never `chart-1`, which is the own brand's, and an outcome is a category. */
const PART_TOKENS: Readonly<Record<OutcomePart, OutcomeToken>> = {
  mentioned_and_cited: 'seq-6',
  mentioned_only: 'seq-4',
  cited_only: 'seq-3',
  neither: 'chart-bar-neutral',
};

type Ok = Extract<EngineOutcome, { state: 'ok' }>;

/**
 * CH-03 and OV-OUT: how the answers of each platform split between mentioned and cited, mentioned only, cited only and
 * neither, as 100% bars. Every platform that is on has a row whatever Platform the page is on (the headline ring is the
 * page's own split, so this card is the comparison); the platform chosen is marked. Platforms are never pooled: a bar is
 * one platform's own answers. A platform with fewer than 4 valid answers has no bar and says how many it has; the shares
 * are the mean of each prompt's own share, and every tooltip says the pooled answers behind it.
 */
export default function OutcomeMixCard({ item, live }: CardProps): ReactElement {
  const t = useTranslations('aiOverview.engines.outcomeSplit');
  const common = useTranslations('aiOverview.engines.common');
  const data = useCardData({ previous: 'none', withKeywordLevel: true, everyPlatform: true, subscribed: live });
  const title = t('title');
  const unavailable = useScopeUnavailable(title);

  const prompts = data.current.data?.prompts;
  const mixes = useMemo(() => (prompts === undefined ? [] : outcomeMix(prompts, data.asked)), [prompts, data.asked]);
  const shown = mixes.filter((mix): mix is Ok => mix.state === 'ok');
  const nameOf = (code: string): string => engineLabel(code) ?? common('unknownEngine');
  // The platform the page is on, when it is one of the rows: it is marked, and the card says it shows them all
  const chosen = singlePlatform(data.scope);
  const single = data.asked.find((code) => code === chosen) ?? null;
  // A platform read from the rank checks of linked keywords has one answer for each prompt: its caption says so
  const keywordLevel = useMemo(
    () =>
      new Set(
        (data.engines.data ?? [])
          .filter((engine) => hasSummaryAnswers(engine.engine))
          .map((engine) => engine.engine.engine_code),
      ),
    [data.engines.data],
  );

  const segments: OutcomeSegment[] = OUTCOME_PARTS.map((part) => ({
    id: part,
    name: t(PART_WORDS[part]),
    token: PART_TOKENS[part],
  }));
  const partsOf = (mix: Ok): string =>
    formatList(
      mix.shares.map((entry) =>
        t('summaryPart', { name: t(PART_WORDS[entry.part]), share: formatPercent(entry.share, { decimals: 0 }) }),
      ),
    );
  const valueOf = (mix: EngineOutcome): OutcomeRowValue => {
    if (mix.state === 'none') return { kind: 'missing', text: t('rowNone') };
    if (mix.state === 'insufficient') return { kind: 'missing', text: t('rowTooFew', { count: mix.answers }) };
    // Mentioned or cited: 100% minus the answers that did neither
    const rate = formatPercent(1 - (mix.shares.find((entry) => entry.part === 'neither')?.share ?? 0), {
      decimals: 0,
    });
    return {
      kind: 'shares',
      rate,
      rateTip: t('rateTip', { share: rate }),
      answersText: t('answers', { count: mix.answers }),
      answersTip: keywordLevel.has(mix.engineCode) ? t('keywordAnswersTip') : undefined,
      label: t('summaryPlatform', { platform: nameOf(mix.engineCode), parts: partsOf(mix) }),
      shares: mix.shares.map((entry) => ({
        segmentId: entry.part,
        share: entry.share,
        shareText: formatPercent(entry.share, { decimals: 0 }),
        tip: t('segmentTip', {
          label: t(PART_WORDS[entry.part]),
          share: formatPercent(entry.share, { decimals: 0 }),
          k: entry.k,
          n: mix.answers,
        }),
      })),
    };
  };
  // Every platform that is on has a row, whatever the page is narrowed to: one without a share says why
  const rows = mixes.map((mix): OutcomeRow => ({
    id: mix.engineCode,
    label: nameOf(mix.engineCode),
    icon: <EngineLogo engine={mix.engineCode} name="" />,
    selected: mix.engineCode === single,
    value: valueOf(mix),
  }));

  const ready = data.phase === 'ready' || data.phase === 'refetching';
  const empty = ((): ChartEmpty | null => {
    if (data.asked.length === 0) return unavailable;
    if (data.phase === 'empty') return { title: t('emptyNoPromptsTitle'), reason: t('emptyNoPromptsReason') };
    if (!ready) return null;
    if (data.aggregates?.engines.some((engine) => engine.asked && engine.validAnswers > 0) !== true) {
      return { title: t('emptyTitle'), reason: t('noAnswersReason') };
    }
    return shown.length === 0 ? { title: t('emptyTitle'), reason: t('emptyReason') } : null;
  })();
  const frame = useFrameState(
    { ...data, phase: empty !== null && data.phase !== 'loading' && data.phase !== 'error' ? 'empty' : data.phase },
    { name: title, empty },
  );

  const columns: PlainColumn<Ok>[] = [
    { id: 'platform', header: t('platformHeader'), cell: (mix) => nameOf(mix.engineCode) },
    ...OUTCOME_PARTS.map((part): PlainColumn<Ok> => ({
      id: part,
      header: t(PART_WORDS[part]),
      cell: (mix) => {
        const entry = mix.shares.find((share) => share.part === part);
        return entry === undefined
          ? ''
          : t('cell', {
              share: formatPercent(entry.share, { decimals: 0 }),
              counts: `${formatInteger(entry.k)} / ${formatInteger(mix.answers)}`,
            });
      },
    })),
    { id: 'answers', header: t('answersHeader'), cell: (mix) => formatInteger(mix.answers) },
  ];
  const csv: CsvTable = {
    header: ['platform', 'outcome', 'share_percent', 'k', 'n', 'prompts'].map(safeText),
    rows: shown.flatMap((mix) =>
      mix.shares.map((entry) => [
        safeText(nameOf(mix.engineCode)),
        safeText(t(PART_WORDS[entry.part])),
        percentNumber(entry.share),
        entry.k,
        mix.answers,
        mix.prompts,
      ]),
    ),
  };
  useCardExport(item.id, () => {
    if (prompts === undefined || !ready) return null;
    return {
      id: item.id,
      header: [...csv.header, 'status'],
      rows: mixes.flatMap((mix) =>
        OUTCOME_PARTS.map((part) => {
          const entry = mix.state === 'ok' ? mix.shares.find((share) => share.part === part) : undefined;
          // No share and no count for a platform without enough answers: the status says why, and an unknown is never a 0
          return [
            safeText(nameOf(mix.engineCode)),
            safeText(t(PART_WORDS[part])),
            entry === undefined ? null : percentNumber(entry.share),
            entry?.k ?? null,
            mix.state === 'none' ? null : mix.answers,
            mix.state === 'ok' ? mix.prompts : null,
            mix.state,
          ];
        }),
      ),
    };
  });

  const summary = [
    t('summary'),
    ...shown.map((mix) => t('summaryPlatform', { platform: nameOf(mix.engineCode), parts: partsOf(mix) })),
  ].join(' ');

  return (
    <ChartFrame
      kind="html"
      keepHeaderWhenEmpty
      variant="panel"
      title={title}
      meta={single === null ? null : t('metaAll', { platform: nameOf(single) })}
      info={{ what: t('info.what'), how: t('info.how') }}
      footnote={t('footnote')}
      height={240}
      summary={ready && empty === null ? summary : ''}
      body={<OutcomeBars segments={segments} rows={rows} caption={t('caption')} selectedText={t('selected')} />}
      table={
        <PlainTable<Ok>
          caption={t('caption')}
          columns={columns}
          rows={shown}
          rowKey={(mix) => mix.engineCode}
          status="ready"
          errorState={null}
          emptyText={t('emptyTitle')}
        />
      }
      menu={{ fileName: t('fileName'), csv }}
      {...frame}
    />
  );
}
