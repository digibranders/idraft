'use client';

import type { ReactElement } from 'react';

import { frameStatus, RING_ID } from './card-kit';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import { RingsChart } from '@/components/app/chart/rings-chart';
import { SharesTable, type SharesSegment } from '@/components/app/chart/shares-table';

export interface RingSegmentInput extends SharesSegment {
  count: number;
}

export interface RingCardProps {
  title: string;
  what: string;
  how: string;
  summary: string;
  /** The segments of the one ring, in order, with the count behind each. */
  segments: readonly RingSegmentInput[];
  /** The number in the middle of the ring, or why there is none. */
  center: string;
  /** What the table column counts: "Links". */
  column: string;
  caption: string;
  none: string;
  tip: (segment: RingSegmentInput, share: string) => string;
  formatShare: (share: number) => string;
  formatCount: (count: number) => string;
  refetching: boolean;
}

/**
 * One plain ring with the exact shares in a table under it (docs 15 section 1a): the table is the legend and the text
 * alternative, so colour never carries a number alone. No pie: a ring is the only round chart.
 */
export function RingCard(props: RingCardProps): ReactElement {
  const total = props.segments.reduce((sum, segment) => sum + segment.count, 0);
  const shares = total === 0 ? null : props.segments.map((segment) => segment.count / total);
  const table = (
    <SharesTable
      caption={props.caption}
      segments={props.segments}
      columns={[
        {
          id: RING_ID,
          label: props.column,
          cells:
            shares === null
              ? null
              : props.segments.map((segment, index) => ({
                  text: props.formatShare(shares[index] ?? 0),
                  tip: props.tip(segment, props.formatCount(segment.count)),
                })),
          noneText: props.none,
        },
      ]}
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
            names={false}
            emphasis
            segments={props.segments.map(({ id, name, token }) => ({ id, name, token }))}
            rows={[
              {
                id: RING_ID,
                label: props.title,
                center: props.center,
                shares,
                tips: props.segments.map((segment, index) =>
                  props.tip(segment, props.formatShare(shares?.[index] ?? 0)),
                ),
              },
            ]}
          />
          {table}
        </div>
      }
      table={table}
      {...frameStatus(props.refetching)}
    />
  );
}
