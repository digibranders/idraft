'use client';

import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { AddBrandDialog } from './add-brand-dialog';
import { MarketChip } from './market-chip';
import { sampleText } from './text';
import { EngineLogo } from '@/components/app/engine/engine-logo';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Select, type SelectOption } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { FootprintProject } from '@/lib/site-footprint/queries';
import {
  PLATFORM_CHOICES,
  type FootprintBrandList,
  type FootprintOverview,
  type PlatformChoice,
} from '@/lib/site-footprint/types';
import { messageKey } from '@/lib/site-footprint/message-key';

export interface ToolbarProps {
  project: FootprintProject;
  /** The brand in view as the address holds it: `null` is the own site. */
  brand: string | null;
  platform: PlatformChoice;
  onBrandChange: (brand: string | null) => void;
  onPlatformChange: (platform: PlatformChoice) => void;
  brands: FootprintBrandList | undefined;
  ownSite: string | null;
  overview: FootprintOverview | undefined;
  /** Whether the person may add and remove brands (`projects:write`); the control is hidden without it. */
  canAddBrand: boolean;
  /** The First-party tab has no location and no sample: the toolbar shows the brand and platform only. */
  firstParty: boolean;
  onExport: () => void;
  exporting: boolean;
  /** The paid-read button (`RefreshControl`), or nothing when the page has no read to refresh. */
  refresh?: ReactNode;
}

/** The value of the "Add a brand" row of the brand select: never a domain, so it cannot collide with one. */
const ADD = '+add';
const TRIGGER_STATES = cn('whitespace-nowrap hover:bg-surface-hover aria-expanded:bg-surface-hover');
const BRAND_TRIGGER = cn(TRIGGER_STATES, 'w-full min-w-0 sm:w-56');
const PLATFORM_TRIGGER = cn(TRIGGER_STATES, 'w-full min-w-0 sm:w-56');
const POPUP = cn('min-w-56');

/**
 * The toolbar (WP-79 D-8, D-9): the brand and the platform, each showing only its value; the location chip below md (from
 * md up it sits in the top bar); the sample note and Export at the right. The page title is for screen readers only.
 */
export function Toolbar(props: ToolbarProps): ReactElement {
  const t = useTranslations('siteFootprint');
  const { brands, ownSite, overview, brand, platform } = props;
  const [adding, setAdding] = useState(false);
  const current = brand ?? ownSite ?? '';

  const brandOptions = useMemo((): readonly SelectOption<string>[] => {
    const rows = (brands?.data ?? []).map((entry) => ({
      value: entry.domain,
      label: entry.domain,
      note: t(`toolbar.kind.${entry.kind}`),
    }));
    return props.canAddBrand ? [...rows, { value: ADD, label: t('toolbar.addBrand') }] : rows;
  }, [brands, props.canAddBrand, t]);

  const platformOptions = useMemo(
    (): readonly SelectOption<PlatformChoice>[] =>
      PLATFORM_CHOICES.map((choice) => ({
        value: choice,
        label: t(`platforms.${messageKey(choice)}`),
        ...(choice === 'all'
          ? {}
          : { display: <EngineLogo engine={choice} name={t(`platforms.${messageKey(choice)}`)} truncate /> }),
      })),
    [t],
  );

  return (
    <section aria-label={t('toolbar.label')} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        role="group"
        aria-label={t('toolbar.label')}
        className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:flex-wrap lg:items-center"
      >
        <Select<string>
          aria-label={t('toolbar.trigger', { name: t('toolbar.brand'), value: current })}
          placeholder={t('toolbar.brand')}
          value={current}
          onValueChange={(value) => {
            if (value === ADD) setAdding(true);
            else props.onBrandChange(value === ownSite ? null : value);
          }}
          options={brandOptions}
          popupClassName={POPUP}
          className={BRAND_TRIGGER}
        />
        <Select<PlatformChoice>
          aria-label={t('toolbar.trigger', {
            name: t('toolbar.platform'),
            value: t(`platforms.${messageKey(platform)}`),
          })}
          placeholder={t('toolbar.platform')}
          value={platform}
          onValueChange={props.onPlatformChange}
          options={platformOptions}
          popupClassName={POPUP}
          className={PLATFORM_TRIGGER}
        />
        {!props.firstParty && overview !== undefined ? (
          <MarketChip market={overview.market} placement="toolbar" />
        ) : null}
      </div>
      <div className="flex min-w-0 items-center gap-x-4 xl:ml-auto">
        {!props.firstParty && overview?.sample != null ? (
          <p className="num type-meta text-foreground-secondary">{sampleText(overview.sample, t)}</p>
        ) : null}
        {props.refresh}
        <Button variant="secondary" loading={props.exporting} disabled={props.firstParty} onClick={props.onExport}>
          <Icon icon={Download} size="sm" />
          {t('toolbar.export')}
        </Button>
      </div>
      {props.canAddBrand && brands !== undefined && ownSite !== null ? (
        <AddBrandDialog
          open={adding}
          onOpenChange={setAdding}
          project={props.project}
          ownSite={ownSite}
          brands={brands}
          onAdded={(domain) => props.onBrandChange(domain)}
        />
      ) : null}
    </section>
  );
}
