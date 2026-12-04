import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { FanoutScreen, type FanoutTab } from '@/features/fanout';
import { projectsOfMembership } from '@/lib/projects/server';
import { requireMembership } from '@/lib/session/server';

/**
 * AI > Fan-out queries, all four tabs: the project shell serves loading and error; the page finds the project among
 * those the member can open, as Site footprint does. The tab, period, search, sort, filters and drawer live in the
 * address, so the page reads no search parameter.
 */
export async function FanoutRoute({
  params,
  tab,
}: {
  params: Promise<{ workspace: string; project: string }>;
  tab: FanoutTab;
}): Promise<ReactNode> {
  const { workspace, project } = await params;
  const { membership } = await requireMembership(workspace);
  const current = (await projectsOfMembership(membership)).find((candidate) => candidate.slug === project);
  if (current === undefined) notFound();
  return (
    <FanoutScreen
      workspaceId={membership.workspace.workspace_id}
      workspaceSlug={membership.workspace.slug}
      project={{
        id: current.project_id,
        slug: current.slug,
        name: current.name,
        timeZone: current.timezone,
        ownDomain: current.primary_domain?.registrable_domain ?? null,
      }}
      tab={tab}
    />
  );
}
