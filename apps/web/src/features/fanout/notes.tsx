'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { EngineNote, TruncatedNote } from '@/components/app/fanout';
import type { FanoutOverview } from '@/lib/fanout';

export interface NotesProps {
  overview: FanoutOverview;
  /** The platform the counts are of ("ChatGPT"). */
  platform: string;
  /** The labels of the enabled platforms that do not show their searches. */
  without: readonly string[];
}

/**
 * The notes under the strip, one line each, each stating one fact about what is counted: the platforms that do not
 * show their searches, a truncated list, and the answers whose retrieved pages are not stored. Nothing when there is
 * nothing to say.
 */
export function FanoutNotes({ overview, platform, without }: NotesProps): ReactElement | null {
  const t = useTranslations('fanout.page.notes');
  const { totals } = overview;
  if (without.length === 0 && totals.answers_truncated === 0 && totals.answers_not_stored === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <EngineNote engines={without} />
      {totals.answers_truncated > 0 ? (
        <TruncatedNote cut={totals.answers_truncated} answers={totals.answers} engine={platform} />
      ) : null}
      {totals.answers_not_stored > 0 ? (
        <p className="type-meta">
          {t('pagesStored', {
            stored: totals.answers_with_fanout - totals.answers_not_stored,
            total: totals.answers_with_fanout,
          })}
        </p>
      ) : null}
    </div>
  );
}
