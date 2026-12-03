'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { DrawerLink, DrawerType } from '../tab-context';
import { PageDrawer } from './page-drawer';
import { PromptDrawer } from './prompt-drawer';
import { DEFAULT_INSPECTOR_TAB, useInspector } from '@/components/app/inspector/use-inspector';
import { useFocusReturn } from '@/lib/inspector/use-focus-return';
import { useInspectorStepping } from '@/lib/inspector/use-inspector-stepping';
import type { FootprintProject, ScopeQuery } from '@/lib/site-footprint/queries';

export interface UseDrawersInput {
  project: FootprintProject;
  scope: ScopeQuery;
  /** The brand and the platform in view, the badges of a drawer's header. */
  scopeParts: readonly string[];
}

/**
 * The page's two drawers in one place (WP-79): `inspect=footprint-page:<id>` and `inspect=footprint-prompt:<id>`, the
 * order each table shows for J, K and "i of n", and the focus that goes back to the row on close. Returns the link the tabs
 * open drawers through and the drawer to draw, if one is open. The brand change that closes a drawer is the state's write.
 */
export function useDrawers({ project, scope, scopeParts }: UseDrawersInput): { link: DrawerLink; node: ReactNode } {
  const t = useTranslations('siteFootprint');
  const inspector = useInspector();
  const [pageOrder, setPageOrder] = useState<readonly string[]>([]);
  const [promptOrder, setPromptOrder] = useState<readonly string[]>([]);
  const rememberOpener = useFocusReturn(inspector.target !== null);
  const { open, target } = inspector;

  const pageStepping = useInspectorStepping({
    inspector,
    type: 'footprint-page',
    order: pageOrder,
    typeLabel: t('pageDrawer.type'),
    typeNoun: t('pageDrawer.noun'),
  });

  const promptStepping = useInspectorStepping({
    inspector,
    type: 'footprint-prompt',
    order: promptOrder,
    typeLabel: t('promptDrawer.type'),
    typeNoun: t('promptDrawer.noun'),
  });

  // `open` is a new function each render; the link must not be, or a table that sets its order from an effect would loop
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const setOrder = useCallback((type: DrawerType, ids: readonly string[]): void => {
    const set = type === 'footprint-page' ? setPageOrder : setPromptOrder;
    // The same order again is no change: a new array would draw the page again
    set((current) =>
      current.length === ids.length && current.every((id, index) => id === ids[index]) ? current : ids,
    );
  }, []);
  const targetType = target?.type;
  const targetId = target?.id;
  const link = useMemo(
    (): DrawerLink => ({
      activeId: (type: DrawerType) => (targetType === type ? (targetId ?? null) : null),
      open: (type, id, opener) => {
        rememberOpener(opener);
        // A drawer opened from a table starts on its first tab
        openRef.current({ type, id }, { tab: DEFAULT_INSPECTOR_TAB });
      },
      setOrder,
    }),
    [targetType, targetId, rememberOpener, setOrder],
  );

  const openPrompt = useCallback(
    (promptId: string, ids: readonly string[]): void => {
      setPromptOrder(ids);
      open({ type: 'footprint-prompt', id: promptId }, { tab: DEFAULT_INSPECTOR_TAB });
    },
    [open],
  );

  let node: ReactNode = null;
  if (target?.type === 'footprint-page') {
    node = (
      <PageDrawer
        key={`${project.projectId}:${scope.brand ?? ''}:${scope.platform ?? ''}`}
        project={project}
        scope={scope}
        pageId={target.id}
        scopeParts={scopeParts}
        stepping={pageStepping}
        tab={inspector.tab}
        onTabChange={inspector.setTab}
        onClose={inspector.close}
        onOpenPrompt={openPrompt}
      />
    );
  }
  if (target?.type === 'footprint-prompt') {
    node = (
      <PromptDrawer
        key={`${project.projectId}:${scope.brand ?? ''}:${scope.platform ?? ''}`}
        project={project}
        scope={scope}
        answerId={target.id}
        scopeParts={scopeParts}
        stepping={promptStepping}
        tab={inspector.tab}
        onTabChange={inspector.setTab}
        onClose={inspector.close}
      />
    );
  }
  return { link, node };
}
