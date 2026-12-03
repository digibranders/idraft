import { EMPTY_VALUE, formatBusinessDate } from '@/lib/format';
import type { useTranslations } from 'next-intl';

import type { PlatformChoice } from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

/** The translator of `siteFootprint`, as `useTranslations('siteFootprint')` and `createTranslator` give it. */
export type FootprintTranslate = ReturnType<typeof useTranslations<'siteFootprint'>>;

/**
 * The word a sentence uses for the brand in view: "you" for the project's own site, the domain for any other brand
 * (WP-79 D-8). Pass a `null` brand, or the own site's domain, for the own site.
 */
export const subjectOf = (brand: string | null, ownSite: string, t: FootprintTranslate): string =>
  brand === null || brand === ownSite ? t('subject.own') : t('subject.domain', { domain: brand });

/** "your site" for the project's own site, the domain for any other brand. */
export const siteOf = (brand: string | null, ownSite: string, t: FootprintTranslate): string =>
  brand === null || brand === ownSite ? t('siteOf.own') : t('siteOf.domain', { domain: brand });

/** Whether `brand` is the own site. */
export const isOwnSite = (brand: string | null, ownSite: string): boolean => brand === null || brand === ownSite;

/** "Showing 82 of 82 answers": the stored rows against the provider's total, with the trimmed sentence when rows were left out. */
export function sampleText(sample: { stored: number; total: number }, t: FootprintTranslate): string {
  return sample.stored < sample.total
    ? t('sampleTrimmed', { stored: sample.stored, total: sample.total })
    : t('sample', { stored: sample.stored, total: sample.total });
}

/** The name of a platform choice. */
export const platformName = (choice: PlatformChoice, t: FootprintTranslate): string =>
  t(`platforms.${messageKey(choice)}`);

/** A day the data records, or the empty mark when the provider gave none. */
export const seenOn = (value: string | null): string => (value === null ? EMPTY_VALUE : formatBusinessDate(value));
