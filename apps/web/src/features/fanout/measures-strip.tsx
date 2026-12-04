'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { MEASURE_IDS, measureSlots, type MeasureSlot } from './measures-model';
import { MetricStrip, type MetricStripItem } from '@/components/app/metric/metric-strip';
import type { FanoutOverview } from '@/lib/fanout';

export interface MeasuresStripProps {
  /** `undefined` while the first read loads. */
  overview: FanoutOverview | undefined;
  /** The platform the counts are of ("ChatGPT"). */
  platform: string;
  status: 'loading' | 'ready' | 'refetching';
}

const itemOf = (slot: MeasureSlot): MetricStripItem => ({
  id: slot.id,
  label: slot.label,
  value: slot.value,
  unknown: slot.unknown ? { kind: 'not-applicable' } : null,
  context: slot.context === '' ? null : slot.context,
  tip: slot.tip,
  spoken: slot.spoken,
});

/** The strip of the five measures: one line per slot, 2, 3 or 5 columns by its own width. */
export function MeasuresStrip({ overview, platform, status }: MeasuresStripProps): ReactElement {
  const t = useTranslations('fanout.page');
  const items = useMemo(
    (): readonly MetricStripItem[] =>
      overview === undefined
        ? MEASURE_IDS.map((id) => ({ id, label: t(`measures.${id}.label`), value: '' }))
        : measureSlots({ totals: overview.totals, platform }, t).map(itemOf),
    [overview, platform, t],
  );
  return (
    <MetricStrip
      size="line"
      label={t('measures.label')}
      groups={[{ id: MEASURE_IDS[0], items }]}
      status={overview === undefined ? 'loading' : status}
    />
  );
}
