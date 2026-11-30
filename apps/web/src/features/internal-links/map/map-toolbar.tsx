'use client';

import { ChevronDown, Maximize, Minimize } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { MapSearchBox } from './map-search-box';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Menu } from '@/components/ui/menu';
import { MAP_LENSES, type MapLens } from '@/lib/internal-links/map-focus';
import type { MapColourMode, MapNode } from '@/lib/internal-links/map-graph';

const LENS_KEY = {
  none: 'lensNone',
  topIn: 'lensTopIn',
  isolated: 'lensIsolated',
  starved: 'lensStarved',
  noIn: 'lensNoIn',
  deadEnd: 'lensDeadEnd',
  sitewide: 'lensSitewide',
} as const satisfies Record<MapLens, string>;

export interface MapToolbarProps {
  /** The search in the address; the box keeps its own text while it is typed. */
  query: string;
  nodes: readonly MapNode[];
  host: string;
  /** The count and what a dot means: the tooltip of the search box. */
  tip: string;
  /** "2 of 15 pages" while a search is lit, said to a screen reader only. */
  found: string;
  includeAuto: boolean;
  colour: MapColourMode;
  lens: MapLens;
  maximised: boolean;
  onQuery: (value: string) => void;
  /** A page chosen in the search list, or Enter on an exact address. */
  onPick: (id: string, path: string) => void;
  /** Enter in the search box with no page to choose. */
  onEnter: () => void;
  onIncludeAuto: (on: boolean) => void;
  onColour: (mode: MapColourMode) => void;
  onLens: (lens: MapLens) => void;
  onToggleFull: () => void;
}

interface ChoiceMenuProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** One chip that opens a list of single choices, as the scope chip of every tab does. */
function ChoiceMenu<T extends string>({ label, value, options, onChange }: ChoiceMenuProps<T>): ReactElement {
  const t = useTranslations('internalLinks.map');
  const current = options.find((option) => option.value === value)?.label ?? '';
  return (
    <Menu
      trigger={
        <Button variant="secondary" size="sm" aria-label={t('menuName', { label, value: current })}>
          <span className="text-foreground-secondary">{t('chipLabel', { label })}</span>
          {current}
          <Icon icon={ChevronDown} size="sm" className="text-foreground-tertiary" />
        </Button>
      }
      items={options.map((option) => ({
        id: option.value,
        kind: 'radio' as const,
        label: option.label,
        checked: option.value === value,
        closeOnClick: true,
        onSelect: () => onChange(option.value),
      }))}
    />
  );
}

/** One row: the search box, three choices and Full screen (plan 14, R7). The count is the search box's tooltip. */
export function MapToolbar(props: MapToolbarProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  return (
    <div className="flex items-center gap-x-3 border-b border-border-subtle px-3 py-2">
      <MapSearchBox
        query={props.query}
        nodes={props.nodes}
        host={props.host}
        tip={props.tip}
        found={props.found}
        onQuery={props.onQuery}
        onPick={props.onPick}
        onEnter={props.onEnter}
      />
      <div className="ml-auto flex items-center gap-x-3">
        <ChoiceMenu
          label={t('links')}
          value={props.includeAuto ? 'auto' : 'editorial'}
          options={[
            { value: 'editorial', label: t('linksEditorial') },
            { value: 'auto', label: t('linksAuto') },
          ]}
          onChange={(value) => props.onIncludeAuto(value === 'auto')}
        />
        <ChoiceMenu
          label={t('colour')}
          value={props.colour}
          options={[
            { value: 'tier', label: t('colourTier') },
            { value: 'section', label: t('colourSection') },
          ]}
          onChange={props.onColour}
        />
        <ChoiceMenu
          label={t('highlight')}
          value={props.lens}
          options={MAP_LENSES.map((lens) => ({ value: lens, label: t(LENS_KEY[lens]) }))}
          onChange={props.onLens}
        />
        <Button variant="secondary" size="sm" onClick={props.onToggleFull}>
          <Icon icon={props.maximised ? Minimize : Maximize} size="sm" className="text-foreground-tertiary" />
          {t(props.maximised ? 'leaveFullScreen' : 'fullScreen')}
        </Button>
      </div>
    </div>
  );
}
