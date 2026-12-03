'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { useFootprintRead } from '../reads';
import type { TabContext } from '../tab-context';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { Badge } from '@/components/ui/badge';
import { TextLink } from '@/components/ui/text-link';
import { formatBusinessDate } from '@/lib/format';
import { integrationsPath } from '@/lib/routes/paths';
import { firstPartyQuery } from '@/lib/site-footprint/queries';
import type { ConnectionState } from '@/lib/site-footprint/types';

type Report = 'searchConsole' | 'bing';
const REPORT_IDS: readonly Report[] = ['searchConsole', 'bing'];

/**
 * The First-party tab (WP-79 D-6, task 9): the connection state of Search Console and Bing, and only figures the API
 * returns. It returns none today, so each report is a composed state with its reason and the date it was checked, not an
 * empty card. For a brand other than the own site the tab says it covers the own site only.
 */
export function FirstPartyTab({ context }: { context: TabContext }): ReactElement {
  const t = useTranslations('siteFootprint');
  const read = useFootprintRead(useQuery(firstPartyQuery(context.project, context.state.brand ?? undefined)));
  if (read.status === 'error') {
    return (
      <InlineError
        title={t('firstParty.loadFailedTitle')}
        reason={t('firstParty.loadFailedReason')}
        errorId={read.errorId}
        onRetry={read.retry}
        retrying={read.retrying}
        retryLabel={t('retry')}
      />
    );
  }
  const data = read.data;
  if (data?.state === 'own_site_only') {
    return (
      <EmptyState
        variant="table"
        headingLevel={2}
        title={t('firstParty.ownSiteOnlyTitle')}
        reason={t('firstParty.ownSiteOnlyReason', { domain: context.brand })}
      />
    );
  }
  const reports: readonly { id: Report; state: ConnectionState; checkedAt: string; reason: string | null }[] =
    data === undefined
      ? []
      : [
          {
            id: 'searchConsole',
            state: data.search_console.state,
            checkedAt: data.search_console.checked_at,
            reason: data.search_console.reason,
          },
          { id: 'bing', state: data.bing.state, checkedAt: data.bing.checked_at, reason: data.bing.reason },
        ];
  return (
    <div className="flex flex-col gap-3">
      <h2 className="sr-only">{t('tabs.firstParty')}</h2>
      <p className="type-body text-foreground-secondary">{t('firstParty.intro')}</p>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {data === undefined
          ? REPORT_IDS.map((id) => (
              <InspectorSection key={id} title={t(`firstParty.${id}`)} titleSize="section" status="loading" />
            ))
          : reports.map((report) => (
              <InspectorSection
                key={report.id}
                title={t(`firstParty.${report.id}`)}
                titleSize="section"
                meta={t('firstParty.checked', { date: formatBusinessDate(report.checkedAt.slice(0, 10)) })}
                action={
                  <Badge tone={report.state === 'connected' ? 'positive' : 'neutral'}>
                    {t(`firstParty.states.${report.state}`)}
                  </Badge>
                }
                status="ready"
              >
                <div className="flex flex-col gap-2">
                  <p className="type-body text-foreground">{report.reason ?? t('firstParty.noFigures')}</p>
                  {report.state === 'not_connected' && report.id === 'searchConsole' ? (
                    <TextLink href={integrationsPath(context.workspaceSlug, context.projectSlug)}>
                      {t('firstParty.connect')}
                    </TextLink>
                  ) : null}
                </div>
              </InspectorSection>
            ))}
      </div>
    </div>
  );
}
