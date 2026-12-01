'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { changeOf, decimalOf, engagementRate, rateChangeOf } from './traffic-model';
import type { TrafficValue } from './types';
import { Delta } from '@/components/app/metric/delta';
import { MetricStrip, type MetricStripItem } from '@/components/app/metric/metric-strip';
import { formatDecimal, formatInteger, formatPercent, type MetricDeltaInput } from '@/lib/format';

export interface TrafficTilesProps {
  /** Null while loading, or when no final day of the period is collected. */
  totals: TrafficValue | null;
  status: 'loading' | 'ready' | 'refetching';
}

/**
 * The five numbers of the period (spec section 6.4): visits, engaged visits, engagement rate, key events and revenue,
 * each with its change against the previous period of equal length. A change that cannot be told (no previous period,
 * or nothing to divide by) is left out, never a zero. Revenue is in the property's currency, which the page does not
 * know, so it carries no symbol and says so in its tooltip.
 */
export function TrafficTiles({ totals, status }: TrafficTilesProps): ReactElement {
  const t = useTranslations('traffic.tiles');
  const delta = (input: MetricDeltaInput | null): ReactElement | undefined =>
    input === null ? undefined : <Delta input={input} size="sm" test="interim" tip={false} />;
  const previous = totals?.previous ?? null;
  const previousTip = (text: string): string | undefined =>
    previous === null ? undefined : t('previousTip', { value: text });
  const keyEvents = totals === null ? null : decimalOf(totals.key_events);
  const revenue = totals === null ? null : decimalOf(totals.revenue);
  const items: MetricStripItem[] = [
    {
      id: 'visits',
      label: t('visits'),
      value: formatInteger(totals?.sessions ?? null),
      delta: delta(totals === null ? null : changeOf(totals.sessions, previous?.sessions ?? null)),
      tip: previousTip(formatInteger(previous?.sessions ?? null)),
    },
    {
      id: 'engaged',
      label: t('engaged'),
      value: formatInteger(totals?.engaged_sessions ?? null),
      delta: delta(totals === null ? null : changeOf(totals.engaged_sessions, previous?.engaged_sessions ?? null)),
      tip: previousTip(formatInteger(previous?.engaged_sessions ?? null)),
    },
    {
      id: 'rate',
      label: t('rate'),
      value: formatPercent(totals === null ? null : engagementRate(totals)),
      delta: delta(totals === null ? null : rateChangeOf(totals)),
      context: totals === null ? null : t('ofVisits', { visits: formatInteger(totals.sessions) }),
      tip:
        previous === null
          ? t('rateTip')
          : `${t('rateTip')}. ${t('previousTip', { value: formatPercent(engagementRate(previous)) })}`,
    },
    {
      id: 'keyEvents',
      label: t('keyEvents'),
      value: formatDecimal(keyEvents, 2),
      delta: delta(
        keyEvents === null || previous === null ? null : changeOf(keyEvents, decimalOf(previous.key_events)),
      ),
      tip: previousTip(formatDecimal(previous === null ? null : decimalOf(previous.key_events), 2)),
    },
    {
      id: 'revenue',
      label: t('revenue'),
      value: formatDecimal(revenue, 2),
      delta: delta(revenue === null || previous === null ? null : changeOf(revenue, decimalOf(previous.revenue))),
      tip:
        previous === null
          ? t('revenueTip')
          : `${t('revenueTip')}. ${t('previousTip', { value: formatDecimal(decimalOf(previous.revenue), 2) })}`,
    },
  ];
  const groups = [{ id: 'traffic', items }];
  return <MetricStrip size="md" label={t('label')} groups={groups} status={status} />;
}
