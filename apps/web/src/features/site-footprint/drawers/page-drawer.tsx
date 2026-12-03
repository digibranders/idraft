'use client';

import { ExternalLink } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';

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
import { TextLink } from '@/components/ui/text-link';
import { displayUrl, formatBusinessDate, formatInteger, webHref } from '@/lib/format';
import { pageQuery, type FootprintProject, type ScopeQuery } from '@/lib/site-footprint/queries';
import type { PromptRow } from '@/lib/site-footprint/types';

export type PageDrawerTab = 'prompts' | 'details';

export interface PageDrawerProps {
  project: FootprintProject;
  scope: ScopeQuery;
  pageId: string;
  /** The brand and platform in view, the header's badges. */
  scopeParts: readonly string[];
  stepping: {
    positionText: string | null;
    navigation: InspectorNavigation | null;
    onStep: ((direction: 'next' | 'previous') => void) | undefined;
  };
  /** The address's `itab`; `overview` (no tab given) is Prompts. */
  tab: string;
  onTabChange: (tab: string) => void;
  onClose: () => void;
  /** Opens the prompt drawer in place, with the drawer's prompts for J and K. */
  onOpenPrompt: (promptId: string, ids: readonly string[]) => void;
}

/**
 * The drawer of one page (WP-79 task 7): the prompts whose answers cite it (Prompts) and what the data holds about it
 * (Details). A page no answer cites for this brand and platform is a 404 of the API, and an answer: "Not cited here".
 */
export function PageDrawer(props: PageDrawerProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const read = useFootprintRead(useQuery(pageQuery(props.project, props.scope, props.pageId)));
  const page = read.data?.page;
  const tab: PageDrawerTab = props.tab === 'details' ? 'details' : 'prompts';
  const prompts = read.data?.prompts ?? [];
  const title = page === undefined ? '' : page.title !== '' ? page.title : displayUrl(page.url).display;

  const promptColumns: readonly PlainColumn<PromptRow>[] = [
    {
      id: 'prompt',
      header: t('pageDrawer.prompt'),
      wrap: true,
      cell: (row) => (
        <button
          type="button"
          aria-label={t('pageDrawer.openPrompt', { query: row.query })}
          onClick={() =>
            props.onOpenPrompt(
              row.id,
              prompts.map((entry) => entry.id),
            )
          }
          className="rounded-sm text-left text-link outline-none hover:underline focus-visible:focus-ring"
        >
          {row.query}
        </button>
      ),
    },
    { id: 'platform', header: t('pageDrawer.platform'), cell: (row) => <PlatformMarks platforms={[row.platform]} /> },
    {
      id: 'volume',
      header: t('pageDrawer.volume'),
      cell: (row) => <span className="num">{row.volume === null ? t('measures.na') : formatInteger(row.volume)}</span>,
    },
  ];

  const failed = (
    <InlineError
      title={t('pageDrawer.loadFailedTitle')}
      reason={t('pageDrawer.loadFailedReason')}
      errorId={read.errorId}
      onRetry={read.retry}
      retrying={read.retrying}
      retryLabel={t('retry')}
    />
  );
  // A 404 is an answer ("not cited here"), not a failure to read
  const sectionStatus = read.notFound
    ? 'empty'
    : read.status === 'error'
      ? 'error'
      : read.status === 'loading'
        ? 'loading'
        : prompts.length === 0
          ? 'empty'
          : 'ready';
  const detailsStatus = read.notFound
    ? 'empty'
    : read.status === 'error'
      ? 'error'
      : page === undefined
        ? 'loading'
        : 'ready';
  const href = page === undefined ? null : webHref(page.url);
  return (
    <Inspector
      type="footprint-page"
      header={{
        title,
        typeLabel: t('pageDrawer.type'),
        typeNoun: t('pageDrawer.noun'),
        positionText: props.stepping.positionText,
        navigation: props.stepping.navigation,
        badges: props.scopeParts.map((part) => <Badge key={part}>{part}</Badge>),
      }}
      backLabel={t('pageDrawer.back')}
      onClose={props.onClose}
      onStep={props.stepping.onStep}
      hideMoreActions
    >
      <InspectorTabs<PageDrawerTab>
        label={t('pageDrawer.tabsLabel')}
        value={tab}
        onValueChange={(next) => props.onTabChange(next === 'prompts' ? DEFAULT_INSPECTOR_TAB : next)}
        items={[
          { value: 'prompts', label: t('pageDrawer.promptsTab') },
          { value: 'details', label: t('pageDrawer.detailsTab') },
        ]}
      >
        <InspectorPanel value="prompts">
          <InspectorSection
            title={t('pageDrawer.promptsTitle')}
            meta={t('pageDrawer.promptsMeta', { count: prompts.length })}
            titleSize="section"
            flush
            status={sectionStatus}
            error={failed}
            empty={
              <EmptyState
                variant="inline"
                headingLevel={3}
                title={read.notFound ? t('pageDrawer.notFoundTitle') : t('pageDrawer.promptsEmptyTitle')}
                reason={read.notFound ? t('pageDrawer.notFoundReason') : t('pageDrawer.promptsEmptyReason')}
              />
            }
          >
            <PlainTable
              caption={t('pageDrawer.promptsTitle')}
              columns={promptColumns}
              rows={prompts}
              rowKey={(row) => row.id}
              status="ready"
              errorState={null}
              emptyText={t('pageDrawer.promptsEmptyReason')}
            />
          </InspectorSection>
        </InspectorPanel>
        <InspectorPanel value="details">
          <InspectorSection
            title={t('pageDrawer.detailsTitle')}
            titleSize="section"
            status={detailsStatus}
            error={failed}
            empty={
              <EmptyState
                variant="inline"
                headingLevel={3}
                title={t('pageDrawer.notFoundTitle')}
                reason={t('pageDrawer.notFoundReason')}
              />
            }
          >
            {page === undefined ? null : (
              <dl className="flex flex-col gap-2 type-body">
                <Fact label={t('pageDrawer.url')}>
                  {href === null ? (
                    page.url
                  ) : (
                    <TextLink
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${t('pageDrawer.open')}: ${page.url}`}
                    >
                      {page.url} <ExternalLink aria-hidden="true" className="inline size-icon-sm" />
                    </TextLink>
                  )}
                </Fact>
                <Fact label={t('pageDrawer.title')}>{page.title}</Fact>
                <Fact label={t('pageDrawer.site')}>{page.domain}</Fact>
                <Fact label={t('pageDrawer.answers')} num>
                  {formatInteger(page.answers)}
                </Fact>
                <Fact label={t('pageDrawer.volume')} num>
                  {page.volume === null ? t('measures.na') : formatInteger(page.volume)}
                </Fact>
                <Fact label={t('pageDrawer.platforms')}>
                  <PlatformMarks platforms={page.platforms} />
                </Fact>
                <Fact label={t('pageDrawer.firstSeen')} num>
                  {formatBusinessDate(page.first_seen)}
                </Fact>
                <Fact label={t('pageDrawer.lastSeen')} num>
                  {formatBusinessDate(page.last_seen)}
                </Fact>
              </dl>
            )}
          </InspectorSection>
        </InspectorPanel>
      </InspectorTabs>
    </Inspector>
  );
}

/** One fact of the Details tab: the name at the left, its value at the right, wrapping where it must. */
function Fact({ label, children, num = false }: { label: string; children: ReactNode; num?: boolean }): ReactElement {
  return (
    <div className="flex gap-4">
      <dt className="w-30 shrink-0 text-foreground-secondary">{label}</dt>
      <dd className={num ? 'min-w-0 num' : 'min-w-0 break-all'}>{children}</dd>
    </div>
  );
}
