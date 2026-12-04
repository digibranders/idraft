'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { exportFileName, headerWords, keywordTable, KEYWORD_COLUMNS, type ExportSpec } from './cann-export';
import { useExportSpec } from './cann-export-button';
import { CannPanel } from './cann-panel';
import {
  chipCount,
  evidenceLine,
  filterKeywords,
  KEYWORD_SHOWS,
  messageKey,
  namedPages,
  SEVERITY,
  sortRows,
  tooEarly,
  truncation,
  type CannState,
  type KeywordShow,
} from './cann-model';
import { EarlySignBadge, HistoryStrip, KeywordCell, NoValue, VerdictBadge } from './cann-parts';
import type { CannRead } from './cann-reads';
import { ReadError, useCannWidths } from './cann-view-parts';
import { PagesPopover } from './pages-popover';
import { PressedGroup } from '@/components/app/filters/pressed-group';
import { DEFAULT_INSPECTOR_TAB } from '@/components/app/inspector/use-inspector';
import { Banner } from '@/components/app/status/banner';
import { EmptyState } from '@/components/app/status/empty-state';
import { BoardTable, BoardTableSkeleton, type BoardColumn, type BoardSort } from '@/components/app/table/board-table';
import { Button } from '@/components/ui/button';
import { LinkButton } from '@/components/ui/link-button';
import type { CannConflictList, CannKeyword } from '@/lib/api/types';
import { formatBusinessDate, formatInteger } from '@/lib/format';

export interface KeywordViewProps {
  read: CannRead<CannConflictList>;
  state: CannState;
  set: (patch: Partial<CannState>) => void;
  search: string;
  onSearchChange: (search: string) => void;
  activeId: string | null;
  /** Opens the keyword's evidence; `opener` is where focus returns when it closes. `tab` is the drawer's first tab. */
  onOpen: (row: CannKeyword, opener: HTMLElement | null, tab?: string) => void;
  onOrderChange: (ids: readonly string[]) => void;
  /** Tells the toolbar's Export button which table is in view. */
  onExportChange: (spec: ExportSpec | null) => void;
  /** The Keywords page, for a project with no tracked keywords. */
  keywordsHref: Route;
}

const FLEX_MIN = 200;
/** The history strip's column: its fixed strip and the cell's padding. */
const HISTORY_WIDTH = 208;
const NO_RANGE = { from: '', to: '', days: 0 };
/** The inspector's tab that lists the keyword's pages: the pages table is on Evidence. */
const PAGES_TAB = DEFAULT_INSPECTOR_TAB;
const DEFAULT_SORT: BoardSort = { key: 'status', dir: 'desc' };
const NO_ROWS: readonly CannKeyword[] = [];

const SORT_VALUE: Readonly<Record<string, (row: CannKeyword) => string | number>> = {
  keyword: (row) => row.keyword,
  status: (row) => SEVERITY[row.verdict],
  rank: (row) => row.current_rank ?? 1000,
  urls: (row) => namedPages(row).length,
};

const byKeyword = (a: CannKeyword, b: CannKeyword): number => a.keyword.localeCompare(b.keyword);

/** The keyword table (docs/33 section 7.2): the count of pages, the rank, the history strip and the remark. */
export function KeywordView(props: KeywordViewProps): ReactElement {
  const t = useTranslations('cannibalization');
  const { read, state, set, onOrderChange, onOpen, onExportChange } = props;
  const [sort, setSort] = useState<BoardSort>(DEFAULT_SORT);
  const list = read.data;
  const rows = list?.items ?? NO_ROWS;
  const counts = list?.counts;
  const { show } = state;
  const visible = useMemo(() => {
    const filtered = filterKeywords(rows, state);
    const value = SORT_VALUE[sort.key] ?? SORT_VALUE.status;
    return value === undefined ? filtered : sortRows(filtered, sort.dir, value, byKeyword);
  }, [rows, state, sort]);
  useEffect(() => {
    onOrderChange(visible.map((row) => row.tracked_keyword_id));
  }, [visible, onOrderChange]);

  const meta = list?.meta;
  const range = useMemo(
    () => (meta === undefined ? NO_RANGE : { from: meta.date_from, to: meta.date_to, days: meta.days }),
    [meta],
  );
  const columns = useMemo(
    (): BoardColumn<CannKeyword>[] => [
      {
        id: 'keyword',
        header: t('columns.keyword'),
        width: 200,
        sortKey: 'keyword',
        cell: (row) => <KeywordCell row={row} />,
      },
      {
        id: 'urls',
        header: t('columns.urls'),
        tip: t('tips.urls'),
        width: 84,
        sortKey: 'urls',
        cell: (row) => <UrlsCell row={row} days={state.days} onOpen={onOpen} />,
      },
      {
        id: 'rank',
        header: t('columns.rank'),
        tip: t('tips.rank'),
        width: 64,
        sortKey: 'rank',
        cellClassName: 'num text-foreground',
        cell: (row) => (row.current_rank === null ? <NoValue kind="rank" /> : formatInteger(row.current_rank)),
      },
      {
        id: 'history',
        header: t('columns.history'),
        tip: t('tips.history'),
        width: HISTORY_WIDTH,
        cell: (row) => <HistoryStrip row={row} range={range} className="w-full" />,
      },
      {
        id: 'remark',
        header: t('columns.remark'),
        tip: t('tips.remark'),
        width: null,
        sortKey: 'status',
        cell: (row) => {
          const line = meta === undefined ? null : evidenceLine(row, meta, 'letter');
          return (
            <span className="flex min-w-0 items-center gap-2">
              {/* One badge: an early sign is still too early for a verdict, and its tooltip says so */}
              <span className="shrink-0">
                {row.early_sign ? <EarlySignBadge /> : <VerdictBadge verdict={row.verdict} />}
              </span>
              {line === null ? null : (
                <span className="line-clamp-2 min-w-0 whitespace-normal text-foreground-secondary">
                  {t(`line.${line.key}`, line.values)}
                </span>
              )}
            </span>
          );
        },
      },
    ],
    [t, state.days, onOpen, meta, range],
  );

  const { resize, onResetWidths } = useCannWidths('keywords', columns);
  const total = list?.meta.total;
  const cut = useMemo(() => truncation(rows.length, total), [rows.length, total]);
  const exportSpec = useMemo((): ExportSpec | null => {
    if (read.status !== 'ready' || visible.length === 0 || meta === undefined) return null;
    return {
      fileName: exportFileName(state, meta.date_to),
      rows: visible.length,
      truncated: cut,
      build: () =>
        keywordTable(visible, {
          header: headerWords(KEYWORD_COLUMNS, (key) => t(`export.keywordColumns.${key}`)),
          status: (verdict) => t(`verdict.${messageKey(verdict)}.label`),
          earlySign: (early) => t(early ? 'export.yes' : 'export.no'),
          evidence: (row) => {
            const line = evidenceLine(row, meta);
            return t(`line.${line.key}`, line.values);
          },
        }),
    };
  }, [read.status, visible, state, meta, cut, t]);
  useExportSpec(exportSpec, onExportChange);

  const controls = (
    <PressedGroup<KeywordShow>
      label={t('show.label')}
      value={show}
      onValueChange={(next) => set({ show: next })}
      items={KEYWORD_SHOWS.map((value) => ({
        value,
        label: t(`show.${value}`),
        count: counts === undefined ? undefined : formatInteger(chipCount(value, counts)),
      }))}
    />
  );

  const searching = state.search !== '';
  let body: ReactNode;
  if (read.status === 'loading') {
    body = <BoardTableSkeleton columns={columns} flexMin={FLEX_MIN} />;
  } else if (read.status === 'error') {
    body = <ReadError read={read} />;
  } else if ((counts?.all ?? 0) === 0) {
    body = (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={t('states.noKeywordsTitle')}
        reason={t('states.noKeywordsReason')}
        primaryAction={
          <LinkButton render={<Link href={props.keywordsHref} />} size="sm">
            {t('states.addKeywords')}
          </LinkButton>
        }
      />
    );
  } else if (visible.length === 0) {
    body =
      !searching && show !== 'all' ? (
        <EmptyState
          variant="table"
          headingLevel={2}
          title={t('keywordTable.emptyTitle')}
          reason={t('keywordTable.emptyReason', { days: state.days })}
          primaryAction={
            <Button variant="secondary" size="sm" onClick={() => set({ show: 'all' })}>
              {t('keywordTable.showAll')}
            </Button>
          }
        />
      ) : (
        <EmptyState
          variant="table"
          headingLevel={2}
          title={t('keywordTable.noMatchTitle')}
          reason={t('keywordTable.noMatchSearch', { query: state.search })}
          primaryAction={
            <Button variant="secondary" size="sm" onClick={() => props.onSearchChange('')}>
              {t('keywordTable.clearSearch')}
            </Button>
          }
        />
      );
  } else {
    body = (
      <BoardTable<CannKeyword>
        caption={t('keywordTable.caption')}
        columns={columns}
        rows={visible}
        rowId={(row) => row.tracked_keyword_id}
        rowLabel={(row) => t('keywordTable.rowLabel', { keyword: row.keyword })}
        onOpen={(row, opener) => onOpen(row, opener)}
        activeId={props.activeId}
        sort={sort}
        onSortChange={setSort}
        flexMin={FLEX_MIN}
        busy={read.refetching}
        resize={resize}
      />
    );
  }

  const early = counts?.insufficient ?? 0;
  const deep = counts?.too_deep ?? 0;
  const footer =
    list === undefined
      ? null
      : [
          t('keywordTable.footer', { count: visible.length }),
          ...(early > 0 ? [t('keywordTable.tooEarly', { count: early })] : []),
          ...(deep > 0 ? [t('keywordTable.tooDeep', { count: deep })] : []),
        ].join(' · ');
  const wait = list === undefined || counts === undefined ? null : tooEarly(counts, list.meta);
  const above =
    wait === null ? undefined : (
      <div className="shrink-0 px-3 pt-3">
        <Banner
          tone="neutral"
          placement="region"
          message={t(wait.days === null ? 'keywordTable.tooEarlyDone' : 'keywordTable.tooEarlyLine', {
            collected: wait.collected,
            min: wait.min,
            days: wait.days ?? 0,
          })}
        />
      </div>
    );
  return (
    <CannPanel
      search={props.search}
      onSearchChange={props.onSearchChange}
      searchPlaceholder={t('search.keywords')}
      controls={controls}
      above={above}
      notice={
        cut === null
          ? null
          : t('keywordTable.truncated', { read: formatInteger(cut.read), total: formatInteger(cut.total) })
      }
      onResetWidths={onResetWidths}
      refetching={read.refetching}
      footerText={footer}
      updated={
        list === undefined
          ? null
          : t('keywordTable.updated', { date: formatBusinessDate(list.meta.date_to, { withYear: false }) })
      }
    >
      {body}
    </CannPanel>
  );
}

/** How many of the site's pages rank for the keyword; the button opens the list of them. */
function UrlsCell({
  row,
  days,
  onOpen,
}: {
  row: CannKeyword;
  days: number;
  onOpen: KeywordViewProps['onOpen'];
}): ReactElement {
  const t = useTranslations('cannibalization.cells');
  // A keyword whose pages all have fewer ranked checks than the table counts still lists them
  const pages = namedPages(row);
  if (pages.length === 0) return <NoValue kind="page" />;
  return (
    <PagesPopover
      row={row}
      days={days}
      triggerLabel={t('pagesLabel', {
        keyword: row.keyword,
        count: pages.length,
        pages: pages.map((page) => t('pageLabel', { letter: page.letter, path: page.path })).join('; '),
      })}
      onDetails={() => onOpen(row, null, PAGES_TAB)}
      summary={<span className="num text-foreground">{formatInteger(pages.length)}</span>}
    />
  );
}
