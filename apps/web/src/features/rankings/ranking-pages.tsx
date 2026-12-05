'use client';

import { Link as LinkIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ComponentProps, ReactElement } from 'react';

import type { Device, PairedRow } from './keyword-pairs';
import { Icon } from '@/components/ui/icon';
import { Popover } from '@/components/ui/popover';
import type { TrackedKeywordRow, UrlRef } from '@/lib/api/types';
import { CELL_CONTROL } from '@/lib/tables/grid-focus';

/** One page of the project that ranks for a keyword, with its rank on the device the table shows. */
export interface RankingPage {
  url: UrlRef;
  rank: number;
  /** The page holds the rank another page holds: a sub-result (sitelink) of it. */
  sharesRank: boolean;
}

/**
 * The pages that rank for a keyword on the device shown, best rank first. A keyword whose rows did not carry
 * the pages (`include=ranking_urls` not asked) has the one page its state names.
 */
export function rankingPages(row: TrackedKeywordRow | PairedRow, device: Device): RankingPage[] {
  const found = new Map<string, RankingPage>();
  // A row that is not paired is one device's tracked keyword
  const devices: PairedRow['devices'] =
    'devices' in row
      ? row.devices
      : { desktop: row.device === 'desktop' ? row : null, mobile: row.device === 'mobile' ? row : null };
  const own = devices[device];
  if (own === null) return [];
  for (const page of own.ranking_urls ?? []) {
    const entry = found.get(page.url.url_id) ?? { url: page.url, rank: page.rank, sharesRank: false };
    entry.rank = page.rank;
    entry.sharesRank = entry.sharesRank || page.shares_rank;
    found.set(page.url.url_id, entry);
  }
  if (found.size === 0) {
    const { url, rank, state } = own.state.current;
    if (state === 'ranked' && url !== null && rank !== null) {
      found.set(url.url_id, { url, rank, sharesRank: false });
    }
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank);
}

export interface RankingPagesPopoverProps {
  /** The keyword the pages belong to, for the names of the icon and the popover. */
  keyword: string;
  pages: readonly RankingPage[];
}

/**
 * The link icon beside a keyword and the pages that rank for it: a click, Enter or Space opens a popover with each
 * page and its rank on the device shown, and the first of several marked as the best. Escape closes it and returns
 * focus to the icon. The icon never opens the row's inspector. A page opens in a new tab from its link.
 */
export function RankingPagesPopover({ keyword, pages }: RankingPagesPopoverProps): ReactElement {
  const t = useTranslations('rankings.pages');
  const rank = useTranslations('rankings.rank');
  return (
    <Popover
      trigger={<RankingPagesButton label={t('open', { keyword, count: pages.length })} count={pages.length} />}
      aria-label={t('label', { keyword })}
      align="end"
      width="content"
    >
      {/* A fixed layout keeps a long path inside the popover: the page column takes what the rank leaves and truncates */}
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className="pb-1 text-left type-table-header text-foreground-tertiary">
              {t('page')}
            </th>
            <th scope="col" className="w-14 pb-1 pl-4 text-right type-table-header text-foreground-tertiary">
              {rank('rank')}
            </th>
          </tr>
        </thead>
        <tbody>
          {pages.map((page, index) => (
            <tr key={page.url.url_id} className="border-t border-border-subtle align-top">
              <td className="py-1.5">
                <a
                  href={page.url.canonical_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={page.url.path}
                  className="block truncate type-body text-link hover:underline"
                >
                  {page.url.path}
                </a>
                {index === 0 && pages.length > 1 ? (
                  <span className="type-meta text-foreground-tertiary">{t('best')}</span>
                ) : page.sharesRank ? (
                  <span className="type-meta text-foreground-tertiary">{t('subResult')}</span>
                ) : null}
              </td>
              <td className="py-1.5 pl-4 text-right num type-table text-foreground">{page.rank}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Popover>
  );
}

/** The icon with the count from two pages up. The popover hands it its trigger props, which it passes to the button. */
function RankingPagesButton({
  label,
  count,
  onClick,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-label' | 'children'> & { label: string; count: number }): ReactElement {
  return (
    <button
      type="button"
      {...CELL_CONTROL}
      {...props}
      aria-label={label}
      onClick={(event) => {
        onClick?.(event);
        event.stopPropagation();
      }}
      className="flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-foreground-muted hover:bg-surface-hover hover:text-foreground focus-visible:focus-ring"
    >
      <Icon icon={LinkIcon} size="default" />
      {count > 1 ? <span className="num type-micro text-warning-text">{count}</span> : null}
    </button>
  );
}
