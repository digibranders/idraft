'use client';

import { ChevronsLeft, X, type LucideIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Tooltip } from '@/components/ui/tooltip';
import { carryPeriod } from '@/lib/navigation/registry';
import { cn } from '@/lib/utils';

export interface SidebarItemProps {
  id: string;
  href: Route;
  label: string;
  /** The full name in the rail's tooltip: "SEO: Rankings". */
  fullLabel: string;
  icon: LucideIcon;
  current: boolean;
  /** The page has the shared period control: the link keeps the period of the page it is clicked from. */
  carriesPeriod?: boolean | undefined;
}
export interface SidebarGroupProps {
  /** Text, never a link; `null` for items outside the labelled groups. */
  label: string | null;
  items: readonly SidebarItemProps[];
}
export interface SidebarSectionProps {
  id: number;
  groups: readonly SidebarGroupProps[];
}

export interface SidebarNavProps {
  /** `page`: in the layout, expanded or the rail by the breakpoint variants. `drawer`: inside the drawer. */
  mode: 'page' | 'drawer';
  /** Whether the rail is showing, for the tooltips and the toggle's words. */
  rail: boolean;
  sections: readonly SidebarSectionProps[];
  /** The project switcher at the top. */
  projectSwitcher: ReactNode;
  /** The Collapse or Expand button; `controls` is the id of the sidebar it changes. */
  toggle: { label: string; visibleLabel: string; onToggle: () => void; controls: string } | null;
  /** The drawer's Close button. */
  close: { label: string; onClose: () => void } | null;
  /**
   * The collection line above the toggle (when the project last collected), in `type-label`. The sidebar
   * only places it: the node says for itself what it shows in the rail, where it is an icon with a tooltip.
   */
  collectionLine?: ReactNode;
  /** Called when an item is followed, so a drawer or an expanded rail can close. */
  onNavigate?: (() => void) | undefined;
}

const ITEM = cn(
  'flex h-sidebar-item items-center gap-3 rounded-md px-2 type-body text-foreground-secondary hover:bg-surface-hover focus-visible:focus-ring rail:justify-center',
);
const CURRENT = cn('bg-surface-selected type-body-strong text-primary-text hover:bg-surface-selected');

/**
 * The contents of the primary navigation (11-navigation.md sections 1 to 3, 25 section 5.3): the project
 * switcher, the destinations in their sections and groups, and the collapse toggle. The same markup is
 * the expanded sidebar and the 56 px rail, by the `rail:` variants of globals.css, and the drawer below
 * 1024 px. Groups are separated by 16 px of space, never by lines.
 */
export function SidebarNav({
  mode,
  rail,
  sections,
  projectSwitcher,
  toggle,
  close,
  collectionLine,
  onNavigate,
}: SidebarNavProps): ReactElement {
  const hasLine = collectionLine !== undefined && collectionLine !== null;
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="mx-2 mt-3 flex items-center gap-1">
        <div className="min-w-0 flex-1">{projectSwitcher}</div>
        {close === null ? null : <IconButton icon={X} label={close.label} size="icon" onClick={close.onClose} />}
      </div>
      <div className="mt-4 flex flex-col gap-1 overflow-y-auto px-2">
        {sections.map((section, sectionIndex) => (
          // 24 px between sections: the 4 px gap of the column and 20 px here, as the preview's spacer gives
          <div key={section.id} className={cn('flex flex-col gap-1', sectionIndex > 0 && 'pt-5')}>
            {section.groups.map((group, groupIndex) => (
              <div
                key={group.label ?? `section-${String(section.id)}-${String(groupIndex)}`}
                className="flex flex-col gap-1"
              >
                {group.label === null ? null : (
                  <>
                    <div className="block px-2 pt-4 pb-1 type-label rail:hidden">{group.label}</div>
                    {/* The rail keeps the group's 16 px of space without its label */}
                    <div aria-hidden="true" className="hidden h-4 rail:block" />
                  </>
                )}
                {group.items.map((item) => (
                  <SidebarItem key={item.id} item={item} rail={rail && mode === 'page'} onNavigate={onNavigate} />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      {toggle === null && !hasLine ? null : (
        <div className="mt-auto flex flex-col gap-2 px-2 pt-4 pb-4">
          {/* Above the toggle. A line that renders nothing (no permission to read it) leaves no box: `empty:hidden` */}
          {hasLine ? (
            <div data-slot="sidebar-collection-line" className="px-2 type-label text-foreground-tertiary empty:hidden">
              {collectionLine}
            </div>
          ) : null}
          {toggle === null ? null : (
            <Tooltip content={toggle.label} side="right" purpose="label" shortcut={['[']} disabled={!rail}>
              <Button
                variant="ghost"
                aria-label={toggle.label}
                aria-expanded={!rail}
                aria-controls={toggle.controls}
                aria-keyshortcuts="["
                onClick={toggle.onToggle}
                className="h-sidebar-item justify-start gap-3 px-2 type-body text-foreground-secondary rail:justify-center"
              >
                <Icon icon={ChevronsLeft} size="md" className="shrink-0 text-foreground-tertiary rail:rotate-180" />
                <span className="truncate rail:sr-only">{toggle.visibleLabel}</span>
              </Button>
            </Tooltip>
          )}
        </div>
      )}
    </div>
  );
}

function SidebarItem({
  item,
  rail,
  onNavigate,
}: {
  item: SidebarItemProps;
  rail: boolean;
  onNavigate: (() => void) | undefined;
}): ReactElement {
  // The period of the page the person is on is read from the address when the link is reached (pointer or focus),
  // not subscribed to: the shell would render on every filter change (11-navigation.md section 4)
  const [search, setSearch] = useState('');
  const href = item.carriesPeriod === true ? carryPeriod(item.href, search) : item.href;
  const reach = item.carriesPeriod === true ? (): void => setSearch(window.location.search) : undefined;
  return (
    // In the rail the label is visually hidden, so the tooltip shows it; it is the link's own name, said once
    <Tooltip content={item.fullLabel} side="right" purpose="label" disabled={!rail}>
      <Link
        href={href}
        onPointerEnter={reach}
        onFocus={reach}
        aria-current={item.current ? 'page' : undefined}
        className={cn(ITEM, item.current && CURRENT)}
        {...(onNavigate === undefined ? {} : { onClick: onNavigate })}
      >
        <Icon
          icon={item.icon}
          size="md"
          className={cn('shrink-0', item.current ? 'text-primary-text' : 'text-foreground-tertiary')}
        />
        <span className="truncate rail:sr-only">{item.label}</span>
      </Link>
    </Tooltip>
  );
}
