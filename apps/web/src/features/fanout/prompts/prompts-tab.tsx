'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { TabContext } from '../tab-context';

/** The Prompts tab. The Prompts agent owns this file and the folder it sits in. */
export function PromptsTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.tabs');
  return <section aria-label={t('prompts')} data-platform={context.platform} />;
}
