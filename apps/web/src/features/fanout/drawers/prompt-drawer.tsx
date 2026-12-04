'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactElement } from 'react';

import { useRead, type FanoutRead } from '../reads';
import { PromptAnswers } from './prompt-drawer-answers';
import { queryTargetId } from './targets';
import type { PromptDrawerProps } from './types';
import { FanoutQueryList } from '@/components/app/fanout';
import { Inspector } from '@/components/app/inspector/inspector';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { InspectorBody } from '@/components/app/inspector/inspector-tabs';
import { KeyValues } from '@/components/app/inspector/key-values';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { PAGE_MAX, fanoutPromptsQuery, fanoutQuery, type NewVerdict } from '@/lib/fanout';
import { EMPTY_VALUE, formatDecimal, formatPercent } from '@/lib/format';
import { promptPath } from '@/lib/routes/paths';

const FACT = { ran: 'ran', per: 'per', stable: 'stable', site: 'site' } as const;
const QUERIES_FIRST = 50;
const NO_VERDICT: NewVerdict = { kind: 'unknown', reason: 'noPrevious' };
// The browser's zone: the drawer is not given the project's

/** The workspace and project slugs of the page's address (`/{workspace}/{project}/ai/fanout/...`); the drawer is not given them. */
function slugsOf(pathname: string): { workspace: string; project: string } | null {
  const [workspace, project] = pathname.split('/').filter((part) => part !== '');
  return workspace === undefined || project === undefined ? null : { workspace, project };
}

type Status = 'loading' | 'error' | 'ready' | 'empty';
const statusOf = (read: FanoutRead<unknown>, empty: boolean): Status =>
  read.status === 'ready' && empty ? 'empty' : read.status;

/**
 * The drawer of one prompt (`inspect=fanout-prompt:<prompt id>`): how it fans out, the fan-out queries its answers
 * issued (each opens the fan-out query drawer) and its answers, newest first.
 */
export function PromptDrawer(props: PromptDrawerProps): ReactElement {
  const t = useTranslations('fanout.page.prompts.drawer');
  const common = useTranslations('common');
  const { source, filters, promptId, platform, timeZone } = props;
  const scope = useMemo(() => ({ ...filters, promptId }), [filters, promptId]);
  const [queryLimit, setQueryLimit] = useState(QUERIES_FIRST);
  const slugs = slugsOf(usePathname());

  const facts = useRead(useQuery(fanoutPromptsQuery(source, scope, { limit: 1 })));
  const row = facts.data?.data[0];
  const queries = useRead(
    useQuery({
      ...fanoutQuery(source, scope, { minSupport: 1, limit: queryLimit, retrieval: true }),
      placeholderData: keepPreviousData,
    }),
  );
  const queryRows = useMemo(() => queries.data?.data ?? [], [queries.data]);
  const ids = useMemo(
    () => queryRows.map((entry) => queryTargetId(entry.engine_code, entry.normalized_text)),
    [queryRows],
  );

  const failed = (read: FanoutRead<unknown>): ReactElement => (
    <InlineError
      title={t('loadFailedTitle')}
      reason={t('loadFailedReason')}
      errorId={read.errorId}
      onRetry={read.retry}
      retrying={read.retrying}
      retryLabel={common('retry')}
    />
  );

  return (
    <Inspector
      type="fanout-prompt"
      header={{
        title: row?.text ?? '',
        typeLabel: t('type'),
        typeNoun: t('noun'),
        positionText: props.stepping.positionText,
        navigation: props.stepping.navigation,
        badges: props.scopeParts.map((part) => <Badge key={part}>{part}</Badge>),
      }}
      backLabel={t('back')}
      onClose={props.onClose}
      onStep={props.stepping.onStep}
      hideMoreActions
    >
      <InspectorBody>
        <InspectorSection
          title={t('factsTitle')}
          titleSize="section"
          action={
            slugs === null ? undefined : (
              <TextLink render={<Link href={promptPath(slugs.workspace, slugs.project, promptId)} />}>
                {t('openPrompt')}
              </TextLink>
            )
          }
          status={statusOf(facts, row === undefined)}
          error={failed(facts)}
          empty={
            <EmptyState variant="inline" headingLevel={3} title={t('notFoundTitle')} reason={t('notFoundReason')} />
          }
        >
          {row === undefined ? null : (
            <KeyValues
              items={[
                {
                  id: FACT.ran,
                  label: t('factRan'),
                  value: `${t('factRanValue', { k: row.answers_with_fanout, n: row.answers })} (${formatPercent(
                    row.answers === 0 ? null : row.answers_with_fanout / row.answers,
                    { decimals: 0 },
                  )})`,
                },
                { id: FACT.per, label: t('factPerAnswer'), value: formatDecimal(row.fanout_mean, 1) },
                {
                  id: FACT.stable,
                  label: t('factStable'),
                  value:
                    row.stable_queries === null
                      ? EMPTY_VALUE
                      : t('factRanValue', { k: row.stable_queries, n: row.distinct_queries }),
                },
                {
                  id: FACT.site,
                  label: t('factYourSite'),
                  value: `${t('retrieved')}: ${String(row.own_retrieved)}, ${t('cited')}: ${String(row.own_cited)}`,
                },
              ]}
            />
          )}
        </InspectorSection>
        <InspectorSection
          title={t('queriesTitle')}
          titleSize="section"
          meta={queries.data === undefined ? undefined : t('queriesMeta', { count: queries.data.page.total })}
          status={statusOf(queries, queryRows.length === 0)}
          error={failed(queries)}
          empty={
            <EmptyState
              variant="inline"
              headingLevel={3}
              title={t('queriesEmptyTitle')}
              reason={t('queriesEmptyReason')}
            />
          }
        >
          {queries.data === undefined ? null : (
            <FanoutQueryList
              rows={queryRows}
              total={queries.data.page.total}
              meta={queries.data.meta}
              labelOf={() => platform}
              timeZone={timeZone}
              newVerdict={NO_VERDICT}
              windowDays={0}
              showPrompts={false}
              showCited={false}
              status={queries.refetching ? 'refetching' : 'ready'}
              renderExtra={(entry) => (
                <Button
                  variant="link"
                  size="sm"
                  className="self-start"
                  aria-label={t('openQueryLabel', { query: entry.query_text })}
                  onClick={() => props.open.query(entry.normalized_text, ids)}
                >
                  {t('openQuery')}
                </Button>
              )}
              onShowMore={queryLimit < PAGE_MAX ? () => setQueryLimit(PAGE_MAX) : undefined}
            />
          )}
        </InspectorSection>
        <PromptAnswers source={source} filters={filters} promptId={promptId} timeZone={timeZone} />
      </InspectorBody>
    </Inspector>
  );
}
