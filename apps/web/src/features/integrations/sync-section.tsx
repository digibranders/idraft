'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { MetricStrip, type MetricStripItem } from '@/components/app/metric/metric-strip';
import { EmptyState } from '@/components/app/status/empty-state';
import { SyncStatus } from '@/components/app/status/sync-status';
import { useProductSync } from '@/lib/integrations/use-product-sync';
import type { SyncProduct } from '@/lib/integrations/sync-model';
import type { IntegrationScope } from '@/lib/integrations/queries';
import type { Integration } from '@/lib/api/types';
import { formatBusinessDate, formatInteger, formatRelative, formatTableDateTime } from '@/lib/format';

type Translate = ReturnType<typeof useTranslations<'integrations.sync'>>;

const PENDING = { kind: 'pending' } as const;

/**
 * The cells of one product's strip, from what the API says about its property. Search Console reads its pull
 * (coverage and rows stored); GA4 has no stored window, so it says the day its data reaches.
 */
export function syncStripItems(
  product: SyncProduct,
  integration: Integration,
  t: Translate,
  timeZone: string,
): MetricStripItem[] {
  const { sync, refresh, last_success_at: lastSuccess } = integration;
  const nextSync = refresh?.next_sync_at ?? sync?.next_sync_at ?? null;
  const lastSyncItem: MetricStripItem =
    lastSuccess === null
      ? { id: 'lastSync', label: t('lastSync'), value: t('never'), unknown: PENDING }
      : { id: 'lastSync', label: t('lastSync'), value: formatRelative(lastSuccess, timeZone) };
  const nextItem: MetricStripItem =
    nextSync === null
      ? { id: 'next', label: t('next'), value: t('notScheduled'), unknown: PENDING }
      : { id: 'next', label: t('next'), value: formatTableDateTime(nextSync, timeZone) };

  if (product === 'ga4') {
    const through = refresh?.data_through ?? null;
    const coverage: MetricStripItem =
      through === null
        ? { id: 'coverage', label: t('coverage'), value: t('notStarted'), unknown: PENDING }
        : { id: 'coverage', label: t('coverage'), value: `${t('dataThrough')} ${formatBusinessDate(through)}` };
    return [lastSyncItem, coverage, nextItem];
  }

  const from = sync?.covered_from ?? null;
  const to = sync?.window_end ?? null;
  const covered = sync !== null && sync.phase !== 'pending' && from !== null && to !== null;
  const coverage: MetricStripItem = covered
    ? {
        id: 'coverage',
        label: t('coverage'),
        value: t('coverageRange', { from: formatBusinessDate(from), to: formatBusinessDate(to) }),
        context: sync.phase === 'backfilling' ? t('backfilling') : null,
      }
    : { id: 'coverage', label: t('coverage'), value: t('notStarted'), unknown: PENDING };
  const stored = sync?.rows_stored ?? 0;
  const rows: MetricStripItem =
    stored > 0
      ? { id: 'rows', label: t('rows'), value: formatInteger(stored) }
      : { id: 'rows', label: t('rows'), value: t('none'), unknown: PENDING };
  return [lastSyncItem, coverage, rows, nextItem];
}

interface ProductSyncProps {
  scope: IntegrationScope;
  product: SyncProduct;
  integration: Integration;
  timeZone: string;
}

/** One product's strip with its Sync now control beside it (below it on a narrow screen), and the retry time of a failed sync. */
function ProductSync({ scope, product, integration, timeZone }: ProductSyncProps): ReactElement {
  const t = useTranslations('integrations.sync');
  const sync = useProductSync(scope, product, timeZone);
  const retryAfter = integration.refresh?.state === 'failed' ? integration.refresh.retry_after : null;
  const groups = [{ id: 'sync', items: syncStripItems(product, integration, t, timeZone) }];
  return (
    <div className="flex flex-col gap-2">
      <div className="@container flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <MetricStrip
            size="md"
            label={t(product === 'gsc' ? 'stripLabel' : 'ga4StripLabel')}
            groups={groups}
            status="ready"
          />
        </div>
        {sync === null ? null : (
          <div className="shrink-0">
            <SyncStatus {...sync} />
          </div>
        )}
      </div>
      {retryAfter === null ? null : (
        <p className="type-meta">{t('retryAt', { time: formatTableDateTime(retryAfter, timeZone) })}</p>
      )}
    </div>
  );
}

export interface SyncSectionProps {
  scope: IntegrationScope;
  timeZone: string;
  gsc: Integration | null;
  ga4: Integration | null;
}

/**
 * Sync status of each product that has a property (24-page-templates.md section 9.12): one strip per product that
 * reads the progress of its pull, with a Sync now control beside it. The history section stays only for a Search
 * Console property that has never synced, to say why it is empty; there is no history list yet.
 */
export function SyncSection({ scope, timeZone, gsc, ga4 }: SyncSectionProps): ReactElement {
  const t = useTranslations('integrations.sync');
  const neverSynced = gsc === null || gsc.last_success_at === null;
  return (
    <>
      {gsc === null ? null : <ProductSync scope={scope} product="gsc" integration={gsc} timeZone={timeZone} />}
      {ga4 === null ? null : <ProductSync scope={scope} product="ga4" integration={ga4} timeZone={timeZone} />}
      {neverSynced ? (
        <section aria-labelledby="gsc-sync-history-title" className="rounded-lg border border-border bg-surface">
          <h2 id="gsc-sync-history-title" className="px-5 pt-4 type-section-title">
            {t('historyTitle')}
          </h2>
          <EmptyState
            variant="inline"
            headingLevel={3}
            title={t('emptyTitle')}
            reason={gsc === null ? t('emptyBeforeProperty') : t('emptyAfterProperty')}
          />
        </section>
      ) : null}
    </>
  );
}
