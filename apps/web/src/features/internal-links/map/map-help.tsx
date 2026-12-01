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

/** The key of a tree view (Diagram, 3D, Tree). */
const TREE_LINES = [
  ['helpDotTitle', 'helpTreeDot'],
  ['helpAddressTitle', 'helpAddress'],
  ['helpLinkPathTitle', 'helpLinkPath'],
  ['helpPointTitle', 'helpPoint'],
  ['helpClickTitle', 'helpClick'],
  ['helpMenuTitle', 'helpMenu'],
  ['helpFoldTitle', 'helpFold'],
  ['helpScrollTitle', 'helpTreeScroll'],
  ['helpFindTitle', 'helpFind'],
  ['helpNotDrawnTitle', 'helpNotDrawn'],
  ['helpKeysTitle', 'helpTreeKeys'],
] as const;

/**
 * How to read the map. It sits inside the canvas, above the foot of the canvas: a popover from a button at the foot of the
 * page falls off the screen.
 */
export function MapHelp({ id, tree = false }: { id: string; tree?: boolean }): ReactElement {
  const t = useTranslations('internalLinks.map');
  const lines = tree ? TREE_LINES : LINES;
  return (
    <div
      id={id}
      className="absolute left-3 z-(--z-pinned-cell) flex flex-col gap-2 overflow-hidden rounded-lg border border-border bg-surface-elevated p-3 shadow-popover"
      // Above the foot of the canvas, which holds the legend and the view controls; it may cover the row of problem chips,
      // the key being the one thing open
      style={{ bottom: '5.25rem', width: 'calc(100% - 1.5rem)', maxWidth: '64rem', maxHeight: 'calc(100% - 5.25rem)' }}
    >
      <h3 className="type-subsection-title text-foreground">{t('help')}</h3>
      {/* The lines scroll on a short canvas: the region takes the keyboard while they overflow */}
      <ScrollArea maxHeight="fill" label={t('help')} className="min-h-0 flex-1">
        {/* As many columns as the box is wide enough for (four on a laptop), so all fifteen lines fit without scrolling */}
        <dl
          className="grid gap-x-6 gap-y-1.5 pr-3"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(12.5rem, 1fr))' }}
        >
          {lines.map(([title, text]) => (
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
