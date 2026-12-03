'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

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

/**
 * The Overview tab: the eleven cards of WP-79 D-10 in a grid of two columns from lg, the coverage matrix across the full
 * width. Each card is a file of its own. Every chart has a table version, and the cards say what they count in their "i".
 */
export function OverviewTab({ context, refetching }: { context: TabContext; refetching: boolean }): ReactElement {
  const t = useTranslations('siteFootprint.overview');
  const props = { context, refetching };
  return (
    <CardInfoProvider>
      <section aria-label={t('label')} className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <AnswersTrendCard {...props} />
        <VolumeTrendCards {...props} />
        <PagesOwnerCard {...props} />
        <PlatformMixCard {...props} />
        <SectionsCard {...props} />
        <DemandBandsCard {...props} />
        <LastSeenCard {...props} />
        <TopPagesCard {...props} />
        <DomainsCard {...props} />
        <TopPromptsCard {...props} />
        <div className="lg:col-span-2">
          <CoverageCard {...props} />
        </div>
      </section>
    </CardInfoProvider>
  );
}
