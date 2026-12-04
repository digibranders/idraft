import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { CannKeywordInspector, CannScreen } from '@/features/cannibalization';
import { projectsOfMembership } from '@/lib/projects/server';
import { requireMembership } from '@/lib/session/server';

/**
 * SEO > Cannibalization (docs/33 section 7): the project shell serves loading and error; the page finds the project
 * among those the member can open. The scope and the filters live in the address, so the page reads no search
 * parameter. The keyword inspector is composed here, as the Citations route does for its drawers.
 */
export async function CannibalizationRoute({
  params,
}: {
  params: Promise<{ workspace: string; project: string }>;
}): Promise<ReactNode> {
  const { workspace, project } = await params;
  const { membership } = await requireMembership(workspace);
  const current = (await projectsOfMembership(membership)).find((candidate) => candidate.slug === project);
  if (current === undefined) notFound();
  return (
    <CannScreen
      workspaceId={membership.workspace.workspace_id}
      workspaceSlug={membership.workspace.slug}
      project={{ id: current.project_id, slug: current.slug, name: current.name }}
      keywordInspector={
        <CannKeywordInspector
          workspaceId={membership.workspace.workspace_id}
          workspaceSlug={membership.workspace.slug}
          projectId={current.project_id}
          projectSlug={current.slug}
        />
      }
    />
  );
}
