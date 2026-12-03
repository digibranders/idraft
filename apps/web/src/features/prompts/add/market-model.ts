import type { Route } from 'next';

import { isSlugShaped, projectPath } from '@/lib/routes/paths';

/** Pure part of the market fields of the Add prompts dialog: where the platform settings are. */

/**
 * The project's engine settings, from the address of the page the dialog is on (`/workspace/project/...`); the
 * dialog is given no slugs. `null` where the address names no project, which leaves the sentence without a link.
 */
export function engineSettingsHref(pathname: string | null): Route | null {
  const [workspace, project] = (pathname ?? '').split('/').filter((part) => part !== '');
  if (workspace === undefined || project === undefined || !isSlugShaped(workspace) || !isSlugShaped(project)) {
    return null;
  }
  return projectPath(workspace, project, '/settings/engines');
}
