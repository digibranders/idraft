'use client';

import { Ban } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';

import type { ExportSpec } from './cann-export';
import { ExportButton } from './cann-export-button';
import { ConflictStrip } from './cann-strip';
import { KeywordView } from './keyword-view';
import { isKeywordGone } from './cann-model';
import { useConflicts } from './cann-reads';
import { useCannState } from './cann-state';
import { ReadError } from './cann-view-parts';
import { ScopeToolbar, type GroupChoice } from './scope-toolbar';
import { useFocusReturn } from './use-focus-return';
import { useSearchDraft } from './use-search-draft';
import { InspectorLayout } from '@/components/app/inspector/inspector-layout';
import { useInspector } from '@/components/app/inspector/use-inspector';
import { EmptyState } from '@/components/app/status/empty-state';
import { RefetchBar } from '@/components/app/status/refetch-bar';
import { CannOrderContext } from '@/lib/inspector/cann-order';
import { useKeywordGroups } from '@/lib/keywords/taxonomy-reads';
import { useCan } from '@/lib/permissions';
import { rankingsPath } from '@/lib/routes/paths';

export interface CannProject {
  id: string;
  slug: string;
  name: string;
}

export interface CannScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: CannProject;
  /**
   * The keyword inspector (`inspect=cann-keyword:<id>`), which the route composes (`CannKeywordInspector`), as the
   * Citations route does for the prompt inspector. It reads the table's order from `CannOrderContext`.
   */
  keywordInspector?: ReactNode;
}

const NO_GROUPS: readonly GroupChoice[] = [];

/** SEO > Cannibalization (docs/33 section 7): the scope toolbar, the strip of figures and the table panel. */
export function CannScreen(props: CannScreenProps): ReactNode {
  const t = useTranslations('cannibalization');
  const canRead = useCan('data:read');
  if (!canRead) {
    return (
      <div className="flex flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5">
        <h1 className="sr-only">{t('title')}</h1>
        <EmptyState icon={Ban} title={t('noAccessTitle')} reason={t('noAccessReason')} headingLevel={2} />
      </div>
    );
  }
  return <CannContent {...props} />;
}

function CannContent({ workspaceId, workspaceSlug, project, keywordInspector }: CannScreenProps): ReactElement {
  const scope = useMemo(() => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const { state, set, resetScope, isDefaultScope } = useCannState();
  const groups = useKeywordGroups(scope);
  const groupChoices = useMemo(
    (): readonly GroupChoice[] | null =>
      groups.data === undefined
        ? groups.isError
          ? NO_GROUPS
          : null
        : groups.data.data.map((group) => ({ id: group.group_id, name: group.path })),
    [groups.data, groups.isError],
  );

  const conflicts = useConflicts(scope, state);

  const commitSearch = useCallback((search: string) => set({ search }), [set]);
  const [searchText, setSearchText] = useSearchDraft(state.search, commitSearch);

  // The table in view registers itself here, so the Export button in the toolbar saves that table
  const [exportSpec, setExportSpec] = useState<ExportSpec | null>(null);
  const onExportChange = useCallback((spec: ExportSpec | null) => setExportSpec(spec), []);

  const inspector = useInspector();
  const [order, setOrder] = useState<readonly string[]>([]);
  const openId = inspector.target?.type === 'cann-keyword' ? inspector.target.id : null;
  // The inspector is a new object on every render; the table's columns must not rebuild with it
  const inspectorRef = useRef(inspector);
  useEffect(() => {
    inspectorRef.current = inspector;
  });
  // Closing the drawer returns focus to the row it opened from, or to the row of the keyword it was stepped to
  const rememberOpener = useFocusReturn(openId);
  const openRow = useCallback(
    (row: { tracked_keyword_id: string }, opener: HTMLElement | null, tabId?: string): void => {
      rememberOpener(opener);
      inspectorRef.current.open(
        { type: 'cann-keyword', id: row.tracked_keyword_id },
        tabId === undefined ? undefined : { tab: tabId },
      );
    },
    [rememberOpener],
  );
  const drawer = openId === null ? null : (keywordInspector ?? null);

  // A keyword that the scope or the group no longer holds has nothing to show: the drawer closes (no raw load error)
  const gone =
    openId !== null &&
    isKeywordGone({
      ready: conflicts.status === 'ready' && conflicts.data !== undefined,
      refetching: conflicts.refetching,
      ids: conflicts.data?.items.map((row) => row.tracked_keyword_id) ?? [],
      total: conflicts.data?.meta.total,
      id: openId,
    });
  useEffect(() => {
    if (gone) inspectorRef.current.close();
  }, [gone]);

  return (
    <CannOrderContext.Provider value={order}>
      <InspectorLayout inspector={drawer}>
        {/* The table panel fills what the toolbar and the strip leave, so the table is in view without scrolling the page */}
        <div className="flex h-page-body min-h-page-body-min flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5">
          <ScopeToolbar
            state={state}
            groups={groupChoices}
            isDefaultScope={isDefaultScope}
            dateTo={conflicts.data?.meta.date_to ?? null}
            actions={<ExportButton spec={exportSpec} />}
            onChange={set}
            onReset={resetScope}
          />
          {conflicts.status === 'error' ? (
            <ReadError read={conflicts} />
          ) : (
            <div className="relative">
              <ConflictStrip
                list={conflicts.data}
                status={conflicts.refetching ? 'refetching' : 'ready'}
                days={state.days}
              />
              <RefetchBar active={conflicts.refetching} position="under-section-heading" />
            </div>
          )}
          <KeywordView
            read={conflicts}
            state={state}
            set={set}
            search={searchText}
            onSearchChange={setSearchText}
            activeId={openId}
            onOpen={openRow}
            onOrderChange={setOrder}
            onExportChange={onExportChange}
            keywordsHref={rankingsPath(workspaceSlug, project.slug)}
          />
        </div>
      </InspectorLayout>
    </CannOrderContext.Provider>
  );
}
