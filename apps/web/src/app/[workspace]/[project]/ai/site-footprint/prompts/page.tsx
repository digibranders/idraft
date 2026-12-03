import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { SiteFootprintRoute } from '../site-footprint-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteFootprint');
  return { title: t('title') };
}

/** AI > Site footprint, Prompts tab: `/[workspace]/[project]/ai/site-footprint/prompts`. */
export default function SiteFootprintPromptsPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/site-footprint/prompts'>): Promise<ReactNode> {
  return SiteFootprintRoute({ params, tab: 'prompts' });
}
