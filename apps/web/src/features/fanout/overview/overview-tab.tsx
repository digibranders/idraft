'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import { AddedWordsCard } from './added-words-card';
import { BrandsCard } from './brands-card';
import { DomainsCard } from './domains-card';
import { OwnFunnelCard } from './own-funnel-card';
import { PerAnswerCard } from './per-answer-card';
import { PlatformsCard } from './platforms-card';
import { SearchedTrendCard } from './searched-trend-card';
import type { TabContext } from '../tab-context';
import { CardInfoProvider } from '@/components/app/chart/card-info';

/** Columns of the 12 the card takes from lg up; a card fills its cell. */
const SPANS = { 5: 'lg:col-span-5', 7: 'lg:col-span-7', 12: 'lg:col-span-12' } as const;

function Cell({ span, children }: { span: keyof typeof SPANS; children: ReactNode }): ReactElement {
  return <div className={`${SPANS[span]} min-w-0 [&>section]:h-full`}>{children}</div>;
}

/** The Overview tab: seven cards, each its own file, each with its own empty state and a table version. */
export function OverviewTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview');
  return (
    <CardInfoProvider>
      <section aria-label={t('label')} className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Cell span={7}>
          <SearchedTrendCard context={context} />
        </Cell>
        <Cell span={5}>
          <PerAnswerCard context={context} />
        </Cell>
        <Cell span={5}>
          <OwnFunnelCard context={context} />
        </Cell>
        <Cell span={7}>
          <BrandsCard context={context} />
        </Cell>
        <Cell span={5}>
          <AddedWordsCard context={context} />
        </Cell>
        <Cell span={7}>
          <DomainsCard context={context} />
        </Cell>
        <Cell span={12}>
          <PlatformsCard context={context} />
        </Cell>
      </section>
    </CardInfoProvider>
  );
}
