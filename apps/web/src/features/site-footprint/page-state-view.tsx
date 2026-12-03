'use client';

import { CircleSlash, DatabaseZap, Hourglass, MapPinOff, PowerOff, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Route } from 'next';
import type { ReactElement, ReactNode } from 'react';

import type { PageState } from './page-state';
import { platformName } from './text';
import { EmptyState } from '@/components/app/status/empty-state';
import { TextLink } from '@/components/ui/text-link';
import type { PlatformChoice } from '@/lib/site-footprint/types';

export interface PageStateViewProps {
  state: PageState;
  /** The API's reason, when it gave one. */
  reason: string | null;
  platform: PlatformChoice;
  /** Whether the brand in view is the own site: the words differ. */
  own: boolean;
  /** The domain of a brand that is not the own site. */
  domain: string;
  /** Already known for a brand with no read, from the competitor comparison. */
  knownAnswers: number | null;
  /** Where the project setting is, for a person who can change it; `null` otherwise. */
  settingsHref: Route | null;
  /** The paid-read button, for a person who may run one; `null` otherwise. */
  readAction: ReactNode;
  /** Remove the brand and go back, for a brand with no read; `null` for the own site. */
  brandActions: ReactNode;
}

/**
 * The page states of WP-79 D-5 as composed states, not blank tables: the feature is off, the location is not in the data
 * source, the brand has no read yet (with the known count and the read action), a read is under way, the project has no location, and a platform the data source does not hold.
 */
export function PageStateView(props: PageStateViewProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const { state, reason } = props;
  if (state === 'disabled') {
    return (
      <EmptyState
        variant="table"
        icon={PowerOff}
        headingLevel={2}
        title={t('states.disabled.title')}
        reason={t('states.disabled.reason')}
        secondaryAction={
          props.settingsHref === null ? undefined : (
            <TextLink href={props.settingsHref}>{t('states.disabled.settings')}</TextLink>
          )
        }
      />
    );
  }
  if (state === 'no_market') {
    return (
      <EmptyState
        variant="table"
        icon={MapPinOff}
        headingLevel={2}
        title={t('states.noMarket.title')}
        reason={t('states.noMarket.reason')}
        secondaryAction={
          props.settingsHref === null ? undefined : (
            <TextLink href={props.settingsHref}>{t('states.disabled.settings')}</TextLink>
          )
        }
      />
    );
  }
  if (state === 'reading') {
    return (
      <EmptyState
        variant="table"
        icon={Hourglass}
        headingLevel={2}
        title={t('states.reading.title')}
        reason={t('states.reading.reason', { own: String(props.own) })}
      />
    );
  }
  if (state === 'market_unavailable') {
    return (
      <EmptyState
        variant="table"
        icon={SearchX}
        headingLevel={2}
        title={t('states.marketUnavailable.title')}
        reason={reason ?? t('states.marketUnavailable.reason')}
      />
    );
  }
  if (state === 'no_data') {
    return (
      <EmptyState
        variant="table"
        icon={DatabaseZap}
        headingLevel={2}
        title={t('states.noData.title')}
        reason={t('states.noData.reason', { platform: platformName(props.platform, t) })}
      />
    );
  }
  return (
    <EmptyState
      variant="table"
      icon={CircleSlash}
      headingLevel={2}
      title={t('states.noRead.title', { own: String(props.own), domain: props.domain })}
      reason={
        props.knownAnswers === null
          ? t('states.noRead.reason', { own: String(props.own) })
          : `${t('states.noRead.reason', { own: String(props.own) })} ${t('states.noRead.known', { answers: props.knownAnswers })}`
      }
      primaryAction={props.readAction}
      secondaryAction={props.brandActions}
    />
  );
}
