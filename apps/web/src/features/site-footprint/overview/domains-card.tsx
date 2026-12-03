'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { RankCard } from './rank-card';
import { shareOf } from './share';
import type { TabContext } from '../tab-context';
import { tabHref } from '../tab-href';
import { siteOf } from '../text';
import { TextLink } from '@/components/ui/text-link';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

/** The other sites AI cites in the answers that cite the brand: the field its pages compete in. */
export function DomainsCard({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const root = useTranslations('siteFootprint');
  const site = siteOf(context.brand, context.ownSite, root);
  const address = useSearchParams().toString();
  const { strip } = context.overview;
  const rows = context.overview.co_domains.map((entry) => ({
    id: entry.domain,
    label: entry.domain,
    own: false,
    value: {
      kind: 'value' as const,
      value: entry.answers,
      valueText: shareOf(entry.answers, strip).text,
      contextText: entry.owner === 'competitor' ? t('domains.competitor') : null,
    },
    accessibleText: t('domains.row', {
      label: entry.domain,
      answers: entry.answers,
      share: shareOf(entry.answers, strip).percent,
      site,
    }),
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
      footer={
        strip === null ? undefined : (
          <TextLink
            render={<Link href={tabHref(context.workspaceSlug, context.projectSlug, 'competition', address)} />}
          >
            {t('domains.all', { count: strip.other_domains })}
          </TextLink>
        )
      }
      refetching={refetching}
    />
  );
}
