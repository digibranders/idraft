import type { FootprintTranslate } from './text';
import { formatCompact, formatInteger, formatPercent } from '@/lib/format';
import type { DataPlatform, FootprintOverview, PageRow, StripMeasures } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/**
 * The six measures of the strip, from the Overview read (WP-79 task 5). Every item states its denominator or its label:
 * the context line says what the number is of. Modeled volume is never added across platforms: under All platforms
 * it reads per platform ("109K · 1,645"), and a share with no answers behind it is "Not known" with the reason in its tip.
 */

export interface MeasureSlot {
  id: 'answers' | 'volume' | 'pages' | 'top' | 'domains' | 'recent';
  label: string;
  value: string;
  /** The value is "Not known", not a number. */
  unknown: boolean;
  context: string;
  /** The definition, the denominator and how it is counted, as the tooltip. */
  tip: string;
  /** What a screen reader hears in place of the label and value. */
  spoken: string;
}

export const MEASURE_IDS = ['answers', 'volume', 'pages', 'top', 'domains', 'recent'] as const;

/** A volume as the strip writes it: exact under 10,000, compact above, so "109K" and "1,645". */
export const volumeText = (volume: number): string => formatCompact(volume);

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

export interface MeasureInput {
  overview: FootprintOverview;
  strip: StripMeasures;
  /** "you" for the own site, the domain otherwise. */
  subject: string;
  /** "your site" for the own site, the domain otherwise. */
  site: string;
}

export function measureSlots({ overview, strip, subject, site }: MeasureInput, t: FootprintTranslate): MeasureSlot[] {
  const all = overview.platform === 'all';
  const na = t('measures.na');
  const platformLabel = (platform: DataPlatform): string => t(`platforms.${messageKey(platform)}`);
  const perPlatform = (values: { platform: DataPlatform; value: number }[], write: (value: number) => string): string =>
    values
      .map(({ platform, value }) =>
        t('measures.answers.part', { platform: platformLabel(platform), count: write(value) }),
      )
      .join(', ');
  const answersBy = overview.answers_by_platform.map(({ platform, answers }) => ({ platform, value: answers }));
  const volumeBy = strip.volume_by_platform.map(({ platform, volume }) => ({ platform, value: volume }));
  const topPages: PageRow[] = overview.top_pages.slice(0, 2);

  const slot = (
    id: MeasureSlot['id'],
    value: string,
    unknown: boolean,
    context: string,
    extra: string[] = [],
  ): MeasureSlot => {
    const label = t(`measures.${id}.label`, { subject });
    const tip = [
      t(`measures.${id}.what`, { site }),
      context === '' ? '' : sentence(context),
      ...extra,
      t(`measures.${id}.how`, { site }),
    ]
      .filter((part) => part !== '')
      .join(' ');
    return { id, label, value, unknown, context, tip, spoken: `${label}: ${value}. ${tip}` };
  };

  const topNone = strip.top_share === null;
  return [
    slot(
      'answers',
      formatInteger(strip.answers),
      false,
      all
        ? t('measures.answers.contextAll', { parts: perPlatform(answersBy, formatInteger) })
        : t('measures.answers.context', {
            platform: platformLabel(overview.platform as DataPlatform),
            location: overview.market.location,
          }),
    ),
    slot(
      'volume',
      all || strip.volume === null
        ? volumeBy.map(({ value }) => volumeText(value)).join(' · ')
        : formatInteger(strip.volume),
      false,
      all
        ? t('measures.volume.contextAll', { parts: perPlatform(volumeBy, formatInteger) })
        : t('measures.volume.context'),
    ),
    slot(
      'pages',
      formatInteger(strip.pages),
      false,
      t(all ? 'measures.pages.contextAll' : 'measures.pages.context', { site }),
    ),
    slot(
      'top',
      topNone ? na : formatPercent(strip.top_share, { decimals: 0 }),
      topNone,
      !topNone && topPages.length === 2
        ? t('measures.top.context', { first: topPages[0]?.path ?? '', second: topPages[1]?.path ?? '' })
        : '',
      topNone ? [t('measures.top.none', { site })] : [],
    ),
    slot('domains', formatInteger(strip.other_domains), false, t('measures.domains.context')),
    slot('recent', formatInteger(strip.seen_30d), false, t('measures.recent.context', { count: strip.answers })),
  ];
}
