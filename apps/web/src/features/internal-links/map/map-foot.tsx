'use client';

import { CircleHelp, History, Maximize2, Network, SunMoon, Waypoints, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { MapSwatch } from './map-swatch';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Tooltip } from '@/components/ui/tooltip';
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
  /** Dashed lines from the middle of a group to its pages. */
  spokes: boolean;
  onSpokes: () => void;
  /** Every page link, faint, instead of the ribbons alone. */
  allLinks: boolean;
  onAllLinks: () => void;
  /** The canvas is a night canvas; off, it follows the theme of the page. */
  night: boolean;
  onNight: () => void;
  /** The changes overlay (plan 13, P6): on or off, and the line that says what it is doing. */
  changes: boolean;
  changesNote: string;
  onChanges: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  helpOpen: boolean;
  /** The id of the key, which the button points at while it is open. */
  helpId: string;
  onToggleHelp: () => void;
}

/**
 * The foot of the canvas (plan 14, R7): one row with the view controls and the legend, which is also the switch of
 * each group. It stands on the canvas, so the map has the whole height of the panel.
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
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <IconButton icon={Network} label={t('groupLines')} aria-pressed={props.spokes} onClick={props.onSpokes} />
        <IconButton icon={Waypoints} label={t('allLinks')} aria-pressed={props.allLinks} onClick={props.onAllLinks} />
        <IconButton icon={SunMoon} label={t('nightCanvas')} aria-pressed={props.night} onClick={props.onNight} />
        <Tooltip content={t('changesHint')} purpose="label">
          <Button variant="secondary" size="sm" aria-pressed={props.changes} onClick={props.onChanges}>
            <Icon icon={History} size="sm" className="text-foreground-tertiary" />
            {t('changesLabel')}
          </Button>
        </Tooltip>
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
                  'aria-pressed:border-border aria-pressed:bg-surface',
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
