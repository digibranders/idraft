'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RankCard } from './rank-card';
import type { TabContext } from '../tab-context';
import { siteOf } from '../text';
import { formatInteger } from '@/lib/format';

/** The other sites AI cites in the answers that cite the brand: the field its pages compete in. */
export function DomainsCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const root = useTranslations('siteFootprint');
  const site = siteOf(context.brand, context.ownSite, root);
  const rows = context.overview.co_domains.map((entry) => ({
    id: entry.domain,
    label: entry.domain,
    own: false,
    value: {
      kind: 'value' as const,
      value: entry.answers,
      valueText: formatInteger(entry.answers),
      contextText: entry.owner === 'competitor' ? t('domains.competitor') : null,
    },
    accessibleText: t('domains.row', { label: entry.domain, answers: entry.answers }),
  }));
  return (
    <RankCard
      title={t('domains.title')}
      what={t('domains.what', { site })}
      how={t('domains.how')}
      caption={t('domains.title')}
      labelHeader={t('domains.label')}
      valueHeader={t('domains.answers')}
      contextHeader={t('domains.competitor')}
      rows={rows}
      emptyTitle={t('noRowsTitle')}
      emptyReason={t('noRowsReason', { site })}
      limit={8}
      refetching={refetching}
    />
  );
}
