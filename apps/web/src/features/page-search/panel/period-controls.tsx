'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { SEARCH_CONSOLE_ZONE } from '../period';
import type { CompareParam } from '../types';
import { DateRangePicker } from '@/components/app/date-range/date-range-picker';
import { CEILING_RANGE_DAYS, type DateRangeValue } from '@/components/app/date-range/range-model';
import { Select, type SelectOption } from '@/components/ui/select';

const COMPARES: readonly CompareParam[] = ['previous_period', 'previous_year', 'none'];
const COMPARE_KEYS = { previous_period: 'previousPeriod', previous_year: 'previousYear', none: 'none' } as const;

export interface PeriodControlsProps {
  value: DateRangeValue;
  onValueChange: (value: DateRangeValue) => void;
  compare: CompareParam;
  onCompareChange: (compare: CompareParam) => void;
  /** The last final day: the last day the picker allows. */
  finalThrough: string;
  /** The project's calendar day, which This month and Last month follow. */
  calendarDay: string;
}

/** Period and Compare with, the two controls of the panel and of Monitoring. */
export function PeriodControls({
  value,
  onValueChange,
  compare,
  onCompareChange,
  finalThrough,
  calendarDay,
}: PeriodControlsProps): ReactElement {
  const t = useTranslations('pageSearch');
  const options: SelectOption<CompareParam>[] = COMPARES.map((one) => ({
    value: one,
    label: t(`compare.${COMPARE_KEYS[one]}`),
  }));
  const chosen = t(`compare.${COMPARE_KEYS[compare]}`);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateRangePicker
        size="sm"
        word={t('period')}
        value={value}
        onValueChange={onValueChange}
        timeZone={SEARCH_CONSOLE_ZONE}
        today={finalThrough}
        calendarDay={calendarDay}
        maxDays={CEILING_RANGE_DAYS}
      />
      <Select
        size="sm"
        className="w-72 max-w-full"
        value={compare}
        onValueChange={onCompareChange}
        options={options}
        placeholder={t('compareWith')}
        aria-label={`${t('compareWith')}: ${chosen}`}
        listLabel={t('compareWith')}
      />
    </div>
  );
}
