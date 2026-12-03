'use client';

import type { ReactElement, ReactNode } from 'react';

import { frameStatus } from './card-kit';
import { BarList, BarListTable } from '@/components/app/chart/bar-list';
import type { ComparisonRow } from '@/components/app/chart/bar-list';
import { ChartFrame } from '@/components/app/chart/chart-frame';

export interface RankCardProps {
  title: string;
  what: string;
  how: string;
  /** Names the list and the table. */
  caption: string;
  labelHeader: string;
  valueHeader: string;
  contextHeader: string;
  rows: readonly ComparisonRow[];
  emptyTitle: string;
  emptyReason: string;
  limit: number;
  /** Under the list, such as a link to the full list. */
  footer?: ReactNode;
  refetching: boolean;
}

/**
 * A ranked list of horizontal bars (docs 15 section 5.1): the list is HTML, so every row is text, and its Table view
 * repeats it. Three cards use it: parts of the site, the pages cited most, the sites cited in the same answers.
 */
export function RankCard(props: RankCardProps): ReactElement {
  const list = {
    mode: 'comparison' as const,
    caption: props.caption,
    labelHeader: props.labelHeader,
    valueHeader: props.valueHeader,
    contextHeader: props.contextHeader,
    limit: props.limit,
    rows: props.rows,
  };
  return (
    <ChartFrame
      kind="html"
      variant="panel"
      title={props.title}
      height={180}
      loadingHeight={280}
      fitContent
      keepHeaderWhenEmpty
      info={{ what: props.what, how: props.how }}
      summary={`${props.caption}: ${props.rows.map((row) => row.accessibleText).join('; ')}`}
      body={
        props.footer === undefined ? (
          <BarList {...list} />
        ) : (
          <div className="flex flex-col gap-2">
            <BarList {...list} />
            {props.footer}
          </div>
        )
      }
      table={<BarListTable {...list} />}
      {...(props.rows.length === 0
        ? { status: 'empty' as const, empty: { title: props.emptyTitle, reason: props.emptyReason } }
        : frameStatus(props.refetching))}
    />
  );
}
