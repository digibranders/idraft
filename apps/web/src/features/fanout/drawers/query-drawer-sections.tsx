'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

import type { DrawerOpeners } from './types';
import { queryTargetId } from './targets';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { ROLE_KEYS } from '../state';

import { EmptyState } from '@/components/app/status/empty-state';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Badge } from '@/components/ui/badge';
import type { Schemas } from '@/lib/api/types';
import type { FanoutFilters } from '@/lib/fanout';
import { displayUrl, formatInteger, formatTableDate } from '@/lib/format';

type DetailResponse = Schemas['FanoutQueryDetailResponse'];

export interface QueryDetailSectionsProps {
  detail: DetailResponse;
  filters: FanoutFilters;
  open: DrawerOpeners;
}

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="type-label text-foreground-tertiary">{label}</dt>
      <dd className="min-w-0 type-body wrap-anywhere text-foreground">{children}</dd>
    </div>
  );
}

const linkClass = 'rounded-sm text-left text-link outline-none hover:underline focus-visible:focus-ring wrap-anywhere';

/** The six cards of the fan-out query drawer, in the order the owner chose. Provider text is shown as text only. */
export function QueryDetailSections({ detail, filters, open }: QueryDetailSectionsProps): ReactElement {
  const t = useTranslations('fanout.page.queries.drawer');
  const { data, meta } = detail;
  const { own } = data;
  const day = (iso: string): string => formatTableDate(iso, meta.window.timezone);
  const retrievalKnown = own.answers_with_retrieval > 0;

  const promptIds = data.prompts.map((prompt) => prompt.prompt_id);
  const promptColumns: PlainColumn<(typeof data.prompts)[number]>[] = [
    {
      id: 'prompt',
      header: t('prompt'),
      wrap: true,
      cell: (row) => (
        <button
          type="button"
          aria-label={t('openPrompt', { text: row.text })}
          onClick={() => open.prompt(row.prompt_id, promptIds)}
          className={linkClass}
        >
          {row.text}
        </button>
      ),
    },
    {
      id: 'answers',
      header: t('promptAnswers'),
      cell: (row) => <span className="num">{formatInteger(row.observations)}</span>,
    },
  ];

  const coIds = data.co_issued.map((entry) => queryTargetId(filters.engine.engine_code, entry.normalized_text));
  const coColumns: PlainColumn<(typeof data.co_issued)[number]>[] = [
    {
      id: 'query',
      header: t('coQuery'),
      wrap: true,
      cell: (row) => (
        <button
          type="button"
          aria-label={t('openQuery', { text: row.query_text })}
          onClick={() => open.query(row.normalized_text, coIds)}
          className={linkClass}
        >
          {row.query_text}
        </button>
      ),
    },
    {
      id: 'answers',
      header: t('coAnswers'),
      cell: (row) => <span className="num">{formatInteger(row.observations)}</span>,
    },
  ];

  const pageColumns: PlainColumn<(typeof data.pages)[number]>[] = [
    {
      id: 'page',
      header: t('page'),
      wrap: true,
      cell: (row) => {
        const shown = displayUrl(row.url).display;
        return (
          <span className={row.domain_role === 'own' ? 'type-body-strong text-foreground' : 'text-foreground'}>
            {shown}
          </span>
        );
      },
    },
    { id: 'type', header: t('pageType'), cell: (row) => t(`roles.${ROLE_KEYS[row.domain_role]}`) },
    {
      id: 'retrieved',
      header: t('pageRetrieved'),
      cell: (row) => <span className="num">{formatInteger(row.retrieved)}</span>,
    },
    { id: 'cited', header: t('pageCited'), cell: (row) => <span className="num">{formatInteger(row.cited)}</span> },
  ];

  return (
    <>
      <InspectorSection title={t('summaryTitle')} titleSize="section" status="ready">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
          <Fact label={t('answers')}>
            <span className="num">{formatInteger(data.observations)}</span>{' '}
            <span className="type-meta">{t('answersOf', { total: meta.answers })}</span>
          </Fact>
          <Fact label={t('prompts')}>
            <span className="num">{formatInteger(data.prompts.length)}</span>
          </Fact>
          <Fact label={t('firstSeen')}>
            <span className="num">{day(data.first_seen_at)}</span>
          </Fact>
          <Fact label={t('lastSeen')}>
            <span className="num">{day(data.last_seen_at)}</span>
          </Fact>
        </dl>
        <dl className="mt-4 flex flex-col gap-3 border-t border-border-subtle pt-3">
          <Fact label={t('added')}>
            {data.added_words.length === 0 ? (
              <span className="text-foreground-secondary">{t('addedNone')}</span>
            ) : (
              <span className="flex flex-wrap gap-1.5">
                {data.added_words.map((word) => (
                  <Badge key={word}>{word}</Badge>
                ))}
              </span>
            )}
          </Fact>
          <Fact label={t('brands')}>
            {data.brands.length === 0 ? (
              <span className="text-foreground-secondary">{t('brandsNone')}</span>
            ) : (
              data.brands.map((brand) => brand.name).join(', ')
            )}
          </Fact>
        </dl>
      </InspectorSection>

      <InspectorSection title={t('weeksTitle')} titleSize="section" status="ready">
        <ul className="flex flex-col gap-1.5">
          {data.weeks.map((week) => {
            const date = day(week.week_start);
            const share = week.answers === 0 ? 0 : week.observations / week.answers;
            return (
              <li
                key={week.week_start}
                className="flex items-center gap-3 type-body"
                aria-label={
                  week.answers === 0
                    ? t('weekNoneLabel', { date })
                    : t('weekLabel', { date, count: week.observations, total: week.answers })
                }
              >
                <span aria-hidden="true" className="w-16 shrink-0 num text-foreground-secondary">
                  {date}
                </span>
                <span aria-hidden="true" className="h-1.5 min-w-0 flex-1 rounded-xs bg-surface-subtle">
                  <span
                    className="block h-full rounded-xs bg-chart-1"
                    style={{ width: `${String(Math.round(share * 100))}%` }}
                  />
                </span>
                <span aria-hidden="true" className="w-20 shrink-0 text-right num text-foreground">
                  {week.answers === 0
                    ? t('weekNone')
                    : t('weekCount', { count: week.observations, total: week.answers })}
                </span>
              </li>
            );
          })}
        </ul>
      </InspectorSection>

      <InspectorSection title={t('ownTitle')} titleSize="section" status="ready">
        <dl className="grid grid-cols-3 gap-3">
          <Fact label={t('ownAnswers')}>
            <span className="num">{formatInteger(own.answers)}</span>
          </Fact>
          <Fact label={t('ownRetrieved')}>
            {retrievalKnown ? (
              <span className="num">{t('ownCount', { count: own.retrieved, total: own.answers_with_retrieval })}</span>
            ) : (
              <span className="text-foreground-tertiary">{t('ownNotKnown')}</span>
            )}
          </Fact>
          <Fact label={t('ownCited')}>
            <span className="num">{t('ownCount', { count: own.cited, total: own.answers })}</span>
          </Fact>
        </dl>
        {own.answers_with_retrieval < own.answers ? (
          <p className="mt-3 type-meta">{t('ownPartial', { known: own.answers_with_retrieval, total: own.answers })}</p>
        ) : null}
      </InspectorSection>

      <InspectorSection
        title={t('promptsTitle')}
        meta={t('promptsMeta', { count: data.prompts.length })}
        titleSize="section"
        flush
        status="ready"
      >
        <PlainTable
          caption={t('promptsTitle')}
          columns={promptColumns}
          rows={data.prompts}
          rowKey={(row) => row.prompt_id}
          status="ready"
          errorState={null}
          emptyText={t('promptsEmpty')}
          bare
        />
      </InspectorSection>

      <InspectorSection
        title={t('coTitle')}
        meta={t('coMeta')}
        titleSize="section"
        flush
        status={data.co_issued.length === 0 ? 'empty' : 'ready'}
        empty={<EmptyState variant="inline" headingLevel={3} title={t('coEmptyTitle')} reason={t('coEmptyReason')} />}
      >
        <PlainTable
          caption={t('coTitle')}
          columns={coColumns}
          rows={data.co_issued}
          rowKey={(row) => row.normalized_text}
          status="ready"
          errorState={null}
          emptyText={t('coEmptyReason')}
          bare
        />
      </InspectorSection>

      <InspectorSection
        title={t('pagesTitle')}
        meta={t('pagesMeta', { count: data.pages.length })}
        titleSize="section"
        flush
        status={data.pages.length === 0 ? 'empty' : 'ready'}
        empty={
          <EmptyState variant="inline" headingLevel={3} title={t('pagesEmptyTitle')} reason={t('pagesEmptyReason')} />
        }
      >
        <PlainTable
          caption={t('pagesTitle')}
          columns={pageColumns}
          rows={data.pages}
          rowKey={(row) => String(row.url_id)}
          status="ready"
          errorState={null}
          emptyText={t('pagesEmptyReason')}
          bare
        />
        <p className="px-4 py-3 type-meta">{t('pagesNote')}</p>
      </InspectorSection>
    </>
  );
}
