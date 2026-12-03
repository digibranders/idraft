'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactElement, type ReactNode } from 'react';

import { MAX_SEARCH } from './state';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { Input } from '@/components/ui/input';
import { InputGroup } from '@/components/ui/input-group';
import { useShortcut } from '@/lib/a11y/use-shortcut';

export interface TablePanelProps {
  /** The search text; `null` leaves the search out (a table with no search). */
  search: string | null;
  onSearchChange?: ((search: string) => void) | undefined;
  searchPlaceholder?: string | undefined;
  /** The tab's own controls, such as the Pages owner toggle. */
  controls?: ReactNode;
  refetching: boolean;
  /** "19 rows"; `null` while the first rows load. */
  footerText: string | null;
  /** The table, its empty state, its error or its skeleton. */
  children: ReactNode;
}

/**
 * The panel of a table tab: a toolbar with the search (`/` focuses it) and the tab's controls, the table, and a footer with
 * the count. At least 384 px tall, so a phone, where the strip takes the screen, still shows rows.
 */
export function TablePanel({
  search,
  onSearchChange,
  searchPlaceholder,
  controls,
  refetching,
  footerText,
  children,
}: TablePanelProps): ReactElement {
  const t = useTranslations('siteFootprint.panel');
  const input = useRef<HTMLInputElement>(null);
  useShortcut(
    '/',
    (event) => {
      event.preventDefault();
      input.current?.focus();
    },
    { kind: 'single-key' },
  );
  return (
    <section className="relative flex min-h-96 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      {search === null && controls === undefined ? null : (
        <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2">
          {controls === undefined ? null : <div className="flex flex-wrap items-center gap-3">{controls}</div>}
          {search === null ? null : (
            <InputGroup leadingIcon={Search} size="sm" className="w-64 max-w-full min-w-0">
              <Input
                ref={input}
                size="sm"
                variant="bare"
                type="search"
                value={search}
                onValueChange={onSearchChange}
                placeholder={searchPlaceholder}
                maxLength={MAX_SEARCH}
                aria-label={t('search')}
                aria-keyshortcuts="/"
              />
            </InputGroup>
          )}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <RefetchBar active={refetching} position="under-table-header" />
        {children}
      </div>
      <div className="flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3">
        <span className="num type-meta">{footerText}</span>
      </div>
    </section>
  );
}
