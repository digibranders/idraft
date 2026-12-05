'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { competitorsCsv, pagesCsv, promptsCsv } from './export';
import type { FootprintState } from './state';
import type { FootprintTab } from './tabs';
import { toast } from '@/components/ui/toast';
import { csvBlob, downloadBlob } from '@/lib/csv/csv-write';
import { sheetFromTable, sumOf } from '@/lib/export/infer-columns';
import { saveWorkbook } from '@/lib/export/save-workbook';
import { useExportLabels, useExportWords } from '@/lib/export/use-export-words';
import type { ExportKpi } from '@/lib/export/workbook-types';
import {
  competitionQuery,
  pagesQuery,
  promptsQuery,
  type FootprintProject,
  type ScopeQuery,
} from '@/lib/site-footprint/queries';

/** Pages fetched one request each, the API's page of 200 at most; a read of a whole list stops when its total is reached. */
const MAX_ROWS = 5000;

interface PagedRows<Row> {
  data: Row[];
  page: { total: number };
}

async function allRows<Row>(read: (offset: number) => Promise<PagedRows<Row>>): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const page = await read(rows.length);
    rows.push(...page.data);
    if (page.data.length === 0 || rows.length >= page.page.total || rows.length >= MAX_ROWS) return rows;
  }
}

/**
 * Export of the table on screen: Pages and Overview write the pages list, Prompts the prompts, Competition the
 * competitors. The list is read again whole (not only the rows paged in), in the order and search on screen.
 */
export function useFootprintExport(
  project: FootprintProject,
  scope: ScopeQuery,
  state: FootprintState,
  tab: FootprintTab,
): { exporting: boolean; run: () => void; runWorkbook: () => void } {
  const t = useTranslations('siteFootprint');
  const queryClient = useQueryClient();
  const [exporting, setExporting] = useState(false);
  const { owner, search, sort } = state;
  const words = useExportWords();
  const labels = useExportLabels();
  const run = useCallback((): void => {
    setExporting(true);
    const work = async (): Promise<{ table: ReturnType<typeof pagesCsv>; file: string }> => {
      if (tab === 'prompts') {
        const rows = await allRows((offset) =>
          queryClient.fetchQuery({
            ...promptsQuery(project, { ...scope, q: search, sort: sort ?? '-volume', offset }),
            staleTime: 0,
          }),
        );
        return { table: promptsCsv(rows, t), file: t('export.promptsFile') };
      }
      if (tab === 'competition') {
        const read = await queryClient.fetchQuery({ ...competitionQuery(project, scope), staleTime: 0 });
        return { table: competitorsCsv(read.competitors, t), file: t('export.competitionFile') };
      }
      const rows = await allRows((offset) =>
        queryClient.fetchQuery({
          ...pagesQuery(project, {
            ...scope,
            scope: tab === 'pages' ? owner : 'own',
            q: tab === 'pages' ? search : '',
            sort: (tab === 'pages' ? sort : null) ?? '-answers',
            offset,
          }),
          staleTime: 0,
        }),
      );
      return { table: pagesCsv(rows, t), file: t('export.pagesFile') };
    };
    work()
      .then(({ table, file }) => {
        downloadBlob(csvBlob(table), `${file}.csv`);
        toast({ type: 'success', title: t('toolbar.exportDone', { count: table.rows.length }) });
      })
      .catch(() => toast({ type: 'error', title: t('toolbar.exportFailed') }))
      .finally(() => setExporting(false));
  }, [queryClient, project, scope, owner, search, sort, tab, t]);
  /** The workbook holds the three lists as sheets, each read whole in the order and search of its tab. */
  const runWorkbook = useCallback((): void => {
    setExporting(true);
    const work = async (): Promise<number> => {
      const onPages = tab === 'pages';
      const pages = pagesCsv(
        await allRows((offset) =>
          queryClient.fetchQuery({
            ...pagesQuery(project, {
              ...scope,
              scope: onPages ? owner : 'own',
              q: onPages ? search : '',
              sort: (onPages ? sort : null) ?? '-answers',
              offset,
            }),
            staleTime: 0,
          }),
        ),
        t,
      );
      const onPrompts = tab === 'prompts';
      const prompts = promptsCsv(
        await allRows((offset) =>
          queryClient.fetchQuery({
            ...promptsQuery(project, {
              ...scope,
              q: onPrompts ? search : '',
              sort: (onPrompts ? sort : null) ?? '-volume',
              offset,
            }),
            staleTime: 0,
          }),
        ),
        t,
      );
      const read = await queryClient.fetchQuery({ ...competitionQuery(project, scope), staleTime: 0 });
      const competitors = competitorsCsv(read.competitors, t);
      const count = (label: string, table: { rows: readonly unknown[] }): ExportKpi => ({
        label,
        value: table.rows.length,
      });
      await saveWorkbook(
        {
          context: [],
          words,
          sheets: [
            sheetFromTable(t('tabs.pages'), pages, {
              kinds: { 0: 'url', 3: 'integer', 4: 'integer', 5: 'date', 6: 'date', 7: 'list' },
              kpis: [
                count(t('tabs.pages'), pages),
                { label: t('export.answers'), value: sumOf(pages, 3) },
                { label: t('export.volume'), value: sumOf(pages, 4) },
              ],
            }),
            sheetFromTable(t('tabs.prompts'), prompts, {
              kinds: { 1: 'tag', 2: 'integer', 3: 'integer', 4: 'integer', 5: 'date', 6: 'date', 7: 'list' },
              kpis: [
                count(t('tabs.prompts'), prompts),
                { label: t('export.pagesCited'), value: sumOf(prompts, 3) },
                { label: t('export.citations'), value: sumOf(prompts, 4) },
              ],
            }),
            sheetFromTable(t('tabs.competition'), competitors, {
              kinds: { 1: 'tag', 2: 'integer', 3: 'integer' },
              kpis: [
                count(t('export.competitor'), competitors),
                { label: t('export.answers'), value: sumOf(competitors, 2) },
              ],
            }),
          ],
        },
        `${t('export.workbookFile')}.xlsx`,
      );
      return pages.rows.length + prompts.rows.length + competitors.rows.length;
    };
    work()
      .then((count) => toast({ type: 'success', title: t('toolbar.exportDone', { count }) }))
      .catch(() => toast({ type: 'error', title: labels.failed }))
      .finally(() => setExporting(false));
  }, [queryClient, project, scope, owner, search, sort, tab, t, words, labels]);
  return { exporting, run, runWorkbook };
}
