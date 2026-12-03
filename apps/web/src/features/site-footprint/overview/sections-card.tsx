'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RankCard } from './rank-card';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { formatInteger } from '@/lib/format';

/** Parts of the site, by folder, whose pages the answers cite. */
export function SectionsCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const root = useTranslations('siteFootprint');
  const site = siteOf(context.brand, context.ownSite, root);
  const rows = context.overview.sections.map((part) => ({
    id: part.label,
    label: part.label,
    own: true,
    value: {
      kind: 'value' as const,
      value: part.answers,
      valueText: formatInteger(part.answers),
      contextText: t('sections.pages', { count: part.pages }),
    },
    accessibleText: t('sections.row', { label: part.label, answers: part.answers, pages: part.pages }),
  }));
  return (
    <RankCard
      title={t('sections.title', { site })}
      what={t('sections.what', { site })}
      how={t('sections.how')}
      caption={t('sections.title', { site })}
      labelHeader={t('sections.label')}
      valueHeader={t('sections.answers')}
      contextHeader={t('sections.answers')}
      rows={rows}
      emptyTitle={t('noRowsTitle')}
      emptyReason={t('noRowsReason', { site })}
      limit={8}
      refetching={refetching}
    />
  );
}
