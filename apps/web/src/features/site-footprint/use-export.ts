'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { competitorsCsv, pagesCsv, promptsCsv } from './export';
import type { FootprintState } from './state';
import type { FootprintTab } from './tabs';
import { toast } from '@/components/ui/toast';
import { csvBlob, downloadBlob } from '@/lib/csv/csv-write';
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
): { exporting: boolean; run: () => void } {
  const t = useTranslations('siteFootprint');
  const queryClient = useQueryClient();
  const [exporting, setExporting] = useState(false);
  const { owner, search, sort } = state;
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
  return { exporting, run };
}
