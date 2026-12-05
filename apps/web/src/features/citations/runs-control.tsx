'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { RUN_CHOICES } from './board-state';
import { runsLabel, runsNote } from './board-text';
import { PickerTrigger } from '@/components/app/date-range/date-range-picker';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import type { RunSlot, RunsChoice } from '@/lib/citations/board-queries';

export interface RunsControlProps {
  runs: RunsChoice;
  /** `window.trend` of the overview read, for the dates under each choice. */
  trend: readonly RunSlot[];
  timeZone: string;
  latest: string | null;
  onChange: (runs: RunsChoice) => void;
}

/**
 * The period of the page, in the top bar: how many of the latest weekly runs the page reads. The button of the shared
 * date range picker opens the three choices with their dates; runs are not free dates, so no calendar applies.
 */
export function RunsControl({ runs, trend, timeZone, latest, onChange }: RunsControlProps): ReactElement {
  const t = useTranslations('citations');
  const items = useMemo(
    (): readonly MenuItemDef[] =>
      RUN_CHOICES.map((choice) => ({
        id: String(choice),
        label: runsLabel(choice, t),
        kind: 'radio',
        checked: choice === runs,
        closeOnClick: true,
        detail: runsNote(choice, trend, timeZone, latest, t) ?? undefined,
        onSelect: () => onChange(choice),
      })),
    [t, runs, trend, timeZone, latest, onChange],
  );
  const label = runsLabel(runs, t);
  return (
    <Menu
      align="end"
      trigger={
        <PickerTrigger
          accessibleName={t('toolbar.trigger', { name: t('toolbar.runs'), value: label })}
          long={label}
          short={label}
          tooltip={runsNote(runs, trend, timeZone, latest, t) ?? label}
          size="md"
        />
      }
      items={items}
    />
  );
}
