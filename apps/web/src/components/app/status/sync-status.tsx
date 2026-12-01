'use client';

import { RefreshCw } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import type { SyncStatusView } from '@/lib/integrations/sync-model';

/** The words and the action, made by `useProductSync` (the type lives in `lib`, which the hook may import). */
export type SyncStatusProps = SyncStatusView;

/**
 * When a product's numbers were last synced, with a way to sync them now (spec 2026-12-01, D10). One line of
 * meta text and one small secondary button, for a page header or a card's header. Presentational: every word
 * is a prop. A press that must wait leaves the button focusable and says why in its tooltip, as Check now does.
 */
export function SyncStatus({
  text,
  detail,
  syncedAt,
  label,
  accessibleLabel,
  busyLabel,
  busy,
  waitReason,
  note,
  onSync,
}: SyncStatusProps): ReactElement {
  const waiting = waitReason !== null && !busy;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
      <Tooltip content={detail}>
        <button type="button" className="cursor-default rounded-sm type-meta focus-visible:focus-ring">
          {syncedAt === null ? text : <time dateTime={syncedAt}>{text}</time>}
        </button>
      </Tooltip>
      {onSync === undefined ? null : (
        <Tooltip content={waitReason ?? ''} disabled={!waiting}>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            disabled={busy || waiting}
            focusableWhenDisabled
            loading={busy}
            aria-label={busy ? busyLabel : accessibleLabel}
            onClick={onSync}
          >
            {busy ? busyLabel : label}
          </Button>
        </Tooltip>
      )}
      <span role="status" className="type-meta text-foreground-tertiary">
        {note}
      </span>
    </span>
  );
}
