import { useTranslations } from 'next-intl';

import { formatRelative, formatTableDate } from '@/lib/format';
import type { SyncStatusView } from '@/lib/integrations/sync-model';

export interface CrawlSyncInput {
  /** The crawl that runs now, or `null`. */
  running: { created_at: string } | null;
  /** The start request is in flight. */
  pending: boolean;
  canCrawl: boolean;
  /** The API said crawls are not switched on yet. */
  crawlsOff: boolean;
  /** The instant of the last crawl that finished; `null` before the first one. */
  lastCrawlAt: string | null;
  timeZone: string;
  onCrawl: () => void;
}

/**
 * Crawl now as the top bar's Sync button: the crawl is the sync of the pages that read it. Its tooltip names it and
 * gives the last crawl's date, or says since when one runs; a missing role or a switched-off crawl disables it with
 * that reason, and the button stays reachable so the reason can be read.
 */
export function useCrawlSync({
  running,
  pending,
  canCrawl,
  crawlsOff,
  lastCrawlAt,
  timeZone,
  onCrawl,
}: CrawlSyncInput): SyncStatusView {
  const t = useTranslations('internalLinks.header');
  const tip =
    running !== null
      ? t('crawlingSince', { time: formatRelative(running.created_at, timeZone) })
      : lastCrawlAt === null
        ? t('crawlNow')
        : t('crawlNowLast', { date: formatTableDate(lastCrawlAt, timeZone) });
  return {
    text: tip,
    detail: tip,
    syncedAt: lastCrawlAt,
    label: t('crawlNow'),
    accessibleLabel: t('crawlNow'),
    busyLabel: t('crawling'),
    iconLabel: t('crawlNow'),
    iconTooltip: tip,
    busy: running !== null || pending,
    waitReason: !canCrawl ? t('crawlNeedsRole') : crawlsOff ? t('crawlsOff') : null,
    note: null,
    onSync: onCrawl,
  };
}
