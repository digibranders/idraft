'use client';

import type { ReactElement, ReactNode } from 'react';

import { frameStatus } from './card-kit';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { RingsChart } from '@/components/app/chart/rings-chart';
import { SharesTable, type SharesSegment } from '@/components/app/chart/shares-table';

/** One ring: its name, the number in its middle and the count behind each segment, in the order of the segments. */
export interface RingInput {
  id: string;
  label: string;
  center: string;
  counts: readonly number[];
  /** The platform mark above its column in the table. */
  icon?: ReactNode;
}

export interface RingCardProps {
  title: string;
  what: string;
  how: string;
  summary: string;
  segments: readonly SharesSegment[];
  /** One ring, or several side by side (one per platform) that share the segments. */
  rings: readonly RingInput[];
  /** What the table column counts: "Links". */
  column: string;
  caption: string;
  none: string;
  tip: (segment: SharesSegment, share: string, count: number) => string;
  formatShare: (share: number) => string;
  refetching: boolean;
}

const sharesOf = (counts: readonly number[]): number[] | null => {
  const total = counts.reduce((sum, count) => sum + count, 0);
  return total === 0 ? null : counts.map((count) => count / total);
};

/**
 * Plain rings with the exact shares in a table under them (docs 15 section 1a): the table is the legend and the text
 * alternative, so colour never carries a number alone. No pie: a ring is the only round chart. A lone ring is named by the
 * card's heading; several rings carry their names.
 */
export function RingCard(props: RingCardProps): ReactElement {
  const lone = props.rings.length === 1;
  const table = (
    <SharesTable
      caption={props.caption}
      segments={props.segments}
      columns={props.rings.map((ring) => {
        const shares = sharesOf(ring.counts);
        return {
          id: ring.id,
          label: lone ? props.column : ring.label,
          icon: ring.icon,
          cells:
            shares === null
              ? null
              : props.segments.map((segment, index) => ({
                  text: props.formatShare(shares[index] ?? 0),
                  tip: props.tip(segment, props.formatShare(shares[index] ?? 0), ring.counts[index] ?? 0),
                })),
          noneText: props.none,
        };
      })}
    />
  );
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={props.title}
      height={180}
      loadingHeight={300}
      info={{ what: props.what, how: props.how }}
      summary={props.summary}
      body={
        <div className="flex flex-col gap-2">
          <RingsChart
            label={props.title}
            height={180}
            names={!lone}
            emphasis={lone}
            segments={props.segments.map(({ id, name, token }) => ({ id, name, token }))}
            rows={props.rings.map((ring) => {
              const shares = sharesOf(ring.counts);
              return {
                id: ring.id,
                label: lone ? props.title : ring.label,
                center: ring.center,
                shares,
                tips: props.segments.map((segment, index) =>
                  props.tip(segment, props.formatShare(shares?.[index] ?? 0), ring.counts[index] ?? 0),
                ),
              };
            })}
          />
          {table}
        </div>
      }
      table={table}
      {...frameStatus(props.refetching)}
    />
  );
}
