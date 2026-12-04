import type { useTranslations } from 'next-intl';

import type { FanoutOverview } from '@/lib/fanout';
import { EMPTY_VALUE, formatDecimal, formatInteger, formatPercent } from '@/lib/format';

/**
 * The five measures of the strip, from the overview read. Every ratio says what it is of: the context line gives the
 * count and the tip gives the denominator. A ratio with nothing behind it is "not known", never 0%.
 */

/** The translator of `fanout.page`, as `useTranslations` and `createTranslator` give it. */
export type PageTranslate = ReturnType<typeof useTranslations<'fanout.page'>>;

export const MEASURE_IDS = ['searched', 'perAnswer', 'distinct', 'retrieved', 'cited'] as const;
export type MeasureId = (typeof MEASURE_IDS)[number];

export interface MeasureSlot {
  id: MeasureId;
  label: string;
  value: string;
  /** The value is "not known", not a number. */
  unknown: boolean;
  context: string;
  /** What it counts and its denominator, as the tooltip. */
  tip: string;
  /** What a screen reader hears in place of the label and value. */
  spoken: string;
}

export interface MeasureInput {
  totals: FanoutOverview['totals'];
  /** The platform the counts are of, as the project's engines name it ("ChatGPT"). */
  platform: string;
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export function measureSlots({ totals, platform }: MeasureInput, t: PageTranslate): MeasureSlot[] {
  const slot = (id: MeasureId, value: string, unknown: boolean, context: string, tip: string): MeasureSlot => {
    const label = t(`measures.${id}.label`);
    return {
      id,
      label,
      value,
      unknown,
      context,
      tip,
      spoken: [`${label}: ${value}.`, context, tip].filter((part) => part !== '').join(' '),
    };
  };
  const percent = (part: number, whole: number): string => formatPercent(ratio(part, whole), { decimals: 0 });
  const searched = totals.answers_with_fanout;
  const searchedRatio = ratio(searched, totals.answers);
  const retrievedRatio = ratio(totals.own_retrieved, searched);
  const citedRatio = ratio(totals.own_cited, searched);
  return [
    slot(
      'searched',
      percent(searched, totals.answers),
      searchedRatio === null,
      searchedRatio === null ? '' : t('measures.searched.context', { k: searched, n: totals.answers }),
      t(searchedRatio === null ? 'measures.searched.tipNone' : 'measures.searched.tip', {
        platform,
        k: searched,
        n: totals.answers,
      }),
    ),
    slot(
      'perAnswer',
      totals.fanout_mean === null ? EMPTY_VALUE : formatDecimal(totals.fanout_mean, 1),
      totals.fanout_mean === null,
      totals.fanout_max === null ? '' : t('measures.perAnswer.context', { max: formatInteger(totals.fanout_max) }),
      t(totals.fanout_mean === null ? 'measures.perAnswer.tipNone' : 'measures.perAnswer.tip', { platform }),
    ),
    slot(
      'distinct',
      formatInteger(totals.distinct_queries),
      false,
      t('measures.distinct.context'),
      t('measures.distinct.tip', { platform }),
    ),
    slot(
      'retrieved',
      percent(totals.own_retrieved, searched),
      retrievedRatio === null,
      retrievedRatio === null ? '' : t('measures.retrieved.context', { k: totals.own_retrieved, n: searched }),
      t(retrievedRatio === null ? 'measures.retrieved.tipNone' : 'measures.retrieved.tip', {
        platform,
        k: totals.own_retrieved,
        n: searched,
        partial: totals.answers_not_stored > 0 ? 1 : 0,
      }),
    ),
    slot(
      'cited',
      percent(totals.own_cited, searched),
      citedRatio === null,
      citedRatio === null ? '' : t('measures.cited.context', { k: totals.own_cited, n: searched }),
      t(citedRatio === null ? 'measures.cited.tipNone' : 'measures.cited.tip', {
        platform,
        k: totals.own_cited,
        n: searched,
      }),
    ),
  ];
}
