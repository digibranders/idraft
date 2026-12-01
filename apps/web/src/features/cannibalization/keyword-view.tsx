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
  effectiveShow,
  evidenceLine,
  filterKeywords,
  hiddenPages,
  KEYWORD_SHOWS,
  messageKey,
  namedPages,
  pagesColumnWidth,
  SEVERITY,
  sortRows,
  tooEarly,
  truncation,
  type CannState,
  type KeywordShow,
} from './cann-model';
import { EarlySignBadge, HistoryStrip, KeywordCell, NoValue, PageChip, VerdictBadge } from './cann-parts';
import type { CannRead } from './cann-reads';
import { PairChip, ReadError, useCannWidths, ViewSwitch } from './cann-view-parts';
import { PagesPopover } from './pages-popover';
import { PressedGroup } from '@/components/app/filters/pressed-group';
import { Banner } from '@/components/app/status/banner';
import { EmptyState } from '@/components/app/status/empty-state';
import { BoardTable, BoardTableSkeleton, type BoardColumn, type BoardSort } from '@/components/app/table/board-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LinkButton } from '@/components/ui/link-button';
import { Tooltip } from '@/components/ui/tooltip';
import type { CannConflictList, CannKeyword } from '@/lib/api/types';
import { formatBusinessDate, formatInteger } from '@/lib/format';

export interface KeywordViewProps {
  read: CannRead<CannConflictList>;
  state: CannState;
  set: (patch: Partial<CannState>) => void;
  tabs: ReactNode;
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
/** The inspector's tab that lists the keyword's pages. */
const PAGES_TAB = 'pages';
const DEFAULT_SORT: BoardSort = { key: 'status', dir: 'desc' };
const NO_ROWS: readonly CannKeyword[] = [];

const SORT_VALUE: Readonly<Record<string, (row: CannKeyword) => string | number>> = {
  keyword: (row) => row.keyword,
  status: (row) => SEVERITY[row.verdict] * 1e7 + (row.volume ?? 0),
  rank: (row) => row.current_rank ?? 1000,
  volume: (row) => row.volume ?? 0,
};

const byVolume = (a: CannKeyword, b: CannKeyword): number =>
  (b.volume ?? 0) - (a.volume ?? 0) || a.keyword.localeCompare(b.keyword);

/** By keyword (docs/33 section 7.2): the keywords with the verdict, the pages, the figures and the history strip. */
export function KeywordView(props: KeywordViewProps): ReactElement {
  const t = useTranslations('cannibalization');
  const { read, state, set, onOrderChange, onOpen, onExportChange } = props;
  const [sort, setSort] = useState<BoardSort>(DEFAULT_SORT);
  const list = read.data;
  const rows = list?.items ?? NO_ROWS;
  const counts = list?.counts;
  // With no conflict, the table lists the early signs and their chip is the active one
  const show = effectiveShow(state.show, counts);
  const visible = useMemo(() => {
    const filtered = filterKeywords(rows, { ...state, show });
    const value = SORT_VALUE[sort.key] ?? SORT_VALUE.status;
    return value === undefined ? filtered : sortRows(filtered, sort.dir, value, byVolume);
  }, [rows, state, show, sort]);
  useEffect(() => {
    onOrderChange(visible.map((row) => row.tracked_keyword_id));
  }, [visible, onOrderChange]);

  const pagesWidth = useMemo(() => pagesColumnWidth(rows), [rows]);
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
        width: 168,
        sortKey: 'keyword',
        cell: (row) => <KeywordCell row={row} />,
      },
      {
        id: 'status',
        header: t('columns.status'),
        tip: t('tips.status'),
        width: 112,
        sortKey: 'status',
        cell: (row) =>
          // One badge: an early sign is still too early for a verdict, and its tooltip says so
          row.early_sign ? <EarlySignBadge /> : <VerdictBadge verdict={row.verdict} />,
      },
      {
        id: 'pages',
        header: t('columns.pages'),
        tip: t('tips.pages'),
        width: pagesWidth,
        cell: (row) => <PagesCell row={row} days={state.days} onOpen={onOpen} />,
      },
      {
        id: 'evidence',
        header: t('columns.evidence'),
        tip: t('tips.evidence'),
        width: null,
        cell: (row) => {
          const line = meta === undefined ? null : evidenceLine(row, meta, 'letter');
          return line === null ? null : (
            <span className="line-clamp-2 whitespace-normal text-foreground-secondary">
              {t(`line.${line.key}`, line.values)}
            </span>
          );
        },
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
        id: 'volume',
        header: t('columns.volume'),
        tip: t('tips.volume'),
        width: 76,
        sortKey: 'volume',
        cellClassName: 'num text-foreground-secondary',
        cell: (row) => (row.volume === null ? <NoValue kind="volume" /> : formatInteger(row.volume)),
      },
      {
        id: 'history',
        header: t('columns.history'),
        tip: t('tips.history'),
        width: HISTORY_WIDTH,
        cell: (row) => <HistoryStrip row={row} range={range} className="w-full" />,
      },
    ],
    [t, pagesWidth, state.days, onOpen, meta, range],
  );

  const { resize, onResetWidths } = useCannWidths('keywords', columns);
  const total = list?.meta.total;
  const cut = useMemo(() => truncation(rows.length, total), [rows.length, total]);
  const exportSpec = useMemo((): ExportSpec | null => {
    if (read.status !== 'ready' || visible.length === 0 || meta === undefined) return null;
    return {
      table: 'keywords',
      fileName: exportFileName('keywords', state, meta.date_to),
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
    <>
      <ViewSwitch tab="cannibalization" view={state.view} onChange={(view) => set({ view, pair: '' })} />
      <PressedGroup<KeywordShow>
        label={t('show.label')}
        value={show}
        onValueChange={(next) => set({ show: next })}
        items={KEYWORD_SHOWS.map((value) => ({
          value,
          label: t(`show.${messageKey(value)}`),
          count: counts === undefined ? undefined : formatInteger(chipCount(value, counts)),
        }))}
      />
    </>
  );

  const pairIds = state.pair === '' ? [] : state.pair.split('|');
  const pairLabel = pairIds.map(
    (id) => rows.flatMap((row) => row.pages).find((page) => page.url_id === id)?.path ?? id,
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
    const plain = !searching && state.pair === '' && show !== 'all';
    body = plain ? (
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
        reason={
          state.pair === '' ? t('keywordTable.noMatchSearch', { query: state.search }) : t('keywordTable.noMatchPair')
        }
        primaryAction={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => (state.pair === '' ? props.onSearchChange('') : set({ pair: '' }))}
          >
            {state.pair === '' ? t('keywordTable.clearSearch') : t('keywordTable.clearPair')}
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
      tabs={props.tabs}
      search={props.search}
      onSearchChange={props.onSearchChange}
      searchPlaceholder={t('search.keywords')}
      controls={controls}
      above={above}
      summary={
        <PairChip
          pair={state.pair}
          onClear={() => set({ pair: '' })}
          label={t('pairFilter.text', { a: pairLabel[0] ?? '', b: pairLabel[1] ?? '' })}
        />
      }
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

function PagesCell({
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
  const shown = namedPages(row);
  const hidden = hiddenPages(row);
  const [first, second] = shown;
  if (first === undefined) return <NoValue kind="page" />;
  return (
    <PagesPopover
      row={row}
      days={days}
      triggerLabel={t('pagesLabel', {
        keyword: row.keyword,
        pages: [...shown, ...hidden.filter((page) => !shown.includes(page))]
          .map((page) => t('pageLabel', { letter: page.letter, path: page.path }))
          .join('; '),
      })}
      onDetails={() => onOpen(row, null, PAGES_TAB)}
      summary={
        <span className="flex min-w-0 items-center gap-3">
          <PageChip page={first} strong />
          {second === undefined ? null : <PageChip page={second} />}
          {hidden.length > 0 ? (
            <Tooltip
              content={hidden.map((page) => t('pageLabel', { letter: page.letter, path: page.path })).join('; ')}
              purpose="label"
            >
              <span className="inline-flex">
                <Badge>{t('more', { count: hidden.length })}</Badge>
              </span>
            </Tooltip>
          ) : null}
        </span>
      }
    />
  );
}
