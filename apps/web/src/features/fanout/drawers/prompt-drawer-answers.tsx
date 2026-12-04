'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';

import { useRead } from '../reads';
import type { PromptDrawerProps } from './types';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ANSWERS_PAGE_MAX, fanoutAnswersQuery, type FanoutAnswerRow } from '@/lib/fanout';
import { formatTableDate } from '@/lib/format';

const FIRST_PAGE = 20;
function Answer({ answer, timeZone }: { answer: FanoutAnswerRow; timeZone: string }): ReactElement {
  const t = useTranslations('fanout.page.prompts.drawer');
  const searched = answer.fanout_count > 0;
  const notStored = answer.fanout_count - answer.queries.length;
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 type-meta text-foreground-secondary">
        <time dateTime={answer.observed_at} className="num">
          {formatTableDate(answer.observed_at, timeZone)}
        </time>
        {answer.own_retrieved ? <Badge variant="outline">{t('retrieved')}</Badge> : null}
        {answer.own_cited ? <Badge variant="outline">{t('cited')}</Badge> : null}
        {searched ? (
          <span className="num">{answer.retrieved > 0 ? t('pages', { count: answer.retrieved }) : t('pagesNone')}</span>
        ) : null}
      </div>
      {searched ? (
        <ol className="flex flex-col gap-1">
          {answer.queries.map((query, index) => (
            // The same text can be issued twice in one answer: the place keeps the keys apart
            <li key={`${String(index)}:${query}`} dir="auto" className="type-body wrap-anywhere">
              {query}
            </li>
          ))}
        </ol>
      ) : (
        <p className="type-body text-foreground-tertiary">{t('noSearch')}</p>
      )}
      {answer.truncated && notStored > 0 ? (
        <p className="num type-meta">{t('moreNotStored', { count: notStored })}</p>
      ) : null}
    </li>
  );
}

/** The answers of one prompt, newest first: what each searched, and whether your site was retrieved or cited. */
export function PromptAnswers({
  source,
  filters,
  promptId,
  timeZone,
}: Pick<PromptDrawerProps, 'source' | 'filters' | 'promptId' | 'timeZone'>): ReactElement {
  const t = useTranslations('fanout.page.prompts.drawer');
  const common = useTranslations('common');
  const [limit, setLimit] = useState(FIRST_PAGE);
  const read = useRead(
    useQuery({
      ...fanoutAnswersQuery(source, { ...filters, promptId }, { limit }),
      placeholderData: keepPreviousData,
    }),
  );
  const rows = read.data?.data ?? [];
  const total = read.data?.page.total ?? 0;
  const status =
    read.status === 'error' ? 'error' : read.status === 'loading' ? 'loading' : rows.length === 0 ? 'empty' : 'ready';
  return (
    <InspectorSection
      title={t('answersTitle')}
      titleSize="section"
      meta={read.data === undefined ? undefined : t('answersMeta', { count: total })}
      status={status}
      error={
        <InlineError
          title={t('loadFailedTitle')}
          reason={t('loadFailedReason')}
          errorId={read.errorId}
          onRetry={read.retry}
          retrying={read.retrying}
          retryLabel={common('retry')}
        />
      }
      empty={
        <EmptyState variant="inline" headingLevel={3} title={t('answersEmptyTitle')} reason={t('answersEmptyReason')} />
      }
    >
      <ul className="flex flex-col divide-y divide-border-subtle">
        {rows.map((answer) => (
          <Answer key={answer.observation_id} answer={answer} timeZone={timeZone} />
        ))}
      </ul>
      {total > rows.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="num type-meta">{t('answersShowing', { shown: rows.length, total })}</p>
          {limit < ANSWERS_PAGE_MAX ? (
            <Button variant="secondary" size="sm" onClick={() => setLimit(ANSWERS_PAGE_MAX)}>
              {t('showMore')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </InspectorSection>
  );
}
