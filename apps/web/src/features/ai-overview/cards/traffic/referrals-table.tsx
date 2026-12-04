'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { referralChange, type ReferralBar } from './referrals-model';
import { PlainTable, type PlainColumn } from '@/components/app/table/plain-table';
import type { CsvTable } from '@/lib/csv/csv-write';
import { safeText } from '@/lib/csv/csv-write';
import { formatInteger, formatMetricDelta } from '@/lib/format';

/** The change against the compared period as the bars write it; "Not known" when either count is unknown, never 0. */
function changeText(bar: ReferralBar): string {
  const input = referralChange(bar);
  return input === null ? formatInteger(null) : formatMetricDelta(input).text;
}

interface ReferralHeaders {
  platform: string;
  visits: string;
  change: string;
  engaged: string;
}

/** The headers of the Table view and the CSV, from the card's messages. */
export function useReferralHeaders(): ReferralHeaders {
  const t = useTranslations('aiOverview.sourcesTracking.referrals.headers');
  return { platform: t('platform'), visits: t('visits'), change: t('change'), engaged: t('engaged') };
}

const number = (text: string): ReactElement => <span className="num">{text}</span>;

/**
 * The Table view of the card: every platform the GA4 channel counts, with the visits, the change against the compared
 * period and the engaged visits. A count the API does not give is "Not known", never 0.
 */
export function ReferralsTable({ bars, caption }: { bars: readonly ReferralBar[]; caption: string }): ReactElement {
  const headers = useReferralHeaders();
  const columns: PlainColumn<ReferralBar>[] = [
    { id: 'platform', header: headers.platform, cell: (bar) => bar.name },
    { id: 'visits', header: headers.visits, cell: (bar) => number(formatInteger(bar.sessions)) },
    { id: 'change', header: headers.change, cell: (bar) => number(changeText(bar)) },
    { id: 'engaged', header: headers.engaged, cell: (bar) => number(formatInteger(bar.engaged)) },
  ];
  return (
    <PlainTable<ReferralBar>
      caption={caption}
      columns={columns}
      rows={bars}
      rowKey={(bar) => bar.key}
      status="ready"
      errorState={null}
      emptyText={formatInteger(null)}
    />
  );
}

/** The same table as a CSV: numbers as numbers, an unknown count or change as an empty cell. */
export function referralsCsv(bars: readonly ReferralBar[], headers: ReferralHeaders): CsvTable {
  return {
    header: [headers.platform, headers.visits, headers.change, headers.engaged].map(safeText),
    rows: bars.map((bar) => [
      safeText(bar.name),
      bar.sessions,
      bar.previous === null ? null : bar.sessions - bar.previous,
      bar.engaged,
    ]),
  };
}
