'use client';

import type { ReactNode } from 'react';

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
    case 'prompts':
    case 'competition':
    case 'first-party':
      return null;
  }
}
