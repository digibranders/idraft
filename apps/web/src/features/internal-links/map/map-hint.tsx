'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactElement } from 'react';

/** The hint stays this long if nobody presses the canvas. */
const HINT_MS = 12_000;

/** Said once while the tab lives: the first open of the map shows it, a later open does not. */
let hintSeen = false;

/** Tests start from a tab that has not shown the hint yet. */
export function resetMapHint(): void {
  hintSeen = false;
}

/**
 * The one-time hint pill on first open: what to do first. It goes on the first press on the canvas (`dismissed`) or
 * after twelve seconds.
 */
export function MapHint({
  dismissed,
  panelOpen = false,
}: {
  dismissed: boolean;
  panelOpen?: boolean;
}): ReactElement | null {
  const t = useTranslations('internalLinks.map');
  // Decided once, when the map first mounts: the pill is for the first open only
  const [shown, setShown] = useState(() => !hintSeen);
  useEffect(() => {
    hintSeen = true;
  }, []);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = window.setTimeout(() => setShown(false), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  // While the panel is open it takes the right side of the canvas: the hint would run under it, and a page is chosen anyway
  if (!shown || dismissed || panelOpen) return null;
  return (
    <p
      role="note"
      className="pointer-events-none absolute top-14 left-1/2 z-(--z-pinned-cell) -translate-x-1/2 rounded-md border border-border bg-surface-elevated px-3 py-1.5 text-center type-meta text-foreground-secondary shadow-popover"
      style={{ maxWidth: 'calc(100% - 1.5rem)' }}
    >
      {t('hint')}
    </p>
  );
}
