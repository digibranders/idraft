'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { formatInteger } from '@/lib/format';
import { PROBLEM_LENSES, type MapLens } from '@/lib/internal-links/map-focus';

const WORDS = {
  isolated: 'problemIsolated',
  deadEnd: 'problemDeadEnd',
  starved: 'problemStarved',
  noIn: 'problemNoIn',
} as const;

export interface MapProblemsProps {
  /** How many pages each problem finds on the map. */
  counts: ReadonlyMap<MapLens, number>;
  lens: MapLens;
  onToggle: (lens: MapLens) => void;
}

/**
 * The problems, on top of the canvas: each is a count of pages and a switch that lights them on the map and lists
 * them in the panel. A problem no page has is not shown.
 */
export function MapProblems({ counts, lens, onToggle }: MapProblemsProps): ReactElement | null {
  const t = useTranslations('internalLinks.map');
  const shown = PROBLEM_LENSES.filter((key) => (counts.get(key) ?? 0) > 0);
  if (shown.length === 0) return null;
  return (
    <div role="group" aria-label={t('problems')} className="flex flex-wrap items-center gap-1.5">
      {shown.map((key) => (
        <Button
          key={key}
          variant="secondary"
          size="sm"
          aria-pressed={lens === key}
          onClick={() => onToggle(key)}
          className="bg-surface-elevated"
        >
          <span className="num type-body-strong">{formatInteger(counts.get(key) ?? 0)}</span>
          {t(WORDS[key as keyof typeof WORDS])}
        </Button>
      ))}
    </div>
  );
}
