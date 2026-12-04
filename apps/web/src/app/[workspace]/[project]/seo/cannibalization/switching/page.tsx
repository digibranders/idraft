import { redirect } from 'next/navigation';

import { projectPath } from '@/lib/routes/paths';

/** The Switching tab is gone; a saved link to it opens Cannibalization. */
export default async function CannibalizationSwitchingPage({
  params,
}: PageProps<'/[workspace]/[project]/seo/cannibalization/switching'>): Promise<never> {
  const { workspace, project } = await params;
  redirect(projectPath(workspace, project, '/seo/cannibalization'));
}
