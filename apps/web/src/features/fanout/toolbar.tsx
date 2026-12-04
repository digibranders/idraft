'use client';

import { Search } from 'lucide-react';
import { useRef, type ReactElement, type ReactNode } from 'react';

import { MAX_SEARCH } from './state';
import { useSearchDraft } from './use-search-draft';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { Input } from '@/components/ui/input';
import { InputGroup } from '@/components/ui/input-group';
import { useShortcut } from '@/lib/a11y/use-shortcut';

export interface TablePanelProps {
  /** The search the address holds (`state.search`). */
  search: string;
  /** Takes the trimmed text once typing pauses: `(q) => set({ search: q })`. */
  onSearchChange: (search: string) => void;
  /** "Search fan-out queries": the input's name and its placeholder. */
  searchLabel: string;
  /** The tab's own filters, after the search: lean, value only, no badge. */
  controls?: ReactNode;
  refetching: boolean;
  /** "19 rows"; `null` while the first rows load. */
  footerText: string | null;
  /** The table, its empty state, its error or its skeleton. */
  children: ReactNode;
}

/**
 * The panel of a table tab: a lean toolbar with the search (`/` focuses it) and the tab's own filters, the table, and a
 * footer with the count. The input keeps what is typed and the address takes the trimmed text after a pause.
 */
export function TablePanel({
  search,
  onSearchChange,
  searchLabel,
  controls,
  refetching,
  footerText,
  children,
}: TablePanelProps): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useSearchDraft(search, onSearchChange);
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
            value={draft}
            onValueChange={setDraft}
            placeholder={searchLabel}
            maxLength={MAX_SEARCH}
            aria-label={searchLabel}
            aria-keyshortcuts="/"
          />
        </InputGroup>
        {controls === undefined ? null : <div className="flex flex-wrap items-center gap-3">{controls}</div>}
      </div>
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
