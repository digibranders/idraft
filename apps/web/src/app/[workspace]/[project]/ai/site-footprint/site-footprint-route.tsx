import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { SiteFootprintScreen, type FootprintTab } from '@/features/site-footprint';
import { projectsOfMembership } from '@/lib/projects/server';
import { requireMembership } from '@/lib/session/server';

/**
 * AI > Site footprint, all five tabs (WP-79 D-1): the project shell serves loading and error; the page finds the project
 * among those the member can open, as Citations does. The tab, brand, platform, search and drawer live in the address,
 * so the page reads no search parameter.
 */
export async function SiteFootprintRoute({
  params,
  tab,
}: {
  params: Promise<{ workspace: string; project: string }>;
  tab: FootprintTab;
}): Promise<ReactNode> {
  const { workspace, project } = await params;
  const { membership } = await requireMembership(workspace);
  const current = (await projectsOfMembership(membership)).find((candidate) => candidate.slug === project);
  if (current === undefined) notFound();
  return (
    <SiteFootprintScreen
      workspaceId={membership.workspace.workspace_id}
      workspaceSlug={membership.workspace.slug}
      project={{ id: current.project_id, slug: current.slug, name: current.name, timeZone: current.timezone }}
      tab={tab}
    />
  );
}
