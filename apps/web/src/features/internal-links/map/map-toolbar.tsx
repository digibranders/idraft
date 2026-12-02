'use client';

import { ChevronDown, Maximize, Minimize } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import { MapSearchBox } from './map-search-box';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Menu } from '@/components/ui/menu';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { MAP_VIEWS, type MapTreeId, type MapViewId } from '@/lib/internal-links/graph-view';
import { MAP_LENSES, type MapLens } from '@/lib/internal-links/map-focus';
import type { MapNode } from '@/lib/internal-links/map-graph';

const LENS_KEY = {
  none: 'lensNone',
  topIn: 'lensTopIn',
  isolated: 'lensIsolated',
  starved: 'lensStarved',
  noIn: 'lensNoIn',
  deadEnd: 'lensDeadEnd',
  sitewide: 'lensSitewide',
} as const satisfies Record<MapLens, string>;

const VIEW_KEY = {
  diagram: 'viewDiagram',
  '3d': 'view3d',
  tree: 'viewTree',
  hubs: 'viewHubs',
  paths: 'viewPaths',
} as const satisfies Record<MapViewId, string>;

export interface MapToolbarProps {
  /** The search in the address; the box keeps its own text while it is typed. */
  query: string;
  nodes: readonly MapNode[];
  host: string;
  /** The count and what a dot means: the tooltip of the search box. */
  tip: string;
  /** "2 of 15 pages" while a search is lit, said to a screen reader only. */
  found: string;
  view: MapViewId;
  /** In a tree view: what its lines follow. */
  tree: MapTreeId;
  lens: MapLens;
  maximised: boolean;
  /** The settings of the view, as the button that opens them. */
  settings: ReactNode;
  onQuery: (value: string) => void;
  /** A page chosen in the search list, or Enter on an exact address. */
  onPick: (id: string, path: string) => void;
  /** Enter in the search box with no page to choose. */
  onEnter: () => void;
  onView: (view: MapViewId) => void;
  onTree: (tree: MapTreeId) => void;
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

/**
 * One row with what a reader reaches for all the time: the search box, the view, what the lines of a tree view
 * follow, the highlight, and Full screen. Everything else that changes the drawing is in Settings. The count is
 * the search box's tooltip.
 */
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
          label={t('view')}
          value={props.view}
          options={MAP_VIEWS.map((view) => ({ value: view, label: t(VIEW_KEY[view]) }))}
          onChange={props.onView}
        />
        {props.view === 'hubs' || props.view === 'paths' ? null : (
          <SegmentedControl
            semantics="view"
            size="sm"
            label={t('treeLabel')}
            value={props.tree}
            onValueChange={props.onTree}
            items={[
              { value: 'address', label: t('treeAddress') },
              { value: 'links', label: t('treeLinks') },
            ]}
          />
        )}
        {props.view === 'paths' ? null : (
          <ChoiceMenu
            label={t('highlight')}
            value={props.lens}
            options={MAP_LENSES.map((lens) => ({ value: lens, label: t(LENS_KEY[lens]) }))}
            onChange={props.onLens}
          />
        )}
        {props.settings}
        <Button variant="secondary" size="sm" onClick={props.onToggleFull}>
          <Icon icon={props.maximised ? Minimize : Maximize} size="sm" className="text-foreground-tertiary" />
          {t(props.maximised ? 'leaveFullScreen' : 'fullScreen')}
        </Button>
      </div>
    </div>
  );
}
