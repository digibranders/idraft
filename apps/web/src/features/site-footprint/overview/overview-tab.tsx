'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import { AnswersTrendCard } from './answers-trend-card';
import { CoverageCard } from './coverage-card';
import { DemandBandsCard } from './demand-bands-card';
import { DomainsCard } from './domains-card';
import { LastSeenCard } from './last-seen-card';
import { PagesOwnerCard } from './pages-owner-card';
import { PlatformMixCard } from './platform-mix-card';
import { SectionsCard } from './sections-card';
import { TopPagesCard } from './top-pages-card';
import { TopPromptsCard } from './top-prompts-card';
import { VolumeTrendCards } from './volume-trend-card';
import type { TabContext } from '../tab-context';
import { CardInfoProvider } from '@/components/app/chart/card-info';

/** Columns of the 12 the card takes from lg up, as the design preview places its cards; a card fills its cell. */
const SPANS = { 5: 'lg:col-span-5', 7: 'lg:col-span-7', 12: 'lg:col-span-12' } as const;

function Cell({ span, children }: { span: keyof typeof SPANS; children: ReactNode }): ReactElement {
  return <div className={`${SPANS[span]} min-w-0 [&>section]:h-full`}>{children}</div>;
}

/**
 * The Overview tab: the eleven cards of WP-79 D-10 placed as the design preview places them (12 columns from lg, cards of 7 and 5), the
 * coverage matrix across the full width. Each card is a file of its own. Every chart has a table version, and the cards say what they count in their "i".
 */
export function OverviewTab({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const props = { context, refetching };
  const allPlatforms = context.state.platform === 'all';
  return (
    <CardInfoProvider>
      <section aria-label={t('label')} className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Cell span={7}>
          <AnswersTrendCard {...props} />
        </Cell>
        <Cell span={5}>
          <TopPagesCard {...props} />
        </Cell>
        <Cell span={7}>
          <VolumeTrendCards {...props} />
        </Cell>
        <Cell span={5}>
          <PagesOwnerCard {...props} />
        </Cell>
        <Cell span={5}>
          <DomainsCard {...props} />
        </Cell>
        <Cell span={7}>
          <SectionsCard {...props} />
        </Cell>
        <Cell span={5}>
          <DemandBandsCard {...props} />
        </Cell>
        <Cell span={7}>
          <LastSeenCard {...props} />
        </Cell>
        <Cell span={allPlatforms ? 7 : 12}>
          <TopPromptsCard {...props} />
        </Cell>
        {allPlatforms ? (
          <Cell span={5}>
            <PlatformMixCard {...props} />
          </Cell>
        ) : null}
        <Cell span={12}>
          <CoverageCard {...props} />
        </Cell>
      </section>
    </CardInfoProvider>
  );
}
