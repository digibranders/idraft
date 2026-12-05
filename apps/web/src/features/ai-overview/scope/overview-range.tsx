'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { useOverview } from '../overview-context';
import { MAX_DAYS } from './use-overview-scope';
import { DateRangePicker } from '@/components/app/date-range/date-range-picker';
import { useZoneDay } from '@/lib/dom/use-zone-day';

/** The window of the page: the picker of the top bar from 768 px, and the first row of the Filters sheet below it. */
export function OverviewRange(): ReactElement {
  const t = useTranslations('aiOverview.scope');
  const { project, scope, setScope } = useOverview();
  const today = useZoneDay(project.timeZone);
  return (
    <DateRangePicker
      value={scope.rangeValue}
      onValueChange={(range) => setScope({ range })}
      today={today}
      timeZone={project.timeZone}
      maxDays={MAX_DAYS}
      word={t('window')}
    />
  );
}
