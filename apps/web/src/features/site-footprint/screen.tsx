'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useMemo, type ReactElement, type ReactNode } from 'react';

import { useDrawers } from './drawers/use-drawers';
import { BrandActions } from './brand-actions';
import { MeasuresStrip } from './measures-strip';
import { pageStateOf } from './page-state';
import { RefreshControl } from './refresh-control';
import { PageStateView } from './page-state-view';
import { useFootprintRead } from './reads';
import { useFootprintState } from './state';
import { TabBody } from './tab-body';
import { Toolbar } from './toolbar';
import { useFootprintExport } from './use-export';
import { MarketChip } from './market-chip';
import type { TabContext } from './tab-context';
import { tabHref } from './tab-href';
import type { FootprintTab } from './tabs';
import { isOwnSite, siteOf, subjectOf } from './text';
import { TabNav, type TabNavItem } from '@/components/app/shell/tab-nav';
import { InspectorLayout } from '@/components/app/inspector/inspector-layout';
import { TopBarActions } from '@/components/app/shell/top-bar-actions';
import { TopBarPortal } from '@/components/app/shell/top-bar-slot';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { useExportLabels } from '@/lib/export/use-export-words';
import { useCan } from '@/lib/permissions';
import { projectPath } from '@/lib/routes/paths';
import { brandsQuery, overviewQuery } from '@/lib/site-footprint/queries';
import { messageKey } from '@/lib/site-footprint/message-key';

export interface SiteFootprintScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: { id: string; slug: string; name: string };
  tab: FootprintTab;
}

/** The sort keys of the tabs that sort, as the routes take them (WP-78 section 3). */
const SORTS: Readonly<Record<FootprintTab, readonly string[]>> = {
  overview: [],
  pages: ['answers', 'volume', 'path', 'domain', 'first_seen', 'last_seen'],
  prompts: ['query', 'volume', 'pages_cited', 'sources', 'last_seen', 'fanout'],
  competition: [],
  'first-party': [],
};
/** The project settings screen, where the paid read is switched on (WP-79 D-7). */
const SETTINGS_PATH = '/settings';
// A constant, not a literal in the JSX: the i18n rule reads strings there as visible text
const EXPORT_CSV = 'csv';
const EXPORT_XLSX = 'xlsx';
/** The tabs of the page, in order: each is a route. */
const TAB_ORDER: readonly FootprintTab[] = ['overview', 'pages', 'prompts', 'competition', 'first-party'];
const TAB_LABEL = {
  overview: 'overview',
  pages: 'pages',
  prompts: 'prompts',
  competition: 'competition',
  'first-party': 'firstParty',
} as const;

/** AI > Site footprint (WP-79, the design preview's #/footprint): toolbar, measures, the five tabs and their drawers. */
export function SiteFootprintScreen(props: SiteFootprintScreenProps): ReactNode {
  const t = useTranslations('siteFootprint');
  const canRead = useCan('data:read');
  if (!canRead) {
    return (
      <div className="flex flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5">
        <h1 className="sr-only">{t('title')}</h1>
        <EmptyState icon={Ban} title={t('noAccessTitle')} reason={t('noAccessReason')} headingLevel={2} />
      </div>
    );
  }
  return <ScreenContent {...props} />;
}

function ScreenContent({ workspaceId, workspaceSlug, project, tab }: SiteFootprintScreenProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const canChangeSettings = useCan('projects:write');
  const settingsHref = canChangeSettings ? projectPath(workspaceSlug, project.slug, SETTINGS_PATH) : null;
  const source = useMemo(() => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const brands = useFootprintRead(useQuery(brandsQuery(source)));
  const brandDomains = useMemo(
    () => (brands.data === undefined ? null : brands.data.data.map((brand) => brand.domain)),
    [brands.data],
  );
  const ownSite = brands.data?.data.find((brand) => brand.kind === 'own')?.domain ?? null;
  const { state, set } = useFootprintState({ brands: brandDomains, sorts: SORTS[tab] });
  const scope = useMemo(
    () => ({ ...(state.brand === null ? {} : { brand: state.brand }), platform: state.platform }),
    [state.brand, state.platform],
  );
  const overview = useFootprintRead(useQuery({ ...overviewQuery(source, scope), placeholderData: keepPreviousData }));
  const data = overview.data;
  const drawers = useDrawers({
    project: source,
    scope,
    scopeParts: [data?.brand ?? ownSite ?? '', t(`platforms.${messageKey(state.platform)}`)].filter(
      (part) => part !== '',
    ),
  });
  const exported = useFootprintExport(source, scope, state, tab);
  const exportLabels = useExportLabels();
  const firstParty = tab === 'first-party';

  // The tabs are routes; the brand and the platform go with them, the search, sort and drawer do not
  const address = useSearchParams().toString();
  const hrefOf = (target: FootprintTab): TabNavItem['href'] => tabHref(workspaceSlug, project.slug, target, address);
  const tabs = (
    <TabNav
      label={t('tabs.label')}
      items={TAB_ORDER.map((target) => ({
        href: hrefOf(target),
        label: t(`tabs.${TAB_LABEL[target]}`),
        current: tab === target,
      }))}
    />
  );

  let main: ReactNode = null;
  if (overview.status === 'error') {
    main = (
      <InlineError
        title={t('loadFailedTitle')}
        reason={t('loadFailedReason')}
        errorId={overview.errorId}
        onRetry={overview.retry}
        retrying={overview.retrying}
        retryLabel={t('retry')}
      />
    );
  } else if (data !== undefined && ownSite !== null) {
    const brand = data.brand;
    const own = isOwnSite(brand, ownSite);
    const pageState = tab === 'first-party' ? null : pageStateOf(data, state.platform);
    if (pageState !== null) {
      main = (
        <PageStateView
          state={pageState}
          reason={data.state_reason}
          platform={state.platform}
          own={own}
          domain={brand}
          knownAnswers={data.known_answers}
          settingsHref={settingsHref}
          readAction={
            <RefreshControl
              project={source}
              workspaceSlug={workspaceSlug}
              projectSlug={project.slug}
              brand={brand}
              site={siteOf(brand, ownSite, t)}
              kind="read"
              reading={false}
            />
          }
          brandActions={
            own ? null : (
              <BrandActions
                project={source}
                domain={brand}
                removable={brands.data?.data.find((entry) => entry.domain === brand)?.kind === 'added'}
                canRemove={canChangeSettings}
                onBack={() => set({ brand: null })}
              />
            )
          }
        />
      );
    } else {
      const context: TabContext = {
        project: source,
        workspaceSlug,
        projectSlug: project.slug,
        state,
        set,
        overview: data,
        scope,
        ownSite,
        subject: subjectOf(brand, ownSite, t),
        own,
        brand,
        drawer: drawers.link,
      };
      main = <TabBody tab={tab} context={context} refetching={overview.refetching} />;
    }
  }

  return (
    <InspectorLayout inspector={drawers.node}>
      <div className="flex flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5">
        <h1 className="sr-only">{t('title')}</h1>
        {/* From md up the location chip sits in the top bar, before the fixed controls; the toolbar keeps it below md */}
        {!firstParty && data !== undefined ? (
          <TopBarPortal>
            <MarketChip market={data.market} placement="topbar" />
          </TopBarPortal>
        ) : null}
        <TopBarActions
          export={{
            label: t('toolbar.export'),
            disabled: firstParty || exported.exporting,
            items: [
              { id: EXPORT_XLSX, label: exportLabels.xlsx, onSelect: exported.runWorkbook },
              { id: EXPORT_CSV, label: t('toolbar.exportCsv'), onSelect: exported.run },
            ],
          }}
        />
        <Toolbar
          project={source}
          brand={state.brand}
          platform={state.platform}
          onBrandChange={(brand) => set({ brand })}
          onPlatformChange={(platform) => set({ platform })}
          brands={brands.data}
          ownSite={ownSite}
          overview={data}
          canAddBrand={canChangeSettings}
          firstParty={firstParty}
          refresh={
            data !== undefined &&
            ownSite !== null &&
            !firstParty &&
            (data.state === 'ready' || data.state === 'reading') ? (
              <RefreshControl
                project={source}
                workspaceSlug={workspaceSlug}
                projectSlug={project.slug}
                brand={data.brand}
                site={siteOf(data.brand, ownSite, t)}
                kind="refresh"
                reading={data.state === 'reading'}
              />
            ) : null
          }
        />
        {firstParty || data?.strip === null ? null : (
          <MeasuresStrip overview={data} status={overview.refetching ? 'refetching' : 'ready'} ownSite={ownSite} />
        )}
        <div className="relative">
          <div className="border-b border-border-subtle">{tabs}</div>
          <RefetchBar active={overview.refetching} position="under-section-heading" />
        </div>
        {main}
      </div>
    </InspectorLayout>
  );
}
