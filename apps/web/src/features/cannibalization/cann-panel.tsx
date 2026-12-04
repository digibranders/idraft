'use client';

import { Search, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactElement, type ReactNode } from 'react';

import { MAX_SEARCH } from './cann-model';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputGroup } from '@/components/ui/input-group';
import { useShortcut } from '@/lib/a11y/use-shortcut';

export interface CannPanelProps {
  search: string;
  onSearchChange: (search: string) => void;
  searchPlaceholder: string;
  /** The filters. */
  controls: ReactNode;
  /** Between the toolbar and the table: the line that says the checks are still too few. */
  above?: ReactNode;
  /** A quiet line under the table, such as the note that the read stopped short. */
  notice?: string | null | undefined;
  /** Shown while a column has a width other than its default: puts the widths back. */
  onResetWidths?: (() => void) | undefined;
  refetching: boolean;
  footerText: string | null;
  updated: string | null;
  /** The table, its empty state, its error or its skeleton. */
  children: ReactNode;
}

/**
 * The table panel (docs/33 section 7.2): at least 384 px tall, so a phone still shows rows. Its toolbar holds the search (`/` focuses it) and the controls; its footer the count and the freshness.
 */
export function CannPanel({
  search,
  onSearchChange,
  searchPlaceholder,
  controls,
  above,
  notice,
  onResetWidths,
  refetching,
  footerText,
  updated,
  children,
}: CannPanelProps): ReactElement {
  const t = useTranslations('cannibalization.search');
  const widths = useTranslations('cannibalization.widths');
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
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle px-3 py-2">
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
            aria-label={t('label')}
            aria-keyshortcuts="/"
          />
        </InputGroup>
        <div className="flex flex-wrap items-center gap-3">{controls}</div>
        {onResetWidths === undefined ? null : (
          <Button variant="secondary" size="sm" icon={Undo2} className="ml-auto" onClick={onResetWidths}>
            {widths('reset')}
          </Button>
        )}
      </div>
      {above}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <RefetchBar active={refetching} position="under-table-header" />
        {children}
      </div>
      {notice === undefined || notice === null ? null : (
        <p className="shrink-0 border-t border-border-subtle px-3 py-2 type-meta">{notice}</p>
      )}
      <div className="flex h-12 shrink-0 items-center gap-3 border-t border-border-subtle px-3">
        <span className="num type-meta">{footerText}</span>
        {updated === null ? null : <span className="ml-auto type-meta whitespace-nowrap">{updated}</span>}
      </div>
    </section>
  );
}
