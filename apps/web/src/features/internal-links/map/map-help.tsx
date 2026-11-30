'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { ScrollArea } from '@/components/ui/scroll-area';

const LINES = [
  ['helpGroupTitle', 'helpGroup'],
  ['helpDotTitle', 'helpDot'],
  ['helpSpokesTitle', 'helpSpokes'],
  ['helpArrowTitle', 'helpArrow'],
  ['helpRibbonTitle', 'helpRibbon'],
  ['helpChipsTitle', 'helpChips'],
  ['helpNightTitle', 'helpNight'],
  ['helpNotDrawnTitle', 'helpNotDrawn'],
  ['helpFindTitle', 'helpFind'],
  ['helpClickTitle', 'helpClick'],
  ['helpScrollTitle', 'helpScroll'],
  ['helpDragTitle', 'helpDrag'],
  ['helpPathTitle', 'helpPath'],
  ['helpChangesTitle', 'helpChanges'],
  ['helpKeysTitle', 'helpKeys'],
] as const;

/**
 * How to read the map. It sits inside the canvas, above the foot of the canvas: a popover from a button at the foot of the
 * page falls off the screen.
 */
export function MapHelp({ id }: { id: string }): ReactElement {
  const t = useTranslations('internalLinks.map');
  return (
    <div
      id={id}
      className="absolute left-3 flex flex-col gap-2 overflow-hidden rounded-lg border border-border bg-surface-elevated p-3 shadow-popover"
      // Above the foot of the canvas, which holds the legend and the view controls
      style={{ bottom: '4.25rem', width: '44rem', maxWidth: 'calc(100% - 1.5rem)', maxHeight: 'calc(100% - 5.5rem)' }}
    >
      <h3 className="type-subsection-title text-foreground">{t('help')}</h3>
      {/* The lines scroll on a short canvas: the region takes the keyboard while they overflow */}
      <ScrollArea maxHeight="popover" label={t('help')} className="flex-1">
        {/* Two columns on a wide canvas, so all fifteen lines fit without scrolling on a laptop */}
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
          {LINES.map(([title, text]) => (
            <div key={title} className="flex flex-col gap-0.5">
              <dt className="type-body-strong text-foreground">{t(title)}</dt>
              <dd className="type-meta text-foreground-secondary">{t(text)}</dd>
            </div>
          ))}
        </dl>
      </ScrollArea>
    </div>
  );
}
