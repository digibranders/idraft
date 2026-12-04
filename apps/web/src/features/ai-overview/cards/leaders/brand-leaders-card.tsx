'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { useBrandLeaders } from './data/use-brand-leaders';
import { boardOf, drawnRows, trackedSlots, type LeaderRow } from './model/leader-rows';
import { LeaderBars, type LeaderBarRow } from './parts/leader-bars';
import { useFrameState } from '../competitors/parts/frame-state';
import { useCardExport } from '../engines/use-card-seams';
import { useOpenCompetitor } from '../../competitor-drawer/open-competitor';
import { useOverview } from '../../overview-context';
import { useScopeUnavailable } from '../../states/scope-unavailable';
import { BarListTable, barListCsv, type BarListProps, type ComparisonRow } from '@/components/app/chart/bar-list';
import { ChartFrame } from '@/components/app/chart/chart-frame';
import type { CardProps } from '@/features/layouts';
import { engineLabel } from '@/lib/layouts';
import { formatInteger, formatList, formatPercent } from '@/lib/format';
import { projectEntitiesQuery } from '@/lib/entities/project-entities';

/** What a card counts: the answers that name a brand, or the answers that recommend it. */
export type LeaderMeasure = 'mentions' | 'recommendations';

/** The brands a "top" card lists; the own brand is added under them when it is outside them. */
const LIMIT = 10;
const LEADERS_IN_SUMMARY = 3;

const NAMESPACE = {
  mentions: 'aiOverview.leaders.topMentionedBrands',
  recommendations: 'aiOverview.leaders.topRecommendedBrands',
} as const;

/**
 * The shared card of Top mentioned brands and Top recommended brands: every brand the answers of the page scope
 * name (or recommend), not only the tracked ones, ten of them, with yours marked and, when you are outside the ten,
 * added under them with your rank. A share is the brand's count over the counts of every brand. A tracked
 * competitor's name opens its drawer; a name you do not track is text.
 */
export function BrandLeadersCard({ item, live, measure }: CardProps & { measure: LeaderMeasure }): ReactElement {
  const t = useTranslations(NAMESPACE[measure]);
  const common = useTranslations('aiOverview.leaders.common');
  const { workspaceId, project } = useOverview();
  const open = useOpenCompetitor();
  const unavailable = useScopeUnavailable(t('title'));
  const { current, platforms } = useBrandLeaders({ measure, limit: LIMIT, subscribed: live });
  const entities = useQuery(projectEntitiesQuery({ workspaceId, projectId: project.id }));
  const slots = useMemo(() => trackedSlots(entities.data?.data ?? null), [entities.data]);

  const response = current.data;
  const board = response === undefined ? null : boardOf(response);
  const base = useFrameState({
    subject: t('subject'),
    read: current,
    previous: null,
    previousEmpty: false,
    engine: null,
    situation: board !== null && board.total === 0 ? { kind: 'no_answers' } : { kind: 'ready' },
  });
  const frame = platforms.length === 0 ? ({ status: 'empty', empty: unavailable } as const) : base;
  const shown = frame.status === 'ready' || frame.status === 'refetching';

  const rows = board === null ? [] : drawnRows(board);
  const labelOf = (row: LeaderRow): string => (row.kind === 'own' ? common('you', { name: row.label }) : row.label);
  const total = board?.total ?? 0;
  const barRows: LeaderBarRow[] = rows.map((row, index) => {
    const value = formatPercent(row.share, { decimals: 0 });
    const outside = row.kind === 'own' && index > 0 && row.rank > (board?.rows.length ?? 0);
    return {
      id: row.id,
      label: labelOf(row),
      kind: row.kind,
      slot: row.entityId === null ? null : (slots.get(row.entityId) ?? null),
      value: row.share,
      valueText: value,
      note: outside ? common('rank', { rank: row.rank }) : null,
      tip: t('rowTip', {
        name: row.label,
        value,
        count: formatInteger(row.count),
        total: formatInteger(total),
        rank: row.rank,
        ranked: board?.ranked ?? 0,
      }),
      openLabel: common('open', { name: row.label }),
      entityId: row.entityId,
      separated: outside,
    };
  });
  const tableRows: ComparisonRow[] = rows.map((row) => ({
    id: row.id,
    label: labelOf(row),
    own: row.kind === 'own',
    value: {
      kind: 'value',
      value: row.share,
      valueText: formatPercent(row.share, { decimals: 0 }),
      contextText: t('countOf', { count: formatInteger(row.count), total: formatInteger(total) }),
    },
    accessibleText: t('rowText', { name: row.label, value: formatPercent(row.share, { decimals: 0 }), rank: row.rank }),
  }));
  const tableProps: BarListProps = {
    mode: 'comparison',
    rows: tableRows,
    caption: t('caption'),
    labelHeader: t('labelHeader'),
    valueHeader: t('valueHeader'),
    contextHeader: t('contextHeader'),
    limit: tableRows.length,
  };
  const csv = barListCsv(tableProps, () => '');
  const kindWords = { own: common('kindOwn'), tracked: common('kindTracked'), other: common('kindOther') } as const;
  const exportCsv = {
    header: [...csv.header, common('rankHeader'), common('kindHeader')],
    rows: csv.rows.map((row, index) => [
      ...row,
      rows[index]?.rank ?? null,
      rows[index] === undefined ? null : kindWords[rows[index].kind],
    ]),
  };
  useCardExport(item.id, () => {
    if (frame.status === 'loading' || frame.status === 'error') return null;
    return { id: item.id, header: exportCsv.header, rows: exportCsv.rows };
  });

  const coverage = response?.meta.coverage;
  const unread = coverage === undefined ? 0 : coverage.answers - coverage.read;
  // Your own row, drawn under the ten, is not one of the brands left out
  const hidden = board === null ? 0 : board.ranked - rows.length;
  const leaders = formatList(
    rows.slice(0, LEADERS_IN_SUMMARY).map((row) => `${row.label} ${formatPercent(row.share, { decimals: 0 })}`),
  );
  return (
    <ChartFrame
      kind="html"
      keepHeaderWhenEmpty
      variant="panel"
      height={280}
      title={t('title')}
      meta={shown && board !== null ? t('meta', { total: formatInteger(board.total) }) : null}
      info={{ what: t('info.what'), how: t('info.how') }}
      summary={board === null || rows.length === 0 ? t('summaryNone') : t('summary', { list: leaders })}
      footnote={
        board === null ? undefined : (
          <div className="flex flex-col gap-1">
            <p>
              {t('platforms', {
                list: formatList(platforms.map((code) => engineLabel(code) ?? code)),
                count: platforms.length,
              })}
            </p>
            {unread > 0 ? (
              <p>
                {t('coverage', {
                  read: formatInteger(coverage?.read ?? 0),
                  answers: formatInteger(coverage?.answers ?? 0),
                })}
              </p>
            ) : null}
            {hidden > 0 ? <p>{t('moreRows', { count: hidden })}</p> : null}
          </div>
        )
      }
      body={<LeaderBars rows={barRows} caption={t('caption')} onOpen={open} />}
      table={<BarListTable {...tableProps} />}
      menu={{ fileName: t('fileName'), csv: exportCsv }}
      {...frame}
    />
  );
}
