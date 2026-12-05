'use client';

import { Undo2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo, useRef, type ReactElement } from 'react';

import { useOverview } from '../overview-context';
import { BrandedFilter, PAGE_CONTROLS } from './branded-filter';
import { CompareSelect } from './compare-select';
import { CountryControl } from './country-control';
import { FiltersSheet, SheetRow } from './filters-sheet';
import { OverviewRange } from './overview-range';
import { canResetScope, changedFilterCount, RESET_PATCH, singlePlatform } from './scope-model';
import { topicField } from './topic-options';
import { useTopicTree } from './use-topic-tree';
import { byEngineOrder } from '@/components/app/engine/order';
import { FilterBar } from '@/components/app/filters/filter-bar';
import type { FilterField, FilterValues } from '@/components/app/filters/types';
import { useUrlFilters } from '@/components/app/filters/use-url-filters';
import { IconButton } from '@/components/ui/icon-button';
import { toast } from '@/components/ui/toast';
import { useMediaQuery } from '@/lib/dom/use-media-query';
import { formatList } from '@/lib/format';
import { enumValuesOf } from '@/lib/filters/filter-values';

/**
 * The scope controls of the page: the filter bar (Platform and Group are its fields, as chips), Compare, then Reset scope
 * (always in its place, invisible while the scope is the default), then the Branded filter ("Branded: Excluded" is a
 * chip from the default; "+ Filter" shows only while the chip is removed). The served preview has no Branded control:
 * the real app keeps it, with the `branded` URL key, by the owner's decision (OV-SCOPE-10, OV-SCOPE-11 differ). The
 * window and the location are scope the top bar owns and Reset leaves them alone. From 768 px the top bar holds the
 * window and the country; below it everything is behind one Filters button. The controls only write the scope; the
 * numbers and the cards read it back.
 */
export function ScopeBar(): ReactElement {
  const t = useTranslations('aiOverview.scope');
  const tShell = useTranslations('aiOverview.shell');
  const locale = useLocale();
  const { scope, setScope, engines } = useOverview();
  const onPage = useMediaQuery(PAGE_CONTROLS);
  const { tree, pending } = useTopicTree();
  const barRef = useRef<HTMLDivElement>(null);

  const choices = useMemo(
    (): { code: string; label: string }[] =>
      byEngineOrder(
        (engines.data ?? []).filter((engine) => engine.is_enabled),
        (engine) => engine.engine.engine_code,
      ).map((engine) => ({ code: engine.engine.engine_code, label: engine.engine.label })),
    [engines.data],
  );
  const below = useCallback((label: string): string => t('topicIncludesBelow', { topic: label }), [t]);
  const topic = useMemo(() => topicField({ tree, pending, label: t('topic'), below }), [tree, pending, t, below]);
  // The URL's own words about what it could not read: Topic and Engines of a link are checked against what the
  // project has once both are known, and the person is told once of what was left out (the Prompts page's rule).
  // The bar draws only Topic and Branded; the engines are the control before it.
  const linked = useMemo(
    (): FilterField[] => [
      topic,
      {
        id: 'engine',
        kind: 'enum',
        label: tShell('platform'),
        multi: true,
        optionsLoading: engines.data === undefined,
        options: choices.map((choice) => ({ value: choice.code, label: choice.label })),
      },
    ],
    [topic, tShell, engines.data, choices],
  );
  useUrlFilters(linked, {
    onDropped: (dropped) =>
      toast({
        type: 'info',
        title: t('droppedTitle', { count: dropped.length }),
        description: t('droppedDescription', {
          fields: formatList(
            dropped.map((field) => field.label),
            locale,
          ),
        }),
      }),
  });

  // Platform and Group narrow the numbers, so they are filters of the "+ Filter" bar (the page-headers rule), under the
  // same URL keys as before: `engine` (one platform) and `topic` (the topic and the topics below it)
  const barFields = useMemo(
    (): FilterField[] => [
      {
        id: 'engine',
        kind: 'enum',
        label: tShell('platform'),
        multi: false,
        optionsLoading: engines.data === undefined,
        options: choices.map((choice) => ({ value: choice.code, label: choice.label })),
      },
      topic,
    ],
    [tShell, engines.data, choices, topic],
  );
  const platform = singlePlatform(scope);
  const barValues = useMemo(
    (): FilterValues => ({
      ...(platform === null ? {} : { engine: { kind: 'enum', values: [platform] } }),
      ...(scope.topic === null ? {} : { topic: { kind: 'enum', values: [scope.topic] } }),
    }),
    [platform, scope.topic],
  );
  // Only what the person changed is written: a link that names several platforms is not undone by choosing a group
  const changeBar = (next: FilterValues): void => {
    const nextPlatform = enumValuesOf(next.engine)[0] ?? null;
    const nextTopic = enumValuesOf(next.topic)[0] ?? null;
    setScope({
      ...(nextPlatform === platform ? {} : { engines: nextPlatform === null ? null : [nextPlatform] }),
      ...(nextTopic === scope.topic ? {} : { topic: nextTopic }),
    });
  };

  const changed = changedFilterCount(scope);
  const reset = (): void => {
    setScope(RESET_PATCH);
    // The button goes with the last change: focus moves to the first control of the bar instead of the page
    barRef.current?.querySelector<HTMLElement>('button')?.focus();
  };

  const controls = (
    <div ref={barRef} className="flex flex-wrap items-center gap-2">
      <div className="min-w-0">
        <FilterBar fields={barFields} values={barValues} onChange={changeBar} hideClear />
      </div>
      <CompareSelect scope={scope} onCompareChange={setScope} />
      {/* Always in its place, invisible (and out of the tab order) while the scope is the default, so it never moves the row */}
      <IconButton
        icon={Undo2}
        label={tShell('resetScope')}
        variant="ghost"
        size="icon"
        onClick={reset}
        className={canResetScope(scope) ? undefined : 'invisible'}
      />
    </div>
  );

  if (!onPage) {
    return (
      <section aria-label={t('bar')} className="flex flex-col">
        <FiltersSheet count={changed}>
          <SheetRow label={t('window')}>
            <OverviewRange />
          </SheetRow>
          <SheetRow label={t('location')}>
            <CountryControl showName />
          </SheetRow>
          {controls}
          <BrandedFilter />
        </FiltersSheet>
      </section>
    );
  }
  // The window and the location are in the top bar from 768 px, drawn by the page header ahead of Export, so the
  // top bar keeps its order of location, period, Export
  return <section aria-label={t('bar')}>{controls}</section>;
}
