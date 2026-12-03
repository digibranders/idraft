'use client';

import type { ReactNode } from 'react';

import type { TabContext } from './tab-context';
import type { FootprintTab } from './tabs';

/** The body of a tab, once the page state is `ready`. Each tab is its own folder; this only picks one. */
export function TabBody({ tab }: { tab: FootprintTab; context: TabContext }): ReactNode {
  switch (tab) {
    case 'overview':
    case 'pages':
    case 'prompts':
    case 'competition':
    case 'first-party':
      return null;
  }
}
