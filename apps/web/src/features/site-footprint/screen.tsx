import type { ReactNode } from 'react';

import type { FootprintTab } from './tabs';

export interface SiteFootprintScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: { id: string; slug: string; name: string };
  tab: FootprintTab;
}

/** The Site footprint page; the shell, toolbar and tabs are built in the tasks that follow. */
export function SiteFootprintScreen({ tab }: SiteFootprintScreenProps): ReactNode {
  return <div data-tab={tab} />;
}
