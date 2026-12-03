'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { MEASURE_IDS, measureSlots, type MeasureSlot } from './measures-model';
import { siteOf, subjectOf } from './text';
import { MetricStrip, type MetricStripItem } from '@/components/app/metric/metric-strip';
import type { FootprintOverview } from '@/lib/site-footprint/types';

export interface MeasuresStripProps {
  /** `undefined` while the first read loads. */
  overview: FootprintOverview | undefined;
  status: 'loading' | 'ready' | 'refetching';
  ownSite: string | null;
}

const itemOf = (slot: MeasureSlot): MetricStripItem => ({
  id: slot.id,
  label: slot.label,
  value: slot.value,
  unknown: slot.unknown ? { kind: 'not-applicable' } : null,
  tip: slot.tip,
  spoken: slot.spoken,
});

/** The strip of the six measures: one line per slot, 2, 3 or 6 columns by its own width. */
export function MeasuresStrip({ overview, status, ownSite }: MeasuresStripProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const items = useMemo((): readonly MetricStripItem[] => {
    const strip = overview?.strip ?? null;
    if (overview === undefined || strip === null || ownSite === null) {
      return MEASURE_IDS.map((id) => ({
        id,
        label: t(`measures.${id}.label`, { subject: t('subject.own') }),
        value: '',
      }));
    }
    const subject = subjectOf(overview.brand, ownSite, t);
    const site = siteOf(overview.brand, ownSite, t);
    return measureSlots({ overview, strip, subject, site }, t).map(itemOf);
  }, [overview, ownSite, t]);
  return (
    <MetricStrip
      size="line"
      label={t('measures.label')}
      groups={[{ id: MEASURE_IDS[0], items }]}
      status={overview?.strip == null ? 'loading' : status}
    />
  );
}
