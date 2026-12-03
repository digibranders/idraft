'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RankCard } from './rank-card';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { formatCompact, formatInteger } from '@/lib/format';

/** The pages of the brand that the answers cite most often. */
export function TopPagesCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const root = useTranslations('siteFootprint');
  const site = siteOf(context.brand, context.ownSite, root);
  const title = t('topPages.title', { own: String(context.own), domain: context.brand });
  const rows = context.overview.top_pages.map((page) => ({
    id: page.id,
    label: page.path,
    own: true,
    value: {
      kind: 'value' as const,
      value: page.answers,
      valueText: formatInteger(page.answers),
      // Modeled volume is not added across platforms: under All platforms a row has none
      contextText: page.volume === null ? null : t('topPages.context', { volume: formatCompact(page.volume) }),
    },
    accessibleText: t('topPages.row', { label: page.path, answers: page.answers }),
  }));
  return (
    <RankCard
      title={title}
      what={t('topPages.what')}
      how={t('topPages.how')}
      caption={title}
      labelHeader={t('topPages.label')}
      valueHeader={t('topPages.value')}
      contextHeader={root('measures.volume.label')}
      rows={rows}
      emptyTitle={t('noRowsTitle')}
      emptyReason={t('noRowsReason', { site })}
      limit={5}
      refetching={refetching}
    />
  );
}
