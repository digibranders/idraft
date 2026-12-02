'use client';

import { CircleHelp, Download, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { MapSwatch } from './map-swatch';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { formatInteger } from '@/lib/format';
import type { MapColourGroup, MapColourMode } from '@/lib/internal-links/map-graph';
import { cn } from '@/lib/utils';
import { MAP_PANEL } from '@/components/app/link-map/map-room';

export interface MapFootProps {
  mode: MapColourMode;
  groups: readonly MapColourGroup[];
  /** Keys of the groups switched off. */
  hidden: ReadonlySet<string>;
  /** The name of a group: a tier with its code, or a section. */
  groupName: (group: MapColourGroup) => string;
  onToggle: (key: string) => void;
  /** A page panel (or the list of a problem) is open on the right: the foot stands left of it, without its legend. */
  panelOpen: boolean;
  /** The changes overlay (plan 13, P6): the line that says what it is doing; empty while it is off. */
  changesNote: string;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  onSave: () => void;
  helpOpen: boolean;
  /** The id of the key, which the button points at while it is open. */
  helpId: string;
  onToggleHelp: () => void;
}

/**
 * The foot of the Hubs canvas (plan 14, R7): one row with the zoom, the key and the legend, which is also the
 * switch of each group. It stands on the canvas, so the map has the whole height of the panel. What changes the
 * drawing (group lines, page links, the night canvas, the changes) is in Settings.
 */
export function MapFoot(props: MapFootProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const controls = useTranslations('linkCanvas.controls');
  return (
    <div
      className="absolute bottom-3 left-3 flex flex-wrap items-center gap-2"
      style={{ maxWidth: props.panelOpen ? `calc(100% - ${String(MAP_PANEL)}px - 1.5rem)` : 'calc(100% - 1.5rem)' }}
    >
      <div
        role="group"
        aria-label={t('viewLabel')}
        className="flex items-center gap-1 rounded-md border border-border bg-surface-elevated p-1 shadow-popover"
      >
        <IconButton icon={ZoomOut} label={controls('zoomOut')} onClick={props.onZoomOut} />
        <IconButton icon={ZoomIn} label={controls('zoomIn')} onClick={props.onZoomIn} />
        <IconButton icon={Maximize2} label={controls('fit')} onClick={props.onFit} />
        <IconButton icon={Download} label={t('saveImage')} onClick={props.onSave} />
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <IconButton
          icon={CircleHelp}
          label={t('help')}
          aria-expanded={props.helpOpen}
          aria-controls={props.helpOpen ? props.helpId : undefined}
          onClick={props.onToggleHelp}
        />
      </div>
      {props.panelOpen ? null : (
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
                  'h-6 gap-1.5 px-1.5 aria-pressed:border-border aria-pressed:bg-surface',
                  off && 'bg-surface-subtle text-foreground-tertiary',
                )}
              >
                <MapSwatch colour={group.colour} off={off} />
                {props.groupName(group)}
                <span className="num type-meta text-foreground-tertiary">{formatInteger(group.count)}</span>
              </Button>
            );
          })}
        </div>
      )}
      {props.changesNote === '' ? null : (
        <span role="status" className="type-meta text-foreground-secondary">
          {props.changesNote}
        </span>
      )}
    </div>
  );
}
