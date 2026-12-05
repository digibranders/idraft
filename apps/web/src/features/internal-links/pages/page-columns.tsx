'use client';

import { Workflow } from 'lucide-react';
import type { ReactNode } from 'react';

import { extraColumns } from './page-extras-cells';
import { issuesColumn, trackedColumn, type PagesColumnWords } from './seam-columns';
import { PAGE_SORTS } from '../url-state';
import type { LinksTranslate } from '../tabs';
import { ShareBarCell, type ShareColor } from '@/components/app/chart/stacked-share-bar';
import { col } from '@/components/app/data-table/columns';
import type { CellTip, DataTableColumn } from '@/components/app/data-table/types';
import { TierBadge } from '@/components/app/tier/tier-badge';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '../status-badge';
import { IconButton } from '@/components/ui/icon-button';
import { formatInteger } from '@/lib/format';
import type { Comparison } from '@/lib/internal-links/page-extras';
import { pageFlags } from '@/lib/internal-links/page-flags';
import { isRedirectRow, redirectNote } from '@/lib/internal-links/redirect-rows';
import type { LinkScope } from '@/lib/internal-links/scopes';
import { tierPosition } from '@/lib/internal-links/tiers';
import type { PageRow, PageSort, PageTier } from '@/lib/internal-links/types';
import { CELL_CONTROL } from '@/lib/tables/grid-focus';

/** Column id to the API's sort field (decision W5); the Tier column does not sort (gap G1), and equity is never a sort. */
export const SORT_FIELD: Readonly<Record<string, string>> = {
  page: 'path',
  status: 'status_code',
  depth: 'click_depth',
  linking: 'linking_pages',
  outlinks: 'outlinks',
  change: 'change',
  rank: 'rank',
  citations: 'citations',
  anchors: 'anchor',
  tier: 'tier',
  clicks: 'clicks',
  impressions: 'impressions',
  reason: 'indexable',
  sitemap: 'in_sitemap',
};

/** The sort the table's first key asks for, or `null` for a column the server cannot sort. */
export function sortOfKeys(keys: readonly { id: string; desc: boolean }[]): PageSort | null {
  const [first] = keys;
  const field = first === undefined ? undefined : SORT_FIELD[first.id];
  if (first === undefined || field === undefined) return null;
  const wanted = `${first.desc ? '-' : ''}${field}`;
  return PAGE_SORTS.find((sort) => sort === wanted) ?? null;
}

/** The table's sort keys for a sort of the address. */
export function keysOfSort(sort: PageSort): { id: string; desc: boolean }[] {
  const desc = sort.startsWith('-');
  const field = desc ? sort.slice(1) : sort;
  const id = Object.entries(SORT_FIELD).find(([, value]) => value === field)?.[0];
  return id === undefined ? [] : [{ id, desc }];
}

type Column = DataTableColumn<PageRow>;

const TIER_COLORS: readonly ShareColor[] = [
  'tier-1',
  'tier-2',
  'tier-3',
  'tier-4',
  'tier-5',
  'tier-6',
  'tier-7',
  'tier-8',
];

/** The flags shown in full; the rest are one "+N" whose names are the cell's tooltip. */
const FLAGS_SHOWN = 2;

/** A column whose cell this screen draws (a tier badge, a bar, flags), with the type's width rules. */
const custom = (
  id: string,
  type: Column['type'],
  header: string,
  cell: (row: PageRow) => ReactNode,
  extra: Partial<Column> = {},
): Column => ({ id, type, header, cell, priority: 1, defaultVisible: true, ...extra });

export type PageGroupId = 'page' | 'indexing' | 'issues' | 'search' | 'ai' | 'links';

/** The columns of spec 7.2 by group, in the order of the table. */
const LAYOUT: readonly (readonly [PageGroupId, readonly string[]])[] = [
  ['page', ['page', 'tier', 'status', 'tags']],
  ['indexing', ['reason', 'canonical', 'sitemap']],
  ['issues', ['issues', 'flags']],
  ['search', ['clicks', 'impressions', 'keywords', 'rank', 'tracked']],
  ['ai', ['citations']],
  [
    'links',
    [
      'depth',
      'linking',
      'fromTiers',
      'outlinks',
      'change',
      'toT1',
      'broken',
      'redirects',
      'nonIndexable',
      'topAnchor',
      'anchors',
      'matches',
    ],
  ],
];
/** Shown until the person chooses (the Issues and Tracked columns join when their seams are filled). */
const DEFAULT_SHOWN: ReadonlySet<string> = new Set(['page', 'tier', 'status', 'reason', 'flags', 'clicks']);
/** The columns that exist only while their seam is filled (spec D10). */
const SEAM_COLUMNS: ReadonlySet<string> = new Set(['issues', 'tracked']);

/**
 * The Pages columns of spec 7.2, without equity (decision W4), grouped Page, Indexing, Issues, Search, AI and Links.
 * `groups` names the groups; Page, Tier, Status, Indexable, Flags and Clicks are shown by default.
 */
export function pageColumns(
  t: LinksTranslate,
  groups: (id: PageGroupId) => string,
  {
    tiers,
    scope,
    host = '',
    openJourney,
    comparison,
    linksAvailable,
    olderCrawlDate = null,
    seams,
  }: {
    tiers: readonly PageTier[];
    /** The site's host: a row on another host (the www form) names it beside its path. */
    host?: string;
    scope: LinkScope;
    openJourney: (urlId: string) => void;
    /** Where the comparison with the previous crawl stands, for the Change column. */
    comparison: Comparison;
    /** False for a crawl whose links were dropped: its anchors are not stored. */
    linksAvailable: boolean;
    /** The date of the crawl in view when it is not the latest: the Today columns say it differs from them. */
    olderCrawlDate?: string | null;
    /**
     * The columns of the Issues and Monitoring seams: `issues` when the pages list carries the counts, `tracked`
     * with the ids of the tracked pages once they are known. Absent, the table has neither column.
     */
    seams?: { issues: boolean; tracked: ReadonlySet<string> | null; t: PagesColumnWords };
  },
): Column[] {
  const extras = extraColumns(t, { comparison, linksAvailable, olderCrawlDate }, custom);
  const segments = [
    ...tiers.map((tier) => ({
      id: tier.tier_id,
      name: tier.label,
      color: TIER_COLORS[tier.position - 1] ?? 'tier-none',
    })),
    { id: 'none', name: t('filters.untiered'), color: 'tier-none' as const },
  ];
  // A redirect shares its path with the page it leads to (the www form with the home page), so it says where it goes
  const redirectText = (row: PageRow): string | undefined => {
    const note = redirectNote(row, host);
    if (note === null) return undefined;
    return note.host === null
      ? t('pages.redirectsTo', { path: note.target })
      : t('pages.redirectsFromHost', { host: note.host, path: note.target });
  };
  const flagNames = (row: PageRow): string[] => pageFlags(row, scope).map((flag) => t(`flags.${flag.key}`));
  const flagsTip = (row: PageRow): CellTip | undefined => {
    const names = flagNames(row);
    return names.length > FLAGS_SHOWN ? { content: names.join(', ') } : undefined;
  };
  const all: Column[] = [
    col.keyword<PageRow>('page', (row) => row.path, {
      header: t('columns.page'),
      detail: (row) => redirectText(row) ?? row.title ?? undefined,
      // The rows have one fixed height, so the note follows the path on its line, muted
      marker: (row) => {
        const text = redirectText(row);
        return text === undefined ? null : (
          <span className="type-table whitespace-nowrap text-foreground-secondary">{text}</span>
        );
      },
      trailing: (row) => (
        <IconButton
          {...CELL_CONTROL}
          icon={Workflow}
          size="icon-xs"
          label={t('pages.openJourney', { path: row.path })}
          onClick={(event) => {
            event.stopPropagation();
            openJourney(row.url_id);
          }}
        />
      ),
    }),
    // A redirect cannot hold a tier, so it says what it is: the cell is only drawn differently, the sort and the filter read `tier`
    custom(
      'tier',
      'badge',
      t('columns.tier'),
      (row) => (isRedirectRow(row) ? <Badge>{t('pages.redirectBadge')}</Badge> : <TierBadge tier={row.tier} />),
      {
        width: 96,
        sortValue: (row) => tierPosition(row.tier),
      },
    ),
    custom(
      'status',
      'status',
      t('columns.status'),
      (row) =>
        row.status_code === 200 ? (
          <span className="num type-table text-foreground-secondary">200</span>
        ) : row.status_code === null ? null : (
          <StatusBadge status={row.status_code} />
        ),
      { width: 96, sortValue: (row) => row.status_code },
    ),
    custom(
      'depth',
      'count',
      t('columns.depth'),
      (row) =>
        row.click_depth === null ? (
          <span className="type-table text-foreground-tertiary">{t('columns.notReachable')}</span>
        ) : (
          <span className="num type-table">{formatInteger(row.click_depth)}</span>
        ),
      { headerTooltip: t('columns.depthTip'), width: 120, sortValue: (row) => row.click_depth },
    ),
    col.count<PageRow>('linking', (row) => row.linking_pages, {
      header: t('columns.linking'),
      headerTooltip: t('columns.linkingTip'),
      width: 120,
    }),
    custom(
      'fromTiers',
      'text',
      t('columns.fromTiers'),
      (row) => {
        const total = row.linked_from_tiers.reduce((sum, entry) => sum + entry.pages, 0);
        if (total === 0) return <span className="type-table text-foreground-tertiary">{t('columns.none')}</span>;
        const sorted = [...row.linked_from_tiers].sort((a, b) => tierPosition(a.tier) - tierPosition(b.tier));
        const list = sorted
          .map((entry) =>
            t('columns.fromTiersItem', { tier: entry.tier?.code ?? t('filters.untiered'), count: entry.pages }),
          )
          .join(', ');
        const cells = sorted.map((entry) => ({
          segmentId: entry.tier?.tier_id ?? 'none',
          share: entry.pages / total,
          shareText: formatInteger(entry.pages),
          countText: formatInteger(entry.pages),
        }));
        return (
          <ShareBarCell
            label={t('columns.fromTiersName', { list })}
            segments={segments}
            cells={cells}
            denominatorText={t('columns.fromTiersOf', { count: total })}
          />
        );
      },
      { headerTooltip: t('columns.fromTiersTip'), width: 128 },
    ),
    col.count<PageRow>('outlinks', (row) => row.outlinks, {
      header: t('columns.outlinks'),
      headerTooltip: t('columns.outlinksTip'),
      width: 96,
    }),
    extras.change,
    custom(
      'flags',
      'text',
      t('columns.flags'),
      (row) => {
        const flags = pageFlags(row, scope);
        if (flags.length === 0) return <span className="type-table text-foreground-tertiary">{t('columns.none')}</span>;
        return (
          <span className="flex flex-wrap items-center gap-1 py-1">
            {flags.slice(0, FLAGS_SHOWN).map((flag) => (
              <Badge key={flag.key} tone={flag.tone}>
                {t(`flags.${flag.key}`)}
              </Badge>
            ))}
            {flags.length > FLAGS_SHOWN ? (
              <span className="num type-label text-foreground-tertiary">
                {t('columns.more', { count: flags.length - FLAGS_SHOWN })}
              </span>
            ) : null}
          </span>
        );
      },
      { width: 240, cellTip: flagsTip },
    ),
    col.text<PageRow>('tags', (row) => (row.tags.length === 0 ? null : row.tags.map((tag) => tag.name).join(', ')), {
      header: t('columns.tags'),
      defaultVisible: false,
      unknown: () => ({ label: t('columns.none') }),
    }),
    col.text<PageRow>(
      'reason',
      (row) => row.non_indexable_reason ?? (row.is_indexable ? t('columns.indexableValue') : null),
      {
        header: t('columns.reason'),
        defaultVisible: false,
      },
    ),
    col.text<PageRow>(
      'canonical',
      (row) =>
        row.canonical_url === null
          ? null
          : row.canonical_url === row.url
            ? t('columns.canonicalSelf')
            : row.canonical_url,
      {
        header: t('columns.canonical'),
        unknown: () => ({ label: t('columns.none') }),
      },
    ),
    col.text<PageRow>('sitemap', (row) => (row.in_sitemap ? t('columns.yes') : t('columns.no')), {
      header: t('columns.sitemap'),
      defaultVisible: false,
    }),
    col.count<PageRow>('toT1', (row) => row.outlinks_to_t1, { header: t('columns.toT1'), defaultVisible: false }),
    col.count<PageRow>('broken', (row) => row.broken_outlinks, { header: t('columns.broken'), defaultVisible: false }),
    col.count<PageRow>('redirects', (row) => row.redirect_outlinks, {
      header: t('columns.redirects'),
      defaultVisible: false,
    }),
    col.count<PageRow>('nonIndexable', (row) => row.non_indexable_outlinks, {
      header: t('columns.nonIndexable'),
      defaultVisible: false,
    }),
    col.text<PageRow>(
      'topAnchor',
      (row) => (row.top_anchor === null ? null : t('columns.anchor', { anchor: row.top_anchor })),
      {
        header: t('columns.topAnchor'),
        defaultVisible: false,
      },
    ),
    ...extras.optional,
    ...(seams?.issues === true ? [issuesColumn(seams.t, t('columns.none'), custom)] : []),
    ...(seams?.tracked ? [trackedColumn(seams.t, seams.tracked, custom)] : []),
  ];
  const byId = new Map(all.map((column) => [column.id, column]));
  // With the Issues column the Flags column steps back into the chooser
  const shown = new Set(DEFAULT_SHOWN);
  if (byId.has('issues')) shown.delete('flags');
  for (const id of SEAM_COLUMNS) if (byId.has(id)) shown.add(id);
  // Columns of one group are adjacent here: the chooser draws a heading per run, so a person who moves a column
  // across groups gets a repeated heading, which is accepted (the table's header splits the run the same way)
  return LAYOUT.flatMap(([group, ids]) =>
    ids.flatMap((id) => {
      const column = byId.get(id);
      if (column === undefined) {
        if (SEAM_COLUMNS.has(id)) return [];
        throw new Error(`The Pages layout names an unknown column: ${id}`);
      }
      return {
        ...column,
        group: { id: group, label: groups(group) },
        defaultVisible: shown.has(id),
        // Only the columns of SORT_FIELD sort: the server sorts, so a column without a server field must not offer it
        ...(SORT_FIELD[id] === undefined ? { sortValue: undefined } : {}),
      };
    }),
  );
}
