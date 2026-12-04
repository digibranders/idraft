'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

import type { LeaderKind } from '../model/leader-rows';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** The dot of a tracked brand: its palette slot (`chart-1` is you). The class names are written whole for Tailwind. */
const DOT: Readonly<Record<number, string>> = {
  1: cn('bg-chart-1'),
  2: cn('bg-chart-2'),
  3: cn('bg-chart-3'),
  4: cn('bg-chart-4'),
  5: cn('bg-chart-5'),
  6: cn('bg-chart-6'),
};

/** The 8 px dot of a brand in its palette slot; `chart-other` for a tracked brand past the palette. */
export function BrandDot({ slot }: { slot: number | null }): ReactElement {
  const color = slot === null ? undefined : DOT[slot];
  return (
    <span
      aria-hidden="true"
      className={cn('size-2 shrink-0 rounded-full', color ?? 'bg-chart-other')}
      data-slot="brand-dot"
    />
  );
}

export interface LeaderBarRow {
  id: string;
  /** "Northwind (you)" or "HubSpot". */
  label: string;
  /** You and a tracked brand are coloured; any other name is a neutral bar. */
  kind: LeaderKind;
  /** The palette slot of a tracked brand; `null` when it has none. */
  slot: number | null;
  /** 0 to 1; `null` is a row with no share, drawn as no bar and no number (never 0). */
  value: number | null;
  valueText: string;
  /** In small type after the share ("#14", "24 units"); `null` when there is nothing to say. */
  note?: string | null;
  /** The sentence of the hover: the figure and what it is of. */
  tip: string;
  /** A tracked competitor's name is a button that opens its drawer; its label for assistive technology. */
  openLabel?: string | undefined;
  /** What the button opens (the tracked entity). */
  entityId?: string | null | undefined;
  /** A domain's name is a link to the Citations page. */
  href?: Route | undefined;
  /** The role badge beside a domain; drawn from 24 rem of card width, under which the role is in the hover. */
  badge?: ReactNode;
  /** The role in words ("Competitor"), said in the hover; set with `badge`. */
  roleText?: string | undefined;
  /** A rule above the row: the own brand under a list it is not part of. */
  separated?: boolean | undefined;
}

export interface LeaderBarsProps {
  rows: readonly LeaderBarRow[];
  caption: string;
  /** Opens the competitor drawer; `opener` gets the focus back when it closes. */
  onOpen?: ((entityId: string, opener: HTMLElement | null) => void) | undefined;
}

const barColor = (row: LeaderBarRow): string => {
  if (row.kind === 'own') return 'var(--chart-1)';
  if (row.kind === 'other') return 'var(--chart-bar-neutral)';
  return `var(--chart-${row.slot === null ? 'other' : String(row.slot)})`;
};

function Label({ row, onOpen }: { row: LeaderBarRow; onOpen: LeaderBarsProps['onOpen'] }): ReactElement {
  if (row.kind === 'own') {
    const own = 'min-w-0 truncate type-body-strong text-foreground';
    if (row.href === undefined) return <span className={own}>{row.label}</span>;
    return (
      <Link href={row.href} className={cn(own, 'rounded-sm outline-none hover:underline focus-visible:focus-ring')}>
        {row.label}
      </Link>
    );
  }
  const opens = onOpen !== undefined && row.kind === 'tracked' && row.entityId !== null && row.entityId !== undefined;
  const entityId = row.entityId;
  if (opens && entityId !== null && entityId !== undefined) {
    return (
      <button
        type="button"
        aria-label={row.openLabel}
        onClick={(event) => onOpen(entityId, event.currentTarget)}
        className="min-w-0 truncate rounded-sm text-left type-body text-foreground-secondary outline-none hover:underline focus-visible:focus-ring"
      >
        {row.label}
      </button>
    );
  }
  if (row.href !== undefined) {
    return (
      <Link
        href={row.href}
        className="min-w-0 truncate rounded-sm type-body text-foreground-secondary outline-none hover:underline focus-visible:focus-ring"
      >
        {row.label}
      </Link>
    );
  }
  return <span className="min-w-0 truncate type-body text-foreground-secondary">{row.label}</span>;
}

/**
 * The rows of a "top" card as a list: a dot, the name, a bar and the share, in one style for the brands that are
 * mentioned, the brands that are recommended and the domains that are cited. Bars are cylinders (DS 15 section 1a) on
 * one scale from 0: yours in `chart-1`, a tracked brand in its own colour, every other name in the neutral bar. The
 * bars show at every card width: the row of three cards is a third of the page, about 20 rem.
 */
export function LeaderBars({ rows, caption, onOpen }: LeaderBarsProps): ReactElement {
  const top = Math.max(0.0001, ...rows.map((row) => row.value ?? 0));
  // One note column for the whole list, so the shares keep their place whichever rows have a note
  const hasNotes = rows.some((row) => row.note !== undefined && row.note !== null);
  return (
    <ul aria-label={caption} className="@container flex flex-col">
      {rows.map((row) => (
        <li key={row.id} className={cn(row.separated === true && 'mt-1 border-t border-border-subtle pt-1')}>
          <Tooltip
            content={row.roleText === undefined ? row.label : `${row.label}, ${row.roleText}`}
            detail={row.tip}
            purpose="description"
          >
            <div className="flex h-10 items-center gap-3">
              <div className="flex w-28 min-w-0 shrink-0 items-center gap-2 @sm:w-40">
                {row.kind === 'other' ? (
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-chart-bar-neutral" />
                ) : (
                  <BrandDot slot={row.kind === 'own' ? 1 : row.slot} />
                )}
                <Label row={row} onOpen={onOpen} />
                {row.badge === undefined ? null : <span className="hidden shrink-0 @sm:inline-flex">{row.badge}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  aria-hidden="true"
                  data-slot="leader-bar"
                  className={cn('bar-column', (row.value === null || row.value === 0) && 'invisible')}
                  style={
                    {
                      '--bar-color': barColor(row),
                      // A share too small to show is still a small block, never a sliver
                      minWidth: row.value === null || row.value === 0 ? undefined : '0.875rem',
                      width: row.value === null ? '0%' : `${String(Math.max(1, Math.round((row.value / top) * 100)))}%`,
                    } as CSSProperties
                  }
                />
              </div>
              <span
                className={cn(
                  'ml-auto shrink-0 text-right num type-label whitespace-nowrap',
                  hasNotes ? 'flex items-baseline gap-1.5' : 'w-16',
                  row.value === null && 'text-foreground-tertiary',
                )}
              >
                <span className={cn(hasNotes && 'w-10 text-right')}>{row.valueText}</span>
                {hasNotes ? (
                  <span className="w-14 text-left type-meta font-normal text-foreground-tertiary">
                    {row.note ?? ''}
                  </span>
                ) : null}
              </span>
            </div>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
