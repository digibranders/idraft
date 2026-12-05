import type { ReactElement } from 'react';

import { formatDetailDateTime, formatFullDateTime } from '@/lib/format';

export interface DateStampProps {
  instant: string;
  timeZone: string;
  className?: string | undefined;
}

/** A date for a drawer or a detail view ("Oct 31, 2026"), with the full date, time and zone as the hover text. */
export function DateStamp({ instant, timeZone, className }: DateStampProps): ReactElement {
  return (
    <time dateTime={instant} title={formatFullDateTime(instant, timeZone)} className={className}>
      {formatDetailDateTime(instant, timeZone)}
    </time>
  );
}
