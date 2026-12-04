'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TrafficMeta } from './types';
import { formatBusinessDate } from '@/lib/format';

/**
 * What the answer says about its own numbers, in the words of the glossary and only when it applies: the period starts
 * before the first stored day (the numbers count the days from then), the previous period is not collected in full
 * (no change is drawn), or the period has no finished day (the tiles read Not known). The route's `notes` are English
 * sentences for other clients; the page says the same from the flags, so that every word is translated and checked.
 * One line of text, so the table stays within reach of the first screen.
 */
export function TrafficNotes({ meta }: { meta: TrafficMeta }): ReactElement | null {
  const t = useTranslations('traffic.notes');
  const lines: string[] = [];
  if (meta.totals_window === null) {
    lines.push(t('noFinishedDay'));
  } else {
    if (!meta.window_collected && meta.traffic_since !== null) {
      lines.push(t('sinceCollected', { date: formatBusinessDate(meta.traffic_since) }));
    }
    if (meta.compare_window === null) lines.push(t('noChange'));
  }
  if (lines.length === 0) return null;
  return <p className="type-meta text-foreground-secondary">{lines.join(' ')}</p>;
}
