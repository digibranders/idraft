'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { integrationsQuery, SYNC_NOW, type IntegrationScope } from './queries';
import {
  liveIntegration,
  productSyncView,
  syncRefusal,
  SYNC_POLL_MS,
  type ProductSyncView,
  type SyncProduct,
  type SyncRefusal,
  type SyncStatusView,
} from './sync-model';
import { projectKey } from '@/lib/api/keys';
import { formatBusinessDate, formatRelative } from '@/lib/format';
import { useCan } from '@/lib/permissions/context';

/** The API names its reasons in snake_case; the message catalog names its keys in camelCase. */
const REFUSED_KEY = {
  pending: 'pending',
  cooldown: 'cooldown',
  disabled: 'disabled',
  reauth_required: 'reauthRequired',
  property_error: 'propertyError',
  project_paused: 'projectPaused',
  unknown: 'unknown',
} as const satisfies Record<SyncRefusal, string>;
const WAIT_KEY = {
  pending: 'pending',
  importing: 'importing',
  cooldown: 'cooldown',
  needs_attention: 'needsAttention',
} as const satisfies Record<NonNullable<ProductSyncView['blocked']>, string>;

/** The relative time is read again every minute, as `FreshnessIndicator` does. */
const TICK_MS = 60_000;

/**
 * Everything `SyncStatus` shows for one product of one project: the properties are read, read again every few
 * seconds while a sync a person asked for is under way, and when it ends every query of the project reads again.
 * Null when the project has no live property of the product, so the caller draws nothing. A first import
 * (`importing`) is not followed on purpose (spec D10): it is long, and the properties are read again on their own.
 */
export function useProductSync(scope: IntegrationScope, product: SyncProduct, timeZone: string): SyncStatusView | null {
  const t = useTranslations('sync');
  const queryClient = useQueryClient();
  const maySync = useCan('runs:trigger');
  const [tick, setTick] = useState(() => new Date());
  const [refused, setRefused] = useState<{ reason: SyncRefusal; stateKey: string } | null>(null);

  const integrations = useQuery({
    ...integrationsQuery(scope),
    refetchInterval: (query) => {
      const rows = query.state.data?.data ?? [];
      return liveIntegration(rows, product)?.refresh?.state === 'pending' ? SYNC_POLL_MS : false;
    },
  });
  // New data brings a newer clock: a sync that just ended reads "just now" and an ended cooldown unblocks the button
  const now = new Date(Math.max(tick.getTime(), integrations.dataUpdatedAt));
  const view = productSyncView(liveIntegration(integrations.data?.data ?? [], product), now);
  // A refusal belongs to the state it was given in: once the server state moves on, the real state speaks
  // A refusal is shown only while the state it was given in still holds, including a wait that has ended
  const stateKey = `${view?.state ?? ''}|${view?.lastSuccessAt ?? ''}|${view?.blocked ?? ''}`;
  const refusal = refused?.stateKey === stateKey ? refused.reason : null;
  const pending = view?.state === 'pending';

  useEffect(() => {
    const timer = setInterval(() => setTick(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // A sync that was under way has ended: the screens' numbers may have changed
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) {
      void queryClient.invalidateQueries({ queryKey: projectKey(scope.workspaceId, scope.projectId) });
    }
    wasPending.current = pending;
  }, [pending, queryClient, scope.workspaceId, scope.projectId]);

  const ask = useMutation({
    ...SYNC_NOW,
    onMutate: () => setRefused(null),
    onError: (error) => setRefused({ reason: syncRefusal(error), stateKey }),
    // A refusal says the cache is out of date (a sync is pending, a cooldown or a reauth is in force): read it again
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: [...projectKey(scope.workspaceId, scope.projectId), 'integrations'] }),
  });

  if (view === null) return null;
  const name = t(`product.${product}`);
  // A server clock a little ahead of the browser's must not turn "just now" into a date
  const relative =
    view.lastSuccessAt === null
      ? null
      : formatRelative(new Date(Math.min(Date.parse(view.lastSuccessAt), now.getTime())), timeZone, now);
  const busy = pending || ask.isPending;
  let note: string | null = null;
  if (refusal !== null) note = t(`refused.${REFUSED_KEY[refusal]}`);
  else if (view.state === 'stalled') note = t('stalled');
  else if (view.state === 'failed') note = t('failed');
  let detail = t('never');
  if (relative !== null) {
    if (view.dataThrough === null) detail = t('tooltipNoData', { product: name, relative });
    else if (view.freshThrough === null)
      detail = t('tooltip', { product: name, relative, through: formatBusinessDate(view.dataThrough) });
    else
      detail = t('tooltipFresh', {
        product: name,
        relative,
        through: formatBusinessDate(view.dataThrough),
        fresh: formatBusinessDate(view.freshThrough),
      });
  }
  return {
    text: relative === null ? t('never') : t('synced', { relative }),
    detail,
    syncedAt: view.lastSuccessAt,
    label: t('syncNow'),
    accessibleLabel: t('syncNowFor', { product: name }),
    busyLabel: t('syncing'),
    iconLabel: t('syncIcon', { product: name }),
    iconTooltip:
      relative === null ? t('syncIconNever', { product: name }) : t('syncIconTooltip', { product: name, relative }),
    busy,
    waitReason: view.blocked === null || busy ? null : t(`wait.${WAIT_KEY[view.blocked]}`),
    note,
    onSync: maySync
      ? () =>
          ask.mutate({
            params: {
              path: {
                workspace_id: scope.workspaceId,
                project_id: scope.projectId,
                integration_id: view.integrationId,
              },
            },
          })
      : undefined,
  };
}
