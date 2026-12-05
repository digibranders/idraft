'use client';

import { Download, FileText, Link2, MoreHorizontal, RefreshCw } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';

import { isActive } from './crawl-reads';
import { useCrawlSync } from './use-crawl-sync';
import { useExportLabels } from '@/lib/export/use-export-words';
import type { ExportFormat } from '@/lib/export/workbook-types';
import { TopBarActions } from '@/components/app/shell/top-bar-actions';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import type { SyncStatusView } from '@/lib/integrations/sync-model';
import type { CrawlRun } from '@/lib/internal-links/types';

export interface CrawlHeaderProps {
  /** The tab list; absent where there is no panel to switch. */
  tabs?: ReactElement | undefined;
  /** The chosen tab's id, to scroll it into view when the tab list scrolls sideways. */
  activeTab?: string | undefined;
  /** Line 2: the crawl picker and the context line. */
  context?: ReactNode | undefined;
  /** `one-line` draws the context in the first row, between the tabs and the actions; the default has two lines. */
  layout?: 'two-line' | 'one-line' | undefined;
  active: CrawlRun | null;
  timeZone: string;
  canCrawl: boolean;
  /** Whether the role may change the workspace's tiers (`workspace:update`); the link to them is left out without it. */
  canEditTiers: boolean;
  crawlPending: boolean;
  /** The API said crawls are not switched on yet: Crawl now waits, with that reason. */
  crawlsOff?: boolean | undefined;
  onCrawlNow: () => void;
  onExport: ((format?: ExportFormat) => void) | null;
  /** A download is being made: Export waits for it, and says so. */
  exporting?: boolean | undefined;
  /** Builds the client summary of the crawl in view; `null` while there is no crawl to summarise. */
  onSummary?: (() => void) | null | undefined;
  /** The summary is being made: its entry waits for it, and says so. */
  summaryPreparing?: boolean | undefined;
  /** Opens the Share link dialog of the client summary; `null` while there is no crawl to share. */
  onShare?: (() => void) | null | undefined;
  /** Items of the screen (Tier rules, Import tiers from CSV) before the settings links. */
  extraItems?: readonly MenuItemDef[] | undefined;
  /** The instant of the last crawl that finished, for the tooltip of Crawl now; `null` before the first one. */
  lastCrawlAt?: string | null | undefined;
  /** Search Console sync (Sync now); only the screen that passes it has it. It is an entry of the "…" menu, with its last read. */
  gscSync?: SyncStatusView | null | undefined;
  settingsHref: Route;
  tiersHref: Route;
}

/**
 * The page header in two lines (spec 7.1, mock `pageRow`). Line 1: the tabs on the left, Crawl now, Export and More
 * on the right. Line 2: the crawl picker and the key numbers, one scrolling line. Below `md` the tabs take the whole
 * first line and scroll sideways with the chosen tab in view, the actions drop to a line of their own, right aligned,
 * and Export moves into More. While a crawl runs, Crawl now reads "Crawling" with the busy spinner, ignores clicks and
 * says when the crawl started; it stays in the tab order, so that tooltip can be read.
 */
export function CrawlHeader({
  tabs,
  activeTab,
  context,
  layout = 'two-line',
  active,
  timeZone,
  canCrawl,
  canEditTiers,
  crawlPending,
  crawlsOff = false,
  onCrawlNow,
  onExport,
  exporting = false,
  onSummary = null,
  summaryPreparing = false,
  onShare = null,
  extraItems = [],
  lastCrawlAt = null,
  gscSync = null,
  settingsHref,
  tiersHref,
}: CrawlHeaderProps): ReactElement {
  const t = useTranslations('internalLinks.header');
  const exportLabels = useExportLabels();
  const tabsRef = useRef<HTMLDivElement>(null);
  const running = active !== null && isActive(active);
  const oneLine = layout === 'one-line';
  // A tab list wider than the room scrolls inside itself: the chosen tab must never be the one that is cut off
  useEffect(() => {
    const list = tabsRef.current?.querySelector<HTMLElement>('[role="tablist"]');
    const current = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list != null && current != null && list.scrollWidth > list.clientWidth) {
      list.scrollLeft = Math.max(0, current.offsetLeft - 16);
    }
  }, [activeTab]);
  const exportItem: MenuItemDef = {
    id: 'export-tab',
    label: t('exportTab'),
    icon: Download,
    ...(onExport === null
      ? { disabledReason: t('exportNone') }
      : exporting
        ? { disabledReason: t('exportRunning') }
        : { onSelect: () => onExport('csv') }),
  };
  const workbookItem: MenuItemDef = {
    id: 'export-tab-xlsx',
    label: exportLabels.xlsx,
    icon: Download,
    ...(onExport === null
      ? { disabledReason: t('exportNone') }
      : exporting
        ? { disabledReason: t('exportRunning') }
        : { onSelect: () => onExport('xlsx') }),
  };
  const summaryItem: MenuItemDef = {
    id: 'export-summary',
    label: summaryPreparing ? t('summaryRunning') : t('summary'),
    icon: FileText,
    ...(onSummary === null
      ? { disabledReason: t('summaryNone') }
      : summaryPreparing
        ? { disabledReason: t('summaryRunning') }
        : { onSelect: onSummary }),
  };
  const shareItem: MenuItemDef = {
    id: 'export-share',
    label: t('share'),
    icon: Link2,
    ...(onShare === null ? { disabledReason: t('shareNone') } : { onSelect: onShare }),
  };
  const syncItem: MenuItemDef[] =
    gscSync === null || gscSync.onSync === undefined
      ? []
      : [
          {
            id: 'sync-search-console',
            label: gscSync.busy ? gscSync.busyLabel : gscSync.iconLabel,
            icon: RefreshCw,
            detail: gscSync.text,
            ...(gscSync.busy
              ? { disabledReason: gscSync.busyLabel }
              : gscSync.waitReason !== null
                ? { disabledReason: gscSync.waitReason }
                : { onSelect: gscSync.onSync }),
          },
        ];
  const moreItems: MenuItemDef[] = [
    ...extraItems,
    ...syncItem,
    { id: 'crawl-settings', kind: 'link', label: t('crawlSettings'), link: <Link href={settingsHref} /> },
    ...(canEditTiers
      ? [
          {
            id: 'edit-tiers',
            kind: 'link' as const,
            label: t('editTiers'),
            detail: t('workspace'),
            link: <Link href={tiersHref} />,
          },
        ]
      : []),
  ];
  // Crawl now takes the top bar's Sync slot: the crawl is this page's own sync, and Search Console's is in "…"
  const crawlSync = useCrawlSync({
    running: running ? active : null,
    pending: crawlPending,
    canCrawl,
    crawlsOff,
    lastCrawlAt,
    timeZone,
    onCrawl: onCrawlNow,
  });
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <TopBarActions
        sync={crawlSync}
        export={{ label: t('export'), items: [workbookItem, exportItem, summaryItem, shareItem] }}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
        {tabs === undefined ? null : (
          <div ref={tabsRef} className="max-w-full min-w-0 basis-full md:basis-auto">
            {tabs}
          </div>
        )}
        {oneLine && context !== undefined ? (
          // Its own room: the line scrolls sideways inside it and never wraps or pushes the actions away
          <div className="scrollbar-none flex min-w-0 flex-1 basis-full items-center gap-3 overflow-x-auto md:basis-0">
            {context}
          </div>
        ) : null}
        <div className="flex shrink-0 basis-full items-center justify-end gap-2 md:ml-auto md:basis-auto">
          <Menu
            align="end"
            trigger={<IconButton icon={MoreHorizontal} variant="secondary" size="icon-sm" label={t('moreActions')} />}
            items={moreItems}
          />
        </div>
      </div>
      {context === undefined || oneLine ? null : <div className="flex min-w-0 items-center gap-3">{context}</div>}
    </div>
  );
}
