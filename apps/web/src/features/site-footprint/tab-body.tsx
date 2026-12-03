'use client';

import type { ReactNode } from 'react';

import { CompetitionTab } from './competition/competition-tab';
import { FirstPartyTab } from './first-party/first-party-tab';
import { PagesTab } from './pages/pages-tab';
import { PromptsTab } from './prompts/prompts-tab';
import { OverviewTab } from './overview/overview-tab';
import type { TabContext } from './tab-context';
import type { FootprintTab } from './tabs';

/** The body of a tab, once the page state is `ready`. Each tab is its own folder; this only picks one. */
export function TabBody({
  tab,
  context,
  refetching,
}: {
  tab: FootprintTab;
  context: TabContext;
  refetching: boolean;
}): ReactNode {
  switch (tab) {
    case 'overview':
      return <OverviewTab context={context} refetching={refetching} />;
    case 'pages':
      return <PagesTab context={context} />;
    case 'prompts':
      return <PromptsTab context={context} />;
    case 'competition':
      return <CompetitionTab context={context} />;
    case 'first-party':
      return <FirstPartyTab context={context} />;
  }
}
