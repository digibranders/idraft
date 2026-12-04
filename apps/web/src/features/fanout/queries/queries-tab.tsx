'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TabContext } from '../tab-context';

/** The Fan-out queries tab. The Fan-out queries agent owns this file and the folder it sits in. */
export function QueriesTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.tabs');
  return <section aria-label={t('queries')} data-platform={context.platform} />;
}
