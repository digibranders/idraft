'use client';

import { useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';

import { PERIODS, periodRange, type Period } from './cann-model';
import { PickerTrigger } from '@/components/app/date-range/date-range-picker';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import { formatDateRange } from '@/lib/format';

const PERIOD_KEY = { 14: 'days14', 30: 'days30', 90: 'days90' } as const satisfies Record<Period, string>;

export interface CannPeriodControlProps {
  days: Period;
  /** The last day of the period the page has read, for the date range under each option; `null` until it has. */
  dateTo: string | null;
  onChange: (days: Period) => void;
}

/**
 * The period of the page, in the top bar: the button of the shared date range picker, opening the three windows the
 * daily checks are read over. They are not free dates, so the picker's calendar does not apply.
 */
export function CannPeriodControl({ days, dateTo, onChange }: CannPeriodControlProps): ReactElement {
  const t = useTranslations('cannibalization.toolbar');
  const range = useTranslations('common.dateRange');
  const items = useMemo(
    (): readonly MenuItemDef[] =>
      PERIODS.map((value) => {
        const window = dateTo === null ? null : periodRange(dateTo, value);
        return {
          id: String(value),
          label: t(PERIOD_KEY[value]),
          kind: 'radio',
          checked: value === days,
          closeOnClick: true,
          detail: window === null ? undefined : formatDateRange(window.from, window.to),
          onSelect: () => onChange(value),
        };
      }),
    [t, dateTo, days, onChange],
  );
  const window = dateTo === null ? null : periodRange(dateTo, days);
  const label = t(PERIOD_KEY[days]);
  return (
    <Menu
      align="end"
      trigger={
        <PickerTrigger
          accessibleName={t('trigger', { name: t('period'), value: label })}
          long={label}
          short={range('short', { days })}
          tooltip={window === null ? label : formatDateRange(window.from, window.to)}
          size="md"
        />
      }
      items={items}
    />
  );
}
