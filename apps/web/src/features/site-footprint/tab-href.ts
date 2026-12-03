import { tabPath, type FootprintTab } from './tabs';
import type { Route } from 'next';

import { projectPath, withQuery } from '@/lib/routes/paths';

/** Address keys that belong to one tab: the search, the sort, the owner filter and the open drawer do not travel. */
const TAB_ONLY_KEYS = ['inspect', 'itab', 'q', 'sort', 'owner'] as const;

/** The path of a tab of the page. The brand and the platform in `address` go with it. */
export function tabHref(workspaceSlug: string, projectSlug: string, tab: FootprintTab, address: string): Route {
  const query = new URLSearchParams(address);
  for (const key of TAB_ONLY_KEYS) query.delete(key);
  return withQuery(projectPath(workspaceSlug, projectSlug, `/ai/site-footprint${tabPath(tab)}`), query.toString());
}
