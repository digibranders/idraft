import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { FanoutRoute } from '../fanout-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('fanout.page');
  return { title: t('title') };
}

/** AI > Fan-out queries, Pages tab: `/[workspace]/[project]/ai/fanout/pages`. */
export default function FanoutPagesPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/fanout/pages'>): Promise<ReactNode> {
  return FanoutRoute({ params, tab: 'pages' });
}
