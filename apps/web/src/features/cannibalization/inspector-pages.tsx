'use client';

import { ExternalLink, GitMerge, Layers, ScanSearch, Target } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { internalLinksQuery, targetChoices, type PageRef } from './cann-evidence';
import { PageMark } from './cann-parts';
import { messageKey, type CannState } from './cann-model';
import { useKeywordSearchConsole, type CannScope } from './cann-reads';
import { useTargetWrite } from './use-target-write';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tooltip } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import type { CannKeywordDetail, CannPageNumbers } from '@/lib/api/types';
import { formatDateRange, formatDecimal, formatInteger, formatPercent } from '@/lib/format';
import { useCan } from '@/lib/permissions';
import { keywordDetailPath, projectPath, withQuery } from '@/lib/routes/paths';
import { cn } from '@/lib/utils';

export interface InspectorPagesProps {
  detail: CannKeywordDetail;
  scope: CannScope;
  workspaceSlug: string;
  projectSlug: string;
  /** The keyword the drawer is open on. While `detail` is still the last keyword's, no write is offered. */
  keywordId: string;
  /** The read is the last keyword's or a refresh of this one's: the page addresses on screen may not be this keyword's. */
  stale: boolean;
  /** The page's device and period: the Search Console numbers are read for them. */
  device: CannState['device'];
  days: CannState['days'];
}

/** Only a web address opens: a stored address of another kind is shown as text. */
const isWebAddress = (url: string): boolean => /^https?:\/\//i.test(url);

const NUMBER_COLUMNS = ['impressions', 'impressionShare', 'clicks', 'clickShare', 'position'] as const;

/** One Search Console cell of a page; `none` where the project has no numbers or the page has no position. */
function numberText(column: (typeof NUMBER_COLUMNS)[number], page: CannPageNumbers | undefined, none: string): string {
  if (page === undefined) return none;
  switch (column) {
    case 'impressions':
      return formatInteger(page.impressions);
    case 'impressionShare':
      return formatPercent(page.impression_share, { decimals: 0 });
    case 'clicks':
      return formatInteger(page.clicks);
    case 'clickShare':
      return formatPercent(page.click_share, { decimals: 0 });
    case 'position':
      return page.position === null ? none : formatDecimal(page.position, 1);
  }
}

const HEAD = 'px-2 py-2 type-label whitespace-nowrap text-foreground-tertiary';
const CELL = 'px-2 py-3 align-middle whitespace-nowrap';
const LINK =
  'inline-flex items-center gap-1.5 rounded-sm type-body text-link outline-none hover:underline focus-visible:focus-ring';

/**
 * The pages table of the Evidence tab (docs/33 section 7.2): one row per page of the keyword with its address, its
 * badges and its numbers, and at the end of the row the one write the drawer makes, set or clear the target page
 * (needs `keywords:write`; nothing changes by itself). It scrolls sideways when the drawer is narrow, with the address
 * and the button kept in view. Under it, the two links that go on from the finding.
 */
export function InspectorPages({
  detail,
  scope,
  workspaceSlug,
  projectSlug,
  keywordId,
  stale,
  device,
  days,
}: InspectorPagesProps): ReactElement {
  const t = useTranslations('cannibalization.inspector.pages');
  const popover = useTranslations('cannibalization.popover');
  const cells = useTranslations('cannibalization.cells');
  const unknown = useTranslations('cannibalization.unknown');
  const tips = useTranslations('cannibalization.tips');
  const canWrite = useCan('keywords:write');
  const { write, pending } = useTargetWrite(scope);
  const { keyword } = detail;
  const pages = useMemo(() => targetChoices(detail), [detail]);
  const links = internalLinksQuery(detail);
  const idle = pending || stale || keyword.tracked_keyword_id !== keywordId;
  const numbers = useKeywordSearchConsole(scope, keywordId, { device, days });
  const found = numbers.data;
  const byPage = useMemo(() => new Map((found?.pages ?? []).map((page) => [page.url_id, page])), [found]);
  const console = found?.search_console;
  // Under the table: where the numbers come from and the days they cover, or why there are none
  let source: string;
  if (numbers.status === 'loading') source = t('source.loading');
  else if (console === undefined) source = t('source.failed');
  else if (console.state === 'ok' && console.date_from !== null && console.date_to !== null)
    source = t('source.ok', { range: formatDateRange(console.date_from, console.date_to) });
  else source = tips(`searchConsole.${messageKey(console.state)}`, { from: '', to: '' });
  const press = (page: { url: string; path: string } | null): void => {
    if (idle) return;
    void write({ trackedKeywordId: keyword.tracked_keyword_id, keyword: keyword.keyword, page });
  };
  return (
    <InspectorSection
      title={t('title')}
      icon={Layers}
      meta={t('meta', { count: pages.length })}
      flush
      status={pages.length === 0 ? 'empty' : 'ready'}
      empty={<EmptyState variant="inline" title={t('emptyTitle')} reason={t('emptyReason')} headingLevel={3} />}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-152 border-collapse text-left">
          <caption className="sr-only">{t('caption')}</caption>
          <thead>
            <tr className="border-b border-border-subtle">
              <th scope="col" className={cn(HEAD, 'sticky left-0 z-(--z-pinned-cell) bg-surface')}>
                {t('columns.url')}
              </th>
              {NUMBER_COLUMNS.map((column) => (
                <th key={column} scope="col" className={cn(HEAD, 'w-px text-right')}>
                  {t(`columns.${column}`)}
                </th>
              ))}
              <th scope="col" className={cn(HEAD, 'sticky right-0 z-(--z-pinned-cell) w-px bg-surface text-right')}>
                {t('columns.target')}
              </th>
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.id} className="border-t border-border-subtle first:border-t-0">
                <th
                  scope="row"
                  className={cn(CELL, 'sticky left-0 z-(--z-pinned-cell) bg-surface text-left font-normal')}
                >
                  <PageCell page={page} openLabel={popover('openPage', { path: page.path })} />
                  <span className="sr-only">{cells('pageName', { letter: page.letter })}</span>
                </th>
                {NUMBER_COLUMNS.map((column) => (
                  <td key={column} className={cn(CELL, 'text-right num')}>
                    {numbers.status === 'loading' ? (
                      <Skeleton shape="text-13" className="ml-auto w-10" />
                    ) : (
                      numberText(column, byPage.get(page.id), unknown('searchConsole'))
                    )}
                  </td>
                ))}
                <td className={cn(CELL, 'sticky right-0 z-(--z-pinned-cell) bg-surface text-right')}>
                  <TargetCell
                    page={page}
                    canWrite={canWrite}
                    idle={idle}
                    onSet={() => press(page)}
                    onClear={() => press(null)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 border-t border-border-subtle px-4 py-3">
        <p className="type-meta" role={numbers.status === 'error' ? 'alert' : undefined}>
          {source}
          {numbers.status === 'error' ? (
            <>
              {' '}
              <button
                type="button"
                className="rounded-sm text-link outline-none hover:underline focus-visible:focus-ring"
                onClick={numbers.retry}
              >
                {t('retry')}
              </button>
            </>
          ) : null}
        </p>
        {canWrite ? null : <p className="type-meta">{t('noAccess')}</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {links === null ? null : (
            <Tooltip content={t('planNote')} side="bottom">
              <Link
                href={withQuery(projectPath(workspaceSlug, projectSlug, '/seo/internal-links'), links)}
                className={LINK}
              >
                <Icon icon={GitMerge} size="sm" />
                {t('plan')}
              </Link>
            </Tooltip>
          )}
          <Tooltip content={t('serpNote')} side="bottom">
            <Link
              href={withQuery(keywordDetailPath(workspaceSlug, projectSlug, keywordId), 'tab=snapshots')}
              className={LINK}
            >
              <Icon icon={ScanSearch} size="sm" />
              {t('serp')}
            </Link>
          </Tooltip>
        </div>
      </div>
    </InspectorSection>
  );
}

/** The address of a page with its letter, its badges and its title; the address opens the page in a new tab. */
function PageCell({ page, openLabel }: { page: PageRef; openLabel: string }): ReactElement {
  const popover = useTranslations('cannibalization.popover');
  return (
    <span className="flex min-w-36 items-start gap-2">
      <PageMark letter={page.letter} />
      <span className="flex min-w-0 flex-col gap-1">
        {isWebAddress(page.url) ? (
          <a
            href={page.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={openLabel}
            className={cn(
              'inline-flex items-start gap-1 self-start rounded-sm break-all text-link outline-none hover:underline focus-visible:focus-ring',
              page.isPrimary && 'type-body-strong',
            )}
          >
            <span>{page.path}</span>
            <Icon icon={ExternalLink} size="xs" className="mt-1 shrink-0" />
          </a>
        ) : (
          <span className="break-all text-foreground">{page.path}</span>
        )}
        {page.isPrimary || page.isSubResult ? (
          <span className="flex flex-wrap gap-1">
            {page.isPrimary ? <Badge>{popover('best')}</Badge> : null}
            {page.isSubResult ? <Badge>{popover('subResult')}</Badge> : null}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** Set as target on a page that is not the target; the target page says so, with a way to clear it. */
function TargetCell({
  page,
  canWrite,
  idle,
  onSet,
  onClear,
}: {
  page: PageRef;
  canWrite: boolean;
  idle: boolean;
  onSet: () => void;
  onClear: () => void;
}): ReactElement | null {
  const t = useTranslations('cannibalization.inspector.pages');
  if (!canWrite) {
    return page.isTarget ? (
      <span className="inline-flex size-6 items-center justify-center text-primary-text">
        <Icon icon={Target} size="sm" />
        <span className="sr-only">{t('isTarget')}</span>
      </span>
    ) : null;
  }
  // One small icon button: filled when this page is the target (press to clear), plain when it is not (press to set)
  const label = page.isTarget ? t('clearTargetLabel', { path: page.path }) : t('setTargetLabel', { path: page.path });
  return (
    <Tooltip content={page.isTarget ? t('isTarget') : t('setTarget')} side="bottom" purpose="label">
      <Button
        size="icon-xs"
        variant={page.isTarget ? 'secondary' : 'ghost'}
        disabled={idle}
        aria-label={label}
        onClick={page.isTarget ? onClear : onSet}
      >
        <Icon icon={Target} size="sm" className={page.isTarget ? 'text-primary-text' : 'text-foreground-secondary'} />
      </Button>
    </Tooltip>
  );
}
