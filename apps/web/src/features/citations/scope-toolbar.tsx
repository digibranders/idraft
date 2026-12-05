'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import type { BoardEngine, TopicTerm, TrackedCompetitor } from './board-reads';
import type { BoardState } from './board-state';
import { CompetitorPicker } from './competitor-picker';
import { FilterBar } from '@/components/app/filters/filter-bar';
import type { FilterField, FilterValues } from '@/components/app/filters/types';
import { enumValuesOf } from '@/lib/filters/filter-values';

export interface ScopeToolbarProps {
  state: Pick<BoardState, 'platform' | 'group' | 'competitors'>;
  engines: readonly BoardEngine[];
  /** The topic terms; `null` while they load. */
  terms: readonly TopicTerm[] | null;
  tracked: readonly TrackedCompetitor[] | null;
  onChange: (patch: Partial<BoardState>) => void;
  /** The competitors popover, which the gap tab's empty state opens too (C 681). */
  pickerOpen: boolean;
  onPickerOpenChange: (open: boolean) => void;
}

/** The chips the scope shows: none while every platform and every group read. */
export const scopeFilterValues = (state: Pick<BoardState, 'platform' | 'group'>): FilterValues => ({
  ...(state.platform === 'all' ? {} : { platform: { kind: 'enum', values: [state.platform] } }),
  ...(state.group === 'all' ? {} : { group: { kind: 'enum', values: [state.group] } }),
});

/** The scope a filter bar's values name, checked against the engines the project has; every other value reads all. */
export function scopeFromFilterValues(
  values: FilterValues,
  engines: readonly BoardEngine[],
): Pick<BoardState, 'platform' | 'group'> {
  const platform = enumValuesOf(values['platform'])[0];
  const known = engines.find((engine) => engine.code === platform);
  return { platform: known?.code ?? 'all', group: enumValuesOf(values['group'])[0] ?? 'all' };
}

/**
 * The page's header row (C 110 to 198), as Keywords has it: the filter bar, where Platform and Group narrow the rows, and
 * the competitors picker beside it, which chooses the gap columns and so is not a filter. The runs and Export are in the
 * top bar (`RunsControl`, `TopBarActions`). The page title is for screen readers only (3.1).
 */
export function ScopeToolbar(props: ScopeToolbarProps): ReactElement {
  const t = useTranslations('citations');
  const { state, engines, terms, tracked, onChange } = props;
  const fields = useMemo(
    (): readonly FilterField[] => [
      {
        kind: 'enum',
        id: 'platform',
        label: t('toolbar.platform'),
        multi: false,
        options: engines.map((engine) => ({ value: engine.code, label: engine.label })),
      },
      {
        kind: 'enum',
        id: 'group',
        label: t('toolbar.group'),
        multi: false,
        options: (terms ?? []).map((term) => ({ value: term.id, label: term.name })),
        optionsLoading: terms === null,
      },
    ],
    [t, engines, terms],
  );
  return (
    <section aria-label={t('toolbar.label')} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="sr-only">{t('title')}</h1>
      <div className="min-w-0 flex-1 basis-24">
        <FilterBar
          fields={fields}
          values={scopeFilterValues(state)}
          onChange={(values) => onChange(scopeFromFilterValues(values, engines))}
        />
      </div>
      <CompetitorPicker
        tracked={tracked ?? []}
        chosen={state.competitors}
        onChange={(competitors) => onChange({ competitors })}
        open={props.pickerOpen}
        onOpenChange={props.onPickerOpenChange}
      />
    </section>
  );
}
