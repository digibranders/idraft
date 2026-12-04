import type { Route } from 'next';

import { tabPath, type FanoutTab } from './tabs';
import { projectPath, withQuery } from '@/lib/routes/paths';

/** Address keys that belong to one tab: the search, the sort, the filters and the open drawer do not travel. */
const TAB_ONLY_KEYS = ['inspect', 'itab', 'q', 'sort', 'own', 'level', 'role'] as const;

/** The path of a tab of the page. The date range in `address` goes with it. */
export function tabHref(workspaceSlug: string, projectSlug: string, tab: FanoutTab, address: string): Route {
  const query = new URLSearchParams(address);
  for (const key of TAB_ONLY_KEYS) query.delete(key);
  return withQuery(projectPath(workspaceSlug, projectSlug, `/ai/fanout${tabPath(tab)}`), query.toString());
}
