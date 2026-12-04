'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TabContext } from '../tab-context';

/** The Overview tab. The Overview agent owns this file and the folder it sits in. */
export function OverviewTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.tabs');
  return <section aria-label={t('overview')} data-platform={context.platform} />;
}
