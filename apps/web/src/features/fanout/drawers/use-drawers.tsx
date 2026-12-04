'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { DrawerLink, DrawerType } from '../tab-context';
import { PromptDrawer } from './prompt-drawer';
import { QueryDrawer } from './query-drawer';
import { parseQueryTargetId, queryTargetId } from './targets';
import type { DrawerOpeners } from './types';
import { DEFAULT_INSPECTOR_TAB, useInspector } from '@/components/app/inspector/use-inspector';
import type { SourceScope } from '@/lib/citations/types';
import type { FanoutFilters } from '@/lib/fanout';
import { useFocusReturn } from '@/lib/inspector/use-focus-return';
import { useInspectorStepping } from '@/lib/inspector/use-inspector-stepping';

export interface UseDrawersInput {
  source: SourceScope;
  /** `undefined` while the page has no platform to read: no drawer is drawn then. */
  filters: FanoutFilters | undefined;
  /** The platform and the window in view, the badges of a drawer's header. */
  scopeParts: readonly string[];
  platform: string;
  timeZone: string;
}

/**
 * The page's two drawers in one place: `inspect=fanout-query:<engine>:<text>` and `inspect=fanout-prompt:<id>`, the
 * order each table shows for J, K and "i of n", and the focus that goes back to the row on close. Returns the link the
 * tabs open drawers through and the drawer to draw, if one is open. The drawers themselves live in
 * `query-drawer.tsx` and `prompt-drawer.tsx`, one tab agent each.
 */
export function useDrawers({ source, filters, scopeParts, platform, timeZone }: UseDrawersInput): {
  link: DrawerLink;
  node: ReactNode;
} {
  const tQuery = useTranslations('fanout.page.queries.drawer');
  const tPrompt = useTranslations('fanout.page.prompts.drawer');
  const inspector = useInspector();
  const [queryOrder, setQueryOrder] = useState<readonly string[]>([]);
  const [promptOrder, setPromptOrder] = useState<readonly string[]>([]);
  const rememberOpener = useFocusReturn(inspector.target !== null);
  const { open, target } = inspector;

  const queryStepping = useInspectorStepping({
    inspector,
    type: 'fanout-query',
    order: queryOrder,
    typeLabel: tQuery('type'),
    typeNoun: tQuery('noun'),
  });
  const promptStepping = useInspectorStepping({
    inspector,
    type: 'fanout-prompt',
    order: promptOrder,
    typeLabel: tPrompt('type'),
    typeNoun: tPrompt('noun'),
  });

  // `open` is a new function each render; the link must not be, or a table that sets its order from an effect would loop
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const setOrder = useCallback((type: DrawerType, ids: readonly string[]): void => {
    const set = type === 'fanout-query' ? setQueryOrder : setPromptOrder;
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

  const engineCode = filters?.engine.engine_code;
  const openers = useMemo(
    (): DrawerOpeners => ({
      query: (text, ids) => {
        if (engineCode === undefined) return;
        if (ids !== undefined) setQueryOrder(ids);
        openRef.current({ type: 'fanout-query', id: queryTargetId(engineCode, text) }, { tab: DEFAULT_INSPECTOR_TAB });
      },
      prompt: (promptId, ids) => {
        if (ids !== undefined) setPromptOrder(ids);
        openRef.current({ type: 'fanout-prompt', id: promptId }, { tab: DEFAULT_INSPECTOR_TAB });
      },
    }),
    [engineCode],
  );

  let node: ReactNode = null;
  if (filters !== undefined) {
    const base = {
      source,
      filters,
      scopeParts,
      platform,
      timeZone,
      tab: inspector.tab,
      onTabChange: inspector.setTab,
      onClose: inspector.close,
      open: openers,
    };
    if (target?.type === 'fanout-query') {
      // An address that names another platform, or no text, opens nothing
      const named = parseQueryTargetId(target.id);
      if (named !== null && named.engine === filters.engine.engine_code) {
        node = (
          <QueryDrawer
            key={`${source.projectId}:${filters.from}:${filters.to}`}
            {...base}
            text={named.text}
            stepping={queryStepping}
          />
        );
      }
    }
    if (target?.type === 'fanout-prompt') {
      node = (
        <PromptDrawer
          key={`${source.projectId}:${filters.from}:${filters.to}`}
          {...base}
          promptId={target.id}
          stepping={promptStepping}
        />
      );
    }
  }
  return { link, node };
}
