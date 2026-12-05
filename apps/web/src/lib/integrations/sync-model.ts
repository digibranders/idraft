import { isApiProblem } from '@/lib/api/problem';
import type { Integration } from '@/lib/api/types';

/**
 * What one product's Sync now control needs from the project's properties (spec 2026-12-01, D8 to D10). Pure: the
 * instant is passed in.
 */

export type SyncProduct = 'gsc' | 'ga4';

/** How often the properties are read again while a sync a person asked for is under way. */
export const SYNC_POLL_MS = 5000;

/**
 * Everything the `SyncStatus` control draws, in words. It is declared here because `lib` may not import from
 * `components` (the lint boundaries): the control takes this as its props, and `useProductSync` makes it.
 */
export interface SyncStatusView {
  /** "Synced 2h ago", or "Not synced yet". */
  text: string;
  /** The tooltip of the text: the product, the relative time and the day the data reaches. */
  detail: string;
  /** The instant behind `text`, for `<time>`; null when never synced. */
  syncedAt: string | null;
  /** The button's words ("Sync now") and its accessible name ("Sync Search Console now"). */
  label: string;
  accessibleLabel: string;
  /** Words while a sync is under way ("Syncing"). */
  busyLabel: string;
  /** The icon-only form's name ("Sync Search Console") and its tooltip, which adds when it last synced. */
  iconLabel: string;
  iconTooltip: string;
  busy: boolean;
  /** Why a press must wait; the button is disabled and says so in its tooltip. */
  waitReason: string | null;
  /** What happened to the last press or the last sync, announced politely. */
  note: string | null;
  /** Absent for a person who may not start a sync: the time is shown and no button. */
  onSync?: (() => void) | undefined;
}

export interface ProductSyncView {
  integrationId: string;
  state: 'idle' | 'pending' | 'stalled' | 'failed' | 'importing';
  /** The end of the last sync that stored its numbers. */
  lastSuccessAt: string | null;
  /** The last day the stored numbers reach. */
  dataThrough: string | null;
  /** The newest day Google may still change, after `dataThrough`; null when there is none. */
  freshThrough: string | null;
  nextSyncAt: string | null;
  cooldownUntil: string | null;
  /** Why a press must wait, or null when it can go ahead. */
  blocked: 'pending' | 'importing' | 'cooldown' | 'needs_attention' | null;
}

/** The property of `kind` that is not switched off. A project has one at most. */
export const liveIntegration = (integrations: readonly Integration[], kind: SyncProduct): Integration | null =>
  integrations.find((integration) => integration.kind === kind && integration.status !== 'disabled') ?? null;

export function productSyncView(integration: Integration | null, now: Date): ProductSyncView | null {
  // `refresh` is null for a kind that has no sync, and missing from an API older than this build
  if (integration === null || integration.refresh == null) return null;
  const { refresh } = integration;
  const cooling = refresh.cooldown_until !== null && new Date(refresh.cooldown_until) > now;
  const healthy = integration.status === 'active' && integration.connection_status === 'active';
  let blocked: ProductSyncView['blocked'] = null;
  if (!healthy) blocked = 'needs_attention';
  else if (refresh.state === 'pending') blocked = 'pending';
  else if (refresh.state === 'importing') blocked = 'importing';
  else if (cooling) blocked = 'cooldown';
  return {
    integrationId: integration.integration_id,
    state: refresh.state,
    lastSuccessAt: integration.last_success_at,
    dataThrough: refresh.data_through,
    freshThrough: refresh.fresh_through,
    nextSyncAt: refresh.next_sync_at,
    cooldownUntil: cooling ? refresh.cooldown_until : null,
    blocked,
  };
}

export type SyncRefusal =
  'pending' | 'cooldown' | 'disabled' | 'reauth_required' | 'property_error' | 'project_paused' | 'unknown';

const UNAVAILABLE: readonly SyncRefusal[] = ['disabled', 'reauth_required', 'property_error', 'project_paused'];

/** Why the API refused a press, from what the call failed with. */
export function syncRefusal(error: unknown): SyncRefusal {
  if (isApiProblem(error, 'sync_pending')) return 'pending';
  if (isApiProblem(error, 'sync_cooldown')) return 'cooldown';
  if (isApiProblem(error, 'sync_unavailable')) {
    const reason = error.string('reason');
    return UNAVAILABLE.find((known) => known === reason) ?? 'unknown';
  }
  return 'unknown';
}
