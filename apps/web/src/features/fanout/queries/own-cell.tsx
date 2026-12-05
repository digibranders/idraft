'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { FanoutMeta, FanoutQueryRow } from '@/lib/fanout';

/**
 * Whether the answers that issued a fan-out query cited or retrieved a page of your site, with how many of them. A row
 * that is not cited and whose period has no stored retrieved page says "Not known": nothing was seen, so no zero is drawn.
 */
export function OwnCell({ row, meta }: { row: FanoutQueryRow; meta: FanoutMeta }): ReactElement {
  const t = useTranslations('fanout.page.queries.own');
  const state = row.own_state ?? null;
  if (state === null || (state !== 'cited' && meta.answers_with_retrieval === 0)) {
    return <span className="text-foreground-tertiary">{t('notKnown')}</span>;
  }
  const count = state === 'cited' ? (row.own_cited ?? 0) : state === 'retrieved' ? (row.own_retrieved ?? 0) : 0;
  return (
    <span className="flex min-w-0 flex-col leading-tight">
      <span className={state === 'cited' ? 'truncate type-body-strong text-foreground' : 'truncate text-foreground'}>
        {t(state)}
      </span>
      <span className="truncate num type-table text-foreground-secondary">
        {t('count', { count, total: row.observations })}
      </span>
    </span>
  );
}
