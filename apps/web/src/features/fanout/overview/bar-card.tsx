'use client';

import type { ReactElement, ReactNode } from 'react';

import { BarList, BarListTable, type ComparisonRow } from '@/components/app/chart/bar-list';
import { ChartFrame } from '@/components/app/chart/chart-frame';

export interface BarCardProps {
  title: string;
  meta?: string | undefined;
  what: string;
  how: string;
  /** Names the list and the table. */
  caption: string;
  labelHeader: string;
  valueHeader: string;
  rows: readonly ComparisonRow[];
  /** The value at full width; default the largest row. */
  max?: number | undefined;
  emptyTitle: string;
  emptyReason: string;
  footer?: ReactNode;
}

/** A card of horizontal bars in the house bar list: every row is text, the Table view repeats it, no rows is the empty state. */
export function BarCard(props: BarCardProps): ReactElement {
  const list = {
    mode: 'comparison' as const,
    caption: props.caption,
    labelHeader: props.labelHeader,
    valueHeader: props.valueHeader,
    contextHeader: '',
    max: props.max,
    rows: props.rows,
  };
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={props.title}
      meta={props.meta}
      height={180}
      loadingHeight={280}
      fitContent
      keepHeaderWhenEmpty
      info={{ what: props.what, how: props.how }}
      summary={`${props.caption}: ${props.rows.map((row) => row.accessibleText).join('; ')}`}
      body={
        <div className="flex flex-col gap-2">
          <BarList {...list} />
          {props.footer}
        </div>
      }
      table={<BarListTable {...list} />}
      {...(props.rows.length === 0
        ? { status: 'empty' as const, empty: { title: props.emptyTitle, reason: props.emptyReason } }
        : { status: 'ready' as const })}
    />
  );
}
