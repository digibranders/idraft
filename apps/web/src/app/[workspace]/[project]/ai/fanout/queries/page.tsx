import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { FanoutRoute } from '../fanout-route';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('fanout.page');
  return { title: t('title') };
}

/** AI > Fan-out queries, Fan-out queries tab: `/[workspace]/[project]/ai/fanout/queries`. */
export default function FanoutQueriesPage({
  params,
}: PageProps<'/[workspace]/[project]/ai/fanout/queries'>): Promise<ReactNode> {
  return FanoutRoute({ params, tab: 'queries' });
}
