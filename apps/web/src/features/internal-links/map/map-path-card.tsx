'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactElement } from 'react';

import { Button } from '@/components/ui/button';

export interface MapPathCardProps {
  /** The address of the first page. */
  from: string;
  /** The pages of the path with their addresses, first to last; null while the second page is still to be chosen. */
  steps: readonly { id: string; path: string }[] | null;
  /** The second page has been chosen and no run of links leads to it. */
  none: boolean;
  /** The address of the second page, once chosen. */
  to: string | null;
  /** The links followed, as the toolbar sets them. */
  kind: string;
  onClear: () => void;
}

/**
 * The card of the path view (plan 13, P5): the first page, then either the way to choose the second, or the clicks
 * and the pages of the shortest path, or the plain statement that none exists.
 */
export function MapPathCard({ from, steps, none, to, kind, onClear }: MapPathCardProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  // The button that opened the path is gone with the page card: focus lands here, on the way out of it
  const clear = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    clear.current?.focus();
  }, []);
  return (
    <aside
      aria-label={t('pathCard')}
      className="absolute top-3 left-3 flex w-72 flex-col gap-3 rounded-lg border border-border bg-surface-elevated p-3 shadow-popover"
      style={{ maxWidth: 'calc(100% - 1.5rem)' }}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 type-body-strong wrap-anywhere text-foreground">{t('pathStart', { from })}</p>
      </div>
      {steps === null && !none ? <p className="type-meta text-foreground-secondary">{t('pathChoose')}</p> : null}
      {none && to !== null ? (
        <p role="status" className="type-meta text-foreground-secondary">
          {to === from ? t('pathSame', { from }) : t('pathNone', { kind, from, to })}
        </p>
      ) : null}
      {steps !== null && to !== null ? (
        <>
          <p role="status" className="type-body-strong text-foreground">
            {t('pathClicks', { count: steps.length - 1, from, to })}
          </p>
          <ol className="flex list-decimal flex-col gap-1 pl-5 type-meta text-foreground-secondary">
            {steps.map((step) => (
              <li key={step.id} className="wrap-anywhere">
                {step.path}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <div>
        <Button ref={clear} variant="secondary" size="sm" onClick={onClear}>
          {t('pathClear')}
        </Button>
      </div>
    </aside>
  );
}
