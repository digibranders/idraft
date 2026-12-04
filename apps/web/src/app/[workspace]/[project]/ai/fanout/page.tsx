import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { FanoutRoute } from './fanout-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('fanout.page');
  return { title: t('title') };
}

/** AI > Fan-out queries, Overview tab: `/[workspace]/[project]/ai/fanout`. */
export default function FanoutOverviewPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/fanout'>): Promise<ReactNode> {
  return FanoutRoute({ params, tab: 'overview' });
}
