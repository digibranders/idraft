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
  type SyncProduct,
  type SyncRefusal,
  type SyncStatusView,
} from './sync-model';
import { projectKey } from '@/lib/api/keys';
import { formatBusinessDate, formatRelative } from '@/lib/format';
import { useCan } from '@/lib/permissions/context';

/** The relative time is read again every minute, as `FreshnessIndicator` does. */
const TICK_MS = 60_000;

/**
 * Everything `SyncStatus` shows for one product of one project: the properties are read, read again every few
 * seconds while a sync a person asked for is under way, and when it ends every query of the project reads again.
 * Null when the project has no live property of the product, so the caller draws nothing.
 */
export function useProductSync(scope: IntegrationScope, product: SyncProduct, timeZone: string): SyncStatusView | null {
  const t = useTranslations('sync');
  const queryClient = useQueryClient();
  const maySync = useCan('runs:trigger');
  const [now, setNow] = useState(() => new Date());
  const [refusal, setRefusal] = useState<SyncRefusal | null>(null);

  const integrations = useQuery({
    ...integrationsQuery(scope),
    refetchInterval: (query) => {
      const rows = query.state.data?.data ?? [];
      return liveIntegration(rows, product)?.refresh?.state === 'pending' ? SYNC_POLL_MS : false;
    },
  });
  const view = productSyncView(liveIntegration(integrations.data?.data ?? [], product), now);
  const pending = view?.state === 'pending';

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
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
    onMutate: () => setRefusal(null),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [...projectKey(scope.workspaceId, scope.projectId), 'integrations'] }),
    onError: (error) => setRefusal(syncRefusal(error)),
  });

  if (view === null) return null;
  const name = t(`product.${product}`);
  const relative = view.lastSuccessAt === null ? null : formatRelative(view.lastSuccessAt, timeZone, now);
  const busy = pending || ask.isPending;
  let note: string | null = null;
  if (refusal !== null) note = t(`refused.${refusal}`);
  else if (view.state === 'stalled') note = t('stalled');
  else if (view.state === 'failed') note = t('failed');
  let detail = t('never');
  if (relative !== null) {
    detail =
      view.dataThrough === null
        ? t('tooltipNoData', { product: name, relative })
        : t('tooltip', { product: name, relative, through: formatBusinessDate(view.dataThrough) });
  }
  return {
    text: relative === null ? t('never') : t('synced', { relative }),
    detail,
    syncedAt: view.lastSuccessAt,
    label: t('syncNow'),
    accessibleLabel: t('syncNowFor', { product: name }),
    busyLabel: t('syncing'),
    busy,
    waitReason: view.blocked === null || busy ? null : t(`wait.${view.blocked}`),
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
