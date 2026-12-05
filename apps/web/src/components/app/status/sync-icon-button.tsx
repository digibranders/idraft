'use client';

import { RefreshCw } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import type { SyncStatusView } from '@/lib/integrations/sync-model';

/**
 * The icon-only form of `SyncStatus` for the top bar: one button, with the product and the last sync time in
 * its tooltip. It behaves as `SyncStatus` does: busy, a wait that leaves the button focusable and says why in
 * the tooltip, and a polite status for what happened. Nothing renders without a way to sync.
 */
export function SyncIconButton({
  iconLabel,
  iconTooltip,
  busyLabel,
  busy,
  waitReason,
  note,
  onSync,
}: SyncStatusView): ReactElement | null {
  if (onSync === undefined) return null;
  const waiting = waitReason !== null && !busy;
  return (
    <>
      <Tooltip content={iconTooltip} detail={waiting ? (waitReason ?? undefined) : (note ?? undefined)} side="bottom">
        <Button
          variant="ghost"
          size="icon"
          icon={RefreshCw}
          disabled={busy || waiting}
          focusableWhenDisabled
          loading={busy}
          aria-label={busy ? busyLabel : iconLabel}
          onClick={onSync}
        />
      </Tooltip>
      <span role="status" className="sr-only">
        {note}
      </span>
    </>
  );
}
