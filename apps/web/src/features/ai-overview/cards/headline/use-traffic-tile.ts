'use client';

import { useQuery } from '@tanstack/react-query';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';

import type { Described } from './headline-words';
import { useOverview } from '../../overview-context';
import { singlePlatform } from '../../scope/scope-model';
import { useScopeUnavailable } from '../../states/scope-unavailable';
import {
  assistantMark,
  DEFAULT_CLASSIFIER,
  referralsMeasured,
  referralsStanding,
  referralsTotal,
} from '../traffic/referrals-model';
import { useAiReferrals } from '../traffic/referrals-read';
import { formatBusinessDate, formatInteger } from '@/lib/format';
import { integrationsQuery } from '@/lib/integrations/queries';
import { integrationsPath } from '@/lib/routes/paths';

export interface TrafficTile {
  face: Described;
  loading: boolean;
  /** The way to the figure while GA4 is not connected: it stands where the figure would. */
  action: { href: Route; label: string } | null;
}

/**
 * The AI traffic tile of the headline: the visits from AI platforms over the period, which is the total of the AI
 * referral visits card counted by our rules (one number, one source: the same read, gates and standing as
 * `ReferralsCard`). A period read in full with no visit is 0. Anything else has no figure and says why: GA4 is not
 * connected (with the way to connect it), nothing is collected yet, or the platform chosen is not measured. With one
 * platform chosen it is that platform's visits. `subscribed` is the card's `live`: while false the visits are not asked.
 */
export function useTrafficTile(subscribed: boolean): TrafficTile {
  const t = useTranslations('aiOverview.headline');
  const words = useTranslations('aiOverview.sourcesTracking.referrals');
  const { workspaceId, workspaceSlug, project, scope } = useOverview();
  const unavailable = useScopeUnavailable(t('tiles.traffic'));
  const integrations = useQuery(integrationsQuery({ workspaceId, projectId: project.id }));
  // A switched off property is history, not state
  const linked = (integrations.data?.data ?? []).some(
    (integration) => integration.kind === 'ga4' && integration.status !== 'disabled',
  );
  const platform = singlePlatform(scope);
  const measured = referralsMeasured(platform);
  const read = useAiReferrals(measured && linked && subscribed);

  const missing = (note: string, tip: string): TrafficTile => ({
    face: { value: t('notAvailable'), tip, note, known: false },
    loading: false,
    action: null,
  });
  const notConnected: TrafficTile = {
    ...missing(words('notConnectedTitle'), words('notConnectedReason')),
    action: { href: integrationsPath(workspaceSlug, project.slug), label: words('connect') },
  };
  const loading: TrafficTile = { ...missing('', ''), loading: true };
  const zero: TrafficTile = {
    face: { value: formatInteger(0), tip: words('zeroReason'), note: null, known: true },
    loading: false,
    action: null,
  };

  if (!measured) return missing(unavailable.title, unavailable.reason);
  if (integrations.isPending) return loading;
  if (integrations.isError) return missing(words('errorTitle'), words('errorReason'));
  if (!linked) return notConnected;
  if (read.data === undefined) {
    return read.status === 'error' ? missing(words('errorTitle'), words('errorReason')) : loading;
  }

  const standing = referralsStanding(read.data);
  const collected = (through: string | null, since: string | null): string | null => {
    if (through === null) return null;
    return since === null
      ? words('partialNotice', { date: formatBusinessDate(through) })
      : words('partialFromNotice', { since: formatBusinessDate(since), through: formatBusinessDate(through) });
  };
  switch (standing.kind) {
    case 'not_connected':
      return notConnected;
    case 'not_collected':
      return missing(t('notCollected'), words('linkedTitle'));
    case 'zero':
      return zero;
    case 'before_period_end':
      return missing(collected(standing.through, standing.since) ?? '', words('throughReason'));
    case 'rows': {
      // One platform chosen: its own visits, as every other tile of the strip is that platform's
      const rows =
        platform === null ? read.data.data : read.data.data.filter((row) => assistantMark(row.key) === platform);
      if (rows.length === 0) {
        // No row for the platform is a real zero only when the whole period is collected
        return standing.through === null
          ? zero
          : missing(collected(standing.through, standing.since) ?? '', words('throughReason'));
      }
      const total = referralsTotal(rows, DEFAULT_CLASSIFIER);
      if (total === null) {
        return missing(words('noneCountedTitle', { classifier: DEFAULT_CLASSIFIER }), words('noneCountedReason'));
      }
      return {
        face: {
          value: formatInteger(total),
          tip: t('tips.traffic'),
          note: collected(standing.through, standing.since),
          known: true,
        },
        loading: false,
        action: null,
      };
    }
  }
}
