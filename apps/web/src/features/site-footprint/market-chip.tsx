'use client';

import { Info } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { Icon } from '@/components/ui/icon';
import { Popover } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { FootprintMarket } from '@/lib/site-footprint/types';

export interface MarketChipProps {
  market: FootprintMarket;
  /** `topbar`: from md up, text from lg and an icon with a tooltip between md and lg. `toolbar`: below md, with its text. */
  placement: 'topbar' | 'toolbar';
}

const CHIP = cn(
  'inline-flex h-control items-center gap-2 rounded-md border border-border bg-surface px-3 type-body text-foreground-secondary outline-none select-none hover:bg-surface-hover focus-visible:focus-ring',
);

/**
 * The location the data is read for: read-only, since the data provider fixes it, with its reason in a popover (owner
 * request of 2026-12-03). The top bar holds it from md up, as the date and location controls of other pages do; below md
 * it stays in the page toolbar. The name of the chip is always the full sentence, so the icon form is not a lost label.
 */
export function MarketChip({ market, placement }: MarketChipProps): ReactElement {
  const t = useTranslations('siteFootprint.market');
  const text = t('chip', { location: market.location, language: market.language });
  const spoken = t('spoken', { location: market.location, language: market.language, why: market.why });
  const topbar = placement === 'topbar';
  return (
    <div className={cn('items-center', topbar ? 'hidden shrink-0 md:flex' : 'flex max-w-full min-w-0 md:hidden')}>
      {/* The tooltip sits on a span, as the popover trigger must be the button itself */}
      <Tooltip content={text} purpose="label" disabled={!topbar}>
        <span className="inline-flex max-w-full min-w-0">
          <Popover
            title={t('title')}
            padding="text"
            width="max"
            trigger={
              <button
                type="button"
                aria-label={spoken}
                className={cn(CHIP, 'max-w-full min-w-0', topbar && 'max-lg:px-2')}
              >
                <Icon icon={Info} size="sm" className="text-foreground-tertiary" />
                <span className={cn('truncate', topbar && 'max-lg:sr-only')}>{text}</span>
              </button>
            }
          >
            <p className="type-body text-foreground">{market.why}</p>
          </Popover>
        </span>
      </Tooltip>
    </div>
  );
}
