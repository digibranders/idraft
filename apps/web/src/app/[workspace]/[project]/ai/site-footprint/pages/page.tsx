import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { SiteFootprintRoute } from '../site-footprint-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteFootprint');
  return { title: t('title') };
}

/** AI > Site footprint, Pages tab: `/[workspace]/[project]/ai/site-footprint/pages`. */
export default function SiteFootprintPagesPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/site-footprint/pages'>): Promise<ReactNode> {
  return SiteFootprintRoute({ params, tab: 'pages' });
}
