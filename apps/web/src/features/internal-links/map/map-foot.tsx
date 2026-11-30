'use client';

import { CircleHelp, Maximize2, Network, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { MapSwatch } from './map-swatch';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Tooltip } from '@/components/ui/tooltip';
import { formatInteger } from '@/lib/format';
import type { MapColourGroup, MapColourMode } from '@/lib/internal-links/map-graph';
import { cn } from '@/lib/utils';

export interface MapFootProps {
  mode: MapColourMode;
  groups: readonly MapColourGroup[];
  /** Keys of the groups switched off. */
  hidden: ReadonlySet<string>;
  /** The name of a tier group: its code and name, or Untiered. */
  tierName: (group: MapColourGroup) => string;
  onToggle: (key: string) => void;
  /** The count line and the long sentence it stands for. */
  count: string;
  sentence: string;
  /** Dashed lines from the middle of a group to its pages (C5). */
  spokes: boolean;
  onSpokes: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  helpOpen: boolean;
  /** The id of the help panel, which the button points at while it is open. */
  helpId: string;
  onToggleHelp: () => void;
}

/**
 * The foot of the canvas (plan 12, C8 and C11): the legend, which is also the switch of each group, and the view
 * controls with the count line. It stands on the canvas, so the map has the whole height of the panel.
 */
export function MapFoot(props: MapFootProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const controls = useTranslations('linkCanvas.controls');
  const name = (group: MapColourGroup): string => {
    if (props.mode === 'tier') return props.tierName(group);
    if (group.key === 'home') return t('sectionHome');
    if (group.key === 'top') return t('sectionTop');
    if (group.key === 'other') return t('sectionOther');
    return group.key;
  };
  return (
    <div className="absolute inset-x-3 bottom-3 flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div
          role="group"
          aria-label={t(props.mode === 'tier' ? 'tiersShown' : 'sectionsShown')}
          className="flex flex-wrap gap-1"
        >
          {props.groups.map((group) => {
            const off = props.hidden.has(group.key);
            return (
              <Button
                key={group.key}
                variant="secondary"
                size="sm"
                aria-pressed={!off}
                onClick={() => props.onToggle(group.key)}
                // A group on is a plain chip, not a selected one: only a group off looks different
                className={cn(
                  'aria-pressed:border-border aria-pressed:bg-surface',
                  off && 'bg-surface-subtle text-foreground-tertiary',
                )}
              >
                <MapSwatch colour={group.colour} off={off} />
                {name(group)}
                <span className="num type-meta text-foreground-tertiary">{formatInteger(group.count)}</span>
              </Button>
            );
          })}
        </div>
        <span className="type-meta text-foreground-tertiary">{t('sizeNote')}</span>
      </div>
      <div
        role="group"
        aria-label={t('viewLabel')}
        className="flex items-center gap-1 rounded-md border border-border bg-surface p-1 shadow-popover"
      >
        <IconButton icon={ZoomOut} label={controls('zoomOut')} onClick={props.onZoomOut} />
        <IconButton icon={ZoomIn} label={controls('zoomIn')} onClick={props.onZoomIn} />
        <IconButton icon={Maximize2} label={controls('fit')} onClick={props.onFit} />
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <IconButton icon={Network} label={t('groupLines')} aria-pressed={props.spokes} onClick={props.onSpokes} />
        <IconButton
          icon={CircleHelp}
          label={t('help')}
          aria-expanded={props.helpOpen}
          aria-controls={props.helpOpen ? props.helpId : undefined}
          onClick={props.onToggleHelp}
        />
        {/* The sentence is also the label of the canvas, so the tooltip is for the pointer only */}
        <Tooltip content={props.sentence} purpose="label">
          <span className="px-2 type-meta whitespace-nowrap text-foreground-secondary">{props.count}</span>
        </Tooltip>
      </div>
    </div>
  );
}
