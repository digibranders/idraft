'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TabContext } from '../tab-context';

/** The Pages tab. The Pages agent owns this file and the folder it sits in. */
export function PagesTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.tabs');
  return <section aria-label={t('pages')} data-platform={context.platform} />;
}
