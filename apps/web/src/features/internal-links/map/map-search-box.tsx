'use client';

/* The list of a combobox is the ARIA 1.2 pattern: the input keeps focus and its rows are options, which the rule for
   static elements cannot see. */
/* eslint-disable jsx-a11y/no-noninteractive-element-to-interactive-role */

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState, type ReactElement } from 'react';

import { useSearchDraft } from '../pages/search-draft';
import { InputGroup } from '@/components/ui/input-group';
import { Input } from '@/components/ui/input';
import { Tooltip } from '@/components/ui/tooltip';
import type { MapNode } from '@/lib/internal-links/map-graph';
import { suggestions } from '@/lib/internal-links/map-search';
import { cn } from '@/lib/utils';

const SEARCH_MAX_LENGTH = 200;

export interface MapSearchBoxProps {
  /** The search in the address; the box keeps its own text while it is typed. */
  query: string;
  nodes: readonly MapNode[];
  host: string;
  /** The count and what a dot means: the box's tooltip, so the toolbar stays on one row. */
  tip: string;
  /** "2 of 15 pages" while a search is lit, said to a screen reader only. */
  found: string;
  onQuery: (value: string) => void;
  /** A page was chosen from the list, or Enter on an exact address. */
  onPick: (id: string, path: string) => void;
  /** Enter with no page to choose: bring the lit pages into view. */
  onEnter: () => void;
}

/**
 * The search box as a combobox (plan 14, R9): a pasted address finds its page exactly, other text finds pages by
 * address or title. The list offers at most seven pages; Enter takes the exact one.
 */
export function MapSearchBox(props: MapSearchBoxProps): ReactElement {
  const t = useTranslations('internalLinks.map');
  const listId = useId();
  const { draft, setDraft, cancel } = useSearchDraft(
    props.query === '' ? null : props.query,
    (next) => props.onQuery(next ?? ''),
    0,
  );
  const [open, setOpen] = useState(false);
  // The tooltip would take the first Escape (it closes itself on it) while the box has focus: it is for a pointer only
  const [focused, setFocused] = useState(false);
  // The row the arrow keys reached, for the text it was reached with; a new text starts again
  const [reached, setReached] = useState<{ text: string; index: number } | null>(null);
  const items = useMemo(() => suggestions(props.nodes, draft, props.host), [props.nodes, props.host, draft]);
  const shown = open && items.length > 0;
  // The exact address is ready: Enter takes it
  const active = reached !== null && reached.text === draft ? reached.index : items[0]?.exact === true ? 0 : -1;
  const optionId = (index: number): string => `${listId}-${String(index)}`;
  const choose = (index: number): void => {
    const item = items[index];
    if (item === undefined) return;
    // The address takes the path and the page together; the box follows the address. A write of the typed text still
    // waiting would clear the page again.
    cancel();
    setOpen(false);
    props.onPick(item.id, item.path);
  };
  return (
    <div className="relative max-w-80 min-w-0" style={{ flex: '1 1 12rem' }}>
      <Tooltip content={props.tip} purpose="label" side="bottom" disabled={focused}>
        <div>
          <InputGroup leadingIcon={Search} size="sm">
            <Input
              size="sm"
              // The group draws the border and the focus ring, so the field inside draws neither
              variant="bare"
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={shown}
              aria-controls={listId}
              aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
              autoComplete="off"
              value={draft}
              onValueChange={(text) => {
                setDraft(text);
                setOpen(true);
              }}
              onFocus={() => {
                setFocused(true);
                setOpen(draft.trim() !== '');
              }}
              onBlur={() => {
                setFocused(false);
                setOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  if (items.length === 0) return;
                  event.preventDefault();
                  if (!shown) setOpen(true);
                  else
                    setReached({
                      text: draft,
                      index:
                        active < 0
                          ? event.key === 'ArrowDown'
                            ? 0
                            : items.length - 1
                          : (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length,
                    });
                } else if (event.key === 'Enter') {
                  if (shown && active >= 0) {
                    event.preventDefault();
                    choose(active);
                  } else {
                    setOpen(false);
                    props.onEnter();
                  }
                } else if (event.key === 'Escape' && shown) {
                  event.preventDefault();
                  event.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder={t('search')}
              maxLength={SEARCH_MAX_LENGTH}
              aria-label={t('searchLabel')}
            />
          </InputGroup>
        </div>
      </Tooltip>
      <span role="status" className="sr-only">
        {props.found}
      </span>
      {/* The list of a combobox (the ARIA pattern): the input keeps focus, its rows are options */}
      <ul
        id={listId}
        role="listbox"
        aria-label={t('searchList')}
        hidden={!shown}
        className={cn(
          'absolute top-full left-0 z-(--z-dropdown) mt-1 max-h-72 flex-col overflow-auto rounded-md border border-border bg-surface-elevated py-1 shadow-popover',
          shown ? 'flex' : 'hidden',
        )}
        style={{ width: 'min(32rem, 90vw)' }}
      >
        {items.map((item, index) => (
          // mousedown, not click: the box loses focus before a click lands and would close the list first
          <li
            key={item.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => {
              event.preventDefault();
              choose(index);
            }}
            className={cn(
              'flex cursor-pointer flex-col px-3 py-1.5 hover:bg-surface-hover',
              index === active && 'bg-surface-hover',
            )}
          >
            <span className="type-table wrap-anywhere text-foreground">{item.path}</span>
            <span className="truncate type-meta text-foreground-secondary">
              {item.title === '' ? t('searchNoTitle') : item.title}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
