import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { SiteFootprintRoute } from '../site-footprint-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteFootprint');
  return { title: t('title') };
}

/** AI > Site footprint, Competition tab: `/[workspace]/[project]/ai/site-footprint/competition`. */
export default function SiteFootprintCompetitionPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/site-footprint/competition'>): Promise<ReactNode> {
  return SiteFootprintRoute({ params, tab: 'competition' });
}
