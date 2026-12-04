'use client';

import type { ReactNode } from 'react';

import { OverviewTab } from './overview/overview-tab';
import { PagesTab } from './pages/pages-tab';
import { PromptsTab } from './prompts/prompts-tab';
import { QueriesTab } from './queries/queries-tab';
import type { TabContext } from './tab-context';
import type { FanoutTab } from './tabs';

/** The body of a tab, once the overview is read. Each tab is its own folder; this only picks one. */
export function TabBody({ tab, context }: { tab: FanoutTab; context: TabContext }): ReactNode {
  switch (tab) {
    case 'overview':
      return <OverviewTab context={context} />;
    case 'queries':
      return <QueriesTab context={context} />;
    case 'prompts':
      return <PromptsTab context={context} />;
    case 'pages':
      return <PagesTab context={context} />;
  }
}
