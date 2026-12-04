'use client';

import type { ReactElement, ReactNode } from 'react';

import { SEQUENTIAL_BINS, type HeatBinKey } from '@/components/app/chart/heat-bins';
import { cn } from '@/lib/utils';

/**
 * The tokens of the segments: the sequential tokens `seq-6`, `seq-4`, `seq-3` and the neutral one for the outcomes, and
 * the tone tokens (positive, negative, other) that the sentiment card adds.
 */
export type OutcomeToken =
  'seq-6' | 'seq-4' | 'seq-3' | 'chart-bar-neutral' | 'chart-positive' | 'chart-negative' | 'chart-other';

export interface OutcomeSegment {
  id: string;
  name: string;
  token: OutcomeToken;
}

export interface OutcomeShareText {
  segmentId: string;
  share: number;
  shareText: string;
  /** The hover of the segment: "Mentioned only: 10%, 4 of 44 answers". */
  tip: string;
}

/** What a row holds: the four shares of a platform with enough valid answers, or the words that say why it has none. */
export type OutcomeRowValue =
  | {
      kind: 'shares';
      /** The platform's visibility rate, "42%": mentioned or cited. */
      rate: string;
      rateTip: string;
      /** "1,800 answers". */
      answersText: string;
      /** What the answers are, when that is not the plain count of valid answers: Google AI Overview's. */
      answersTip?: string | undefined;
      /** The bar in words: the platform and its four shares. */
      label: string;
      /** The four outcomes in the order of the segments. */
      shares: readonly OutcomeShareText[];
    }
  | { kind: 'missing'; text: string };

export interface OutcomeRow {
  id: string;
  label: string;
  /** The platform mark, decorative. */
  icon: ReactNode;
  /** The platform the page is on: its row is marked, the others stay as the comparison. */
  selected: boolean;
  value: OutcomeRowValue;
}

export interface OutcomeBarsProps {
  segments: readonly OutcomeSegment[];
  rows: readonly OutcomeRow[];
  /** Names the list of bars. */
  caption: string;
  /** Read after the name of the marked row: "selected on this page". */
  selectedText: string;
}

/** A segment narrower than this share of the bar is too narrow for its label: the hover and the Table view say it. */
const MIN_LABEL_SHARE = 0.12;

/** The fill of a sequential step with the text colour measured on it (`heat-bins.contrast.test.ts`). */
function paintOf(key: HeatBinKey): { fill: string; text: string } {
  const bin = SEQUENTIAL_BINS.find((entry) => entry.key === key);
  if (bin === undefined) throw new Error(`No sequential bin ${key}`);
  return { fill: bin.fill, text: bin.text };
}

const PAINT: Readonly<Record<OutcomeToken, { fill: string; text: string }>> = {
  'seq-6': paintOf('seq6'),
  'seq-4': paintOf('seq4'),
  'seq-3': paintOf('seq3'),
  'chart-bar-neutral': { fill: 'bg-chart-bar-neutral', text: 'text-foreground' },
  'chart-positive': { fill: 'bg-positive-solid', text: 'text-foreground-inverse' },
  'chart-negative': { fill: 'bg-negative-solid', text: 'text-foreground-inverse' },
  'chart-other': { fill: 'bg-chart-other', text: 'text-foreground-inverse' },
};

function Row({
  row,
  segments,
  selectedText,
}: {
  row: OutcomeRow;
  segments: readonly OutcomeSegment[];
  selectedText: string;
}): ReactElement {
  const { value } = row;
  return (
    <li
      aria-current={row.selected ? 'true' : undefined}
      className={cn('-mx-2 flex flex-col gap-1 rounded-md px-2 py-1.5', row.selected && 'bg-surface-selected')}
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <span
          className={cn('inline-flex min-w-0 items-center gap-1.5', row.selected ? 'type-body-strong' : 'type-body')}
        >
          <span aria-hidden="true" className="shrink-0">
            {row.icon}
          </span>
          <span className="truncate">{row.label}</span>
          {row.selected ? <span className="sr-only">, {selectedText}</span> : null}
        </span>
        {value.kind === 'shares' ? (
          <>
            <span className="shrink-0 num type-micro text-foreground-tertiary" title={value.answersTip}>
              {value.answersText}
            </span>
            <span className="ml-auto shrink-0 num type-body-strong text-foreground" title={value.rateTip}>
              {value.rate}
            </span>
          </>
        ) : null}
      </div>
      {value.kind === 'shares' ? (
        // 20 px: four platforms with a bar each then fit the height of the trend card beside this one
        <div role="img" aria-label={value.label} className="flex h-5 gap-px overflow-hidden rounded-md">
          {/* A share of zero has no segment; the Table view says it as 0% */}
          {segments.map((segment) => {
            const entry = value.shares.find((share) => share.segmentId === segment.id);
            if (entry === undefined || entry.share <= 0) return null;
            const paint = PAINT[segment.token];
            return (
              <div
                key={segment.id}
                data-slot="outcome-segment"
                aria-hidden="true"
                title={entry.tip}
                style={{ flexGrow: entry.share }}
                className={cn(
                  'flex min-w-0 basis-0 items-center justify-center overflow-hidden',
                  paint.fill,
                  paint.text,
                )}
              >
                {entry.share >= MIN_LABEL_SHARE ? <span className="num type-micro">{entry.shareText}</span> : null}
              </div>
            );
          })}
        </div>
      ) : (
        <span className="type-meta text-foreground-tertiary">{value.text}</span>
      )}
    </li>
  );
}

/**
 * The outcomes of the answers of every platform as one 100% bar each (OV-OUT, 15-data-visualization.md section 5.2:
 * parts of a whole across several subjects compare as bars on one baseline). A row has the platform, the answers behind
 * it, its visibility rate and its bar; a platform without enough valid answers keeps its row and says why. The platform
 * the page is on is marked and the others stay, so the card compares the platforms whatever the page is narrowed to.
 * The exact shares with their counts are in the hover of each segment and in the Table view.
 */
export function OutcomeBars({ segments, rows, caption, selectedText }: OutcomeBarsProps): ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-3 gap-y-1 type-micro text-foreground-secondary">
        {segments.map((segment) => (
          <li key={segment.id} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-2xs', PAINT[segment.token].fill)} />
            {segment.name}
          </li>
        ))}
      </ul>
      <ul aria-label={caption} className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <Row key={row.id} row={row} segments={segments} selectedText={selectedText} />
        ))}
      </ul>
    </div>
  );
}
