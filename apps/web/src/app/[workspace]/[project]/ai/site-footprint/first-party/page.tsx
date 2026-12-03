import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { SiteFootprintRoute } from '../site-footprint-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteFootprint');
  return { title: t('title') };
}

/** AI > Site footprint, First-party reports tab: `/[workspace]/[project]/ai/site-footprint/first-party`. */
export default function SiteFootprintFirstPartyPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/site-footprint/first-party'>): Promise<ReactNode> {
  return SiteFootprintRoute({ params, tab: 'first-party' });
}
