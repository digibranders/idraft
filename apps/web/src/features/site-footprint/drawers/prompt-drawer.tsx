'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactElement } from 'react';

import { useFootprintRead } from '../reads';
import { PlatformMarks } from '../platform-marks';
import { Inspector } from '@/components/app/inspector/inspector';
import type { InspectorNavigation } from '@/components/app/inspector/inspector-header';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { InspectorPanel, InspectorTabs } from '@/components/app/inspector/inspector-tabs';
import { DEFAULT_INSPECTOR_TAB } from '@/components/app/inspector/use-inspector';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { displayUrl, formatBusinessDate, formatInteger, webHref } from '@/lib/format';
import { promptQuery, type FootprintProject, type ScopeQuery } from '@/lib/site-footprint/queries';
import type { PromptSource } from '@/lib/site-footprint/types';

export type PromptDrawerTab = 'answer' | 'sources';

/** Characters of the excerpt shown before "Show full excerpt". */
export const EXCERPT_CUT = 240;

export interface PromptDrawerProps {
  project: FootprintProject;
  scope: ScopeQuery;
  answerId: string;
  scopeParts: readonly string[];
  stepping: {
    positionText: string | null;
    navigation: InspectorNavigation | null;
    onStep: ((direction: 'next' | 'previous') => void) | undefined;
  };
  /** The address's `itab`; `overview` (no tab given) is the Answer. */
  tab: string;
  onTabChange: (tab: string) => void;
  onClose: () => void;
}

/** The excerpt of an answer, cut at a word, with a button that shows all of it. The button is a control, so the keyboard reaches it. */
function Excerpt({ text }: { text: string }): ReactElement {
  const t = useTranslations('siteFootprint.promptDrawer');
  const id = useId();
  const [full, setFull] = useState(false);
  const long = text.length > EXCERPT_CUT;
  const cut =
    long && !full
      ? `${text.slice(0, text.lastIndexOf(' ', EXCERPT_CUT) > 0 ? text.lastIndexOf(' ', EXCERPT_CUT) : EXCERPT_CUT)}...`
      : text;
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className="type-prose whitespace-pre-line text-foreground">
        {cut}
      </p>
      {long ? (
        <Button
          variant="link"
          size="sm"
          className="self-start"
          aria-expanded={full}
          aria-controls={id}
          onClick={() => setFull(!full)}
        >
          {full ? t('showLess') : t('showFull')}
        </Button>
      ) : null}
      <p className="type-meta">{t('excerptNote')}</p>
    </div>
  );
}

/**
 * The drawer of one prompt (WP-79 task 8): the Answer (the excerpt the provider keeps, and for ChatGPT the searches it ran)
 * and the sites the answer cites, with the pages of the brand marked. A 404 is "No such answer", an answer and not an error.
 */
export function PromptDrawer(props: PromptDrawerProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const read = useFootprintRead(useQuery(promptQuery(props.project, props.scope, props.answerId)));
  const detail = read.data;
  const tab: PromptDrawerTab = props.tab === 'sources' ? 'sources' : 'answer';
  const failed = (
    <InlineError
      title={t('promptDrawer.loadFailedTitle')}
      reason={t('promptDrawer.loadFailedReason')}
      errorId={read.errorId}
      onRetry={read.retry}
      retrying={read.retrying}
      retryLabel={t('retry')}
    />
  );
  const missing = (
    <EmptyState
      variant="inline"
      headingLevel={3}
      title={t('promptDrawer.notFoundTitle')}
      reason={t('promptDrawer.notFoundReason')}
    />
  );
  // A 404 is an answer ("no such answer"), not a failure to read
  const status = read.notFound
    ? 'empty'
    : read.status === 'error'
      ? 'error'
      : detail === undefined
        ? 'loading'
        : 'ready';
  const fanout = detail?.prompt.fanout ?? null;

  const sourceColumns: readonly PlainColumn<PromptSource>[] = [
    {
      id: 'link',
      header: t('promptDrawer.link'),
      wrap: true,
      cell: (row) => {
        const href = webHref(row.url);
        const label = row.title !== '' ? row.title : displayUrl(row.url).display;
        return href === null ? (
          label
        ) : (
          <TextLink href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </TextLink>
        );
      },
    },
    { id: 'site', header: t('promptDrawer.site'), cell: (row) => row.domain },
    {
      id: 'owner',
      header: t('promptDrawer.yourPage'),
      hideHeader: true,
      cell: (row) =>
        row.owner === 'own' ? (
          <Badge tone="positive">{t('promptDrawer.yourPage')}</Badge>
        ) : row.owner === 'competitor' ? (
          <Badge>{t('promptDrawer.competitor')}</Badge>
        ) : null,
    },
  ];
  return (
    <Inspector
      type="footprint-prompt"
      header={{
        title: detail?.prompt.query ?? '',
        typeLabel: t('promptDrawer.type'),
        typeNoun: t('promptDrawer.noun'),
        positionText: props.stepping.positionText,
        navigation: props.stepping.navigation,
        badges: props.scopeParts.map((part) => <Badge key={part}>{part}</Badge>),
        freshness:
          detail === undefined ? null : (
            <span className="num">
              {detail.prompt.volume === null
                ? t('measures.na')
                : t('promptDrawer.volume', { volume: formatInteger(detail.prompt.volume) })}
            </span>
          ),
      }}
      backLabel={t('promptDrawer.back')}
      onClose={props.onClose}
      onStep={props.stepping.onStep}
      hideMoreActions
    >
      <InspectorTabs<PromptDrawerTab>
        label={t('promptDrawer.tabsLabel')}
        value={tab}
        onValueChange={(next) => props.onTabChange(next === 'answer' ? DEFAULT_INSPECTOR_TAB : next)}
        items={[
          { value: 'answer', label: t('promptDrawer.answerTab') },
          { value: 'sources', label: t('promptDrawer.sourcesTab') },
        ]}
      >
        <InspectorPanel value="answer">
          <InspectorSection
            title={t('promptDrawer.answerTitle')}
            titleSize="section"
            meta={
              detail === undefined
                ? undefined
                : `${t('promptDrawer.firstSeen', { date: formatBusinessDate(detail.prompt.first_seen) })}, ${t('promptDrawer.lastSeen', { date: formatBusinessDate(detail.prompt.last_seen) })}`
            }
            status={status}
            error={failed}
            empty={missing}
          >
            {detail === undefined ? null : (
              <div className="flex flex-col gap-3">
                <PlatformMarks platforms={[detail.prompt.platform]} />
                <Excerpt text={detail.excerpt} />
              </div>
            )}
          </InspectorSection>
          {fanout === null ? null : (
            <InspectorSection
              title={t('promptDrawer.fanoutTitle')}
              titleSize="section"
              meta={t('promptDrawer.fanoutMeta', { count: fanout.length })}
              status={fanout.length === 0 ? 'empty' : 'ready'}
              empty={
                <EmptyState
                  variant="inline"
                  headingLevel={3}
                  title={t('promptDrawer.fanoutEmptyTitle')}
                  reason={t('promptDrawer.fanoutEmptyReason')}
                />
              }
            >
              <ul className="flex flex-col gap-1 type-body">
                {fanout.map((query) => (
                  <li key={query}>{query}</li>
                ))}
              </ul>
            </InspectorSection>
          )}
        </InspectorPanel>
        <InspectorPanel value="sources">
          <InspectorSection
            title={t('promptDrawer.sourcesTitle')}
            titleSize="section"
            flush
            meta={detail === undefined ? undefined : t('promptDrawer.sourcesMeta', { count: detail.sources.length })}
            status={read.notFound ? 'empty' : status === 'ready' && detail?.sources.length === 0 ? 'empty' : status}
            error={failed}
            empty={
              read.notFound ? (
                missing
              ) : (
                <EmptyState
                  variant="inline"
                  headingLevel={3}
                  title={t('promptDrawer.sourcesEmptyTitle')}
                  reason={t('promptDrawer.sourcesEmptyReason')}
                />
              )
            }
          >
            <PlainTable
              caption={t('promptDrawer.sourcesTitle')}
              columns={sourceColumns}
              rows={detail?.sources ?? []}
              rowKey={(row) => row.url}
              status="ready"
              errorState={null}
              emptyText={t('promptDrawer.sourcesEmptyReason')}
            />
          </InspectorSection>
        </InspectorPanel>
      </InspectorTabs>
    </Inspector>
  );
}
