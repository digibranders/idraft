'use client';

import { Ban } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useMemo, type ReactElement, type ReactNode } from 'react';

import { CEILING_RANGE_DAYS } from '@/components/app/date-range/range-model';
import { useDrawers } from './drawers/use-drawers';
import { MeasuresStrip } from './measures-strip';
import { FanoutNotes } from './notes';
import { useFanoutScope } from './scope';
import { SORTS } from './sorts';
import { useFanoutState } from './state';
import { TabBody } from './tab-body';
import type { TabContext } from './tab-context';
import { tabHref } from './tab-href';
import { FANOUT_TABS, type FanoutTab } from './tabs';
import { DateRangePicker } from '@/components/app/date-range/date-range-picker';
import { InspectorLayout } from '@/components/app/inspector/inspector-layout';
import { TabNav } from '@/components/app/shell/tab-nav';
import { TopBarPortal } from '@/components/app/shell/top-bar-slot';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { NotExposedState } from '@/components/app/fanout';
import { Skeleton } from '@/components/ui/skeleton';
import type { ErrorIdWords } from '@/lib/api/use-error-id';
import { formatDateRange } from '@/lib/format';
import { useCan } from '@/lib/permissions';

export interface FanoutScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: {
    id: string;
    slug: string;
    name: string;
    /** The project's IANA zone: the days of the window are its days. */
    timeZone: string;
    /** The project's own domain, `null` while it has none. */
    ownDomain: string | null;
  };
  tab: FanoutTab;
}

const PAGE = 'flex flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5';

/** AI > Fan-out queries (the design preview's #/fanout): the period, the strip, the notes, the four tabs and their drawers. */
export function FanoutScreen(props: FanoutScreenProps): ReactNode {
  const t = useTranslations('fanout.page');
  const canRead = useCan('data:read');
  if (!canRead) {
    return (
      <div className={PAGE}>
        <h1 className="sr-only">{t('title')}</h1>
        <EmptyState icon={Ban} title={t('noAccessTitle')} reason={t('noAccessReason')} headingLevel={2} />
      </div>
    );
  }
  return <ScreenContent {...props} />;
}

function ScreenContent({ workspaceId, workspaceSlug, project, tab }: FanoutScreenProps): ReactElement {
  const t = useTranslations('fanout.page');
  const common = useTranslations('common');
  const source = useMemo(() => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const scope = useFanoutScope(source, project.timeZone);
  const { state, set } = useFanoutState(SORTS[tab]);
  const { filters, platform, without, engines, overview, picked, today } = scope;
  const platformLabel = platform?.engine.label ?? '';
  const drawers = useDrawers({
    source,
    filters,
    platform: platformLabel,
    timeZone: project.timeZone,
    scopeParts: [platformLabel, formatDateRange(picked.range.from, picked.range.to)].filter((part) => part !== ''),
  });
  // The tabs are routes; the period goes with them, the search, sort, filters and drawer do not
  const address = useSearchParams().toString();
  const withoutLabels = without.map((entry) => entry.engine.label);

  const failed = (read: { errorId: ErrorIdWords | null; retry: () => void; retrying: boolean }): ReactElement => (
    <InlineError
      title={t('loadFailedTitle')}
      reason={t('loadFailedReason')}
      errorId={read.errorId}
      onRetry={read.retry}
      retrying={read.retrying}
      retryLabel={common('retry')}
    />
  );
  const heading = <h1 className="sr-only">{t('title')}</h1>;

  if (engines.status === 'error') {
    return (
      <div className={PAGE}>
        {heading}
        {failed(engines)}
      </div>
    );
  }
  // No platform shows its searches: that is all the page says, not a zero and not an empty table
  if (engines.status === 'ready' && filters === undefined) {
    return (
      <div className={PAGE}>
        {heading}
        <NotExposedState engines={withoutLabels} />
      </div>
    );
  }

  const data = overview.data;
  let main: ReactNode = <Skeleton shape="block" height="chart-280" className="rounded-lg" />;
  if (overview.status === 'error') {
    main = failed(overview);
  } else if (data !== undefined && filters !== undefined) {
    const context: TabContext = {
      source,
      workspaceSlug,
      projectSlug: project.slug,
      timeZone: project.timeZone,
      ownDomain: project.ownDomain,
      state,
      set,
      filters,
      platform: platformLabel,
      platformsWithout: withoutLabels,
      overview: data,
      drawer: drawers.link,
    };
    main = <TabBody tab={tab} context={context} />;
  }

  return (
    <InspectorLayout inspector={drawers.node}>
      <div className={PAGE}>
        {heading}
        <TopBarPortal>
          <DateRangePicker
            value={picked.value}
            onValueChange={picked.onValueChange}
            today={today}
            timeZone={project.timeZone}
            maxDays={CEILING_RANGE_DAYS}
          />
        </TopBarPortal>
        {overview.status === 'error' ? null : (
          <MeasuresStrip
            overview={data}
            platform={platformLabel}
            status={overview.refetching ? 'refetching' : 'ready'}
          />
        )}
        {data === undefined ? null : <FanoutNotes overview={data} platform={platformLabel} without={withoutLabels} />}
        <div className="relative">
          <div className="border-b border-border-subtle">
            <TabNav
              variant="segmented"
              label={t('tabs.label')}
              items={FANOUT_TABS.map((target) => ({
                href: tabHref(workspaceSlug, project.slug, target, address),
                label: t(`tabs.${target}`),
                current: tab === target,
              }))}
            />
          </div>
          <RefetchBar active={overview.refetching} position="under-section-heading" />
        </div>
        {main}
      </div>
    </InspectorLayout>
  );
}
