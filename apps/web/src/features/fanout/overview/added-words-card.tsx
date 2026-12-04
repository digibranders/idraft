'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { BarCard } from './bar-card';
import type { TabContext } from '../tab-context';
import { formatInteger } from '@/lib/format';

/** The words the platform adds to your prompts: how many fan-out queries hold each although none of the prompts do. */
export function AddedWordsCard({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('fanout.page.overview.addedWords');
  const { added_words: words, queries_scanned: scanned, totals } = context.overview;
  const capped = scanned < totals.distinct_queries;
  const rows = words.map((entry) => ({
    id: entry.word,
    label: `“${entry.word}”`,
    own: false,
    value: {
      kind: 'value' as const,
      value: entry.queries,
      valueText: formatInteger(entry.queries),
      contextText: null,
    },
    accessibleText: t('row', { word: entry.word, count: entry.queries }),
  }));
  return (
    <BarCard
      title={t('title', { platform: context.platform })}
      meta={capped ? t('metaCapped', { count: scanned }) : t('meta', { count: scanned })}
      what={t('what')}
      how={t('how')}
      caption={t('title', { platform: context.platform })}
      labelHeader={t('label')}
      valueHeader={t('value')}
      rows={rows}
      emptyTitle={t('emptyTitle')}
      emptyReason={t('emptyReason')}
    />
  );
}
