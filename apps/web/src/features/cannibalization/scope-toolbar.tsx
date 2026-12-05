'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { groupFilterValues, groupFromFilterValues, type CannState } from './cann-model';
import { DeviceToggle } from '@/components/app/device-toggle';
import { FilterBar } from '@/components/app/filters/filter-bar';
import type { FilterField } from '@/components/app/filters/types';

export interface GroupChoice {
  id: string;
  name: string;
}

export interface ScopeToolbarProps {
  state: Pick<CannState, 'device' | 'group'>;
  /** The project's keyword groups; `null` while they load. */
  groups: readonly GroupChoice[] | null;
  onChange: (patch: Partial<CannState>) => void;
}

/**
 * The page's header row (docs/33 section 7.1), as Keywords has it: the Desktop and Mobile switch and the filter bar,
 * where the keyword group is the one filter. The period and Export are in the top bar (`CannPeriodControl`, `ExportButton`).
 */
export function ScopeToolbar({ state, groups, onChange }: ScopeToolbarProps): ReactElement {
  const t = useTranslations('cannibalization');
  const fields = useMemo(
    (): readonly FilterField[] => [
      {
        kind: 'enum',
        id: 'group',
        label: t('toolbar.group'),
        multi: false,
        options: (groups ?? []).map((group) => ({ value: group.id, label: group.name })),
        optionsLoading: groups === null,
      },
    ],
    [t, groups],
  );
  return (
    <section aria-label={t('toolbar.label')} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="sr-only">{t('title')}</h1>
      <DeviceToggle
        value={state.device}
        onValueChange={(device) => onChange({ device })}
        label={t('toolbar.device')}
        desktopLabel={t('toolbar.desktop')}
        mobileLabel={t('toolbar.mobile')}
      />
      <div className="min-w-0 flex-1 basis-24">
        <FilterBar
          fields={fields}
          values={groupFilterValues(state.group)}
          onChange={(values) => onChange({ group: groupFromFilterValues(values) })}
          hideAddWhenFull
        />
      </div>
    </section>
  );
}
