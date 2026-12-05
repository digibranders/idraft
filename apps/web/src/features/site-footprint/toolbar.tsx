'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { AddBrandDialog } from './add-brand-dialog';
import { MarketChip } from './market-chip';
import { sampleText } from './text';
import { FilterBar } from '@/components/app/filters/filter-bar';
import type { FilterField, FilterValues } from '@/components/app/filters/types';
import { Select, type SelectOption } from '@/components/ui/select';
import { enumValuesOf } from '@/lib/filters/filter-values';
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
  /** The paid-read button (`RefreshControl`), or nothing when the page has no read to refresh. */
  refresh?: ReactNode;
}

/** The value of the "Add a brand" row of the brand select: never a domain, so it cannot collide with one. */
const ADD = '+add';
const TRIGGER_STATES = cn('whitespace-nowrap hover:bg-surface-hover aria-expanded:bg-surface-hover');
const BRAND_TRIGGER = cn(TRIGGER_STATES, 'w-full min-w-0 sm:w-56');
const POPUP = cn('min-w-56');

/** The Platform filter's chip: none while every platform reads. */
export const platformFilterValues = (platform: PlatformChoice): FilterValues =>
  platform === 'all' ? {} : { platform: { kind: 'enum', values: [platform] } };

/** The platform a filter bar's values name; a value that is not a platform reads all of them. */
export function platformFromFilterValues(values: FilterValues): PlatformChoice {
  const chosen = enumValuesOf(values['platform'])[0];
  return PLATFORM_CHOICES.find((choice) => choice === chosen) ?? 'all';
}

/**
 * The toolbar (WP-79 D-8, D-9): the brand select, showing only its value, and the platform filter; the location chip below md (from
 * md up it sits in the top bar); the sample note and the paid read at the right. Export is in the top bar. The page title is for screen readers only.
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

  const fields = useMemo(
    (): readonly FilterField[] => [
      {
        kind: 'enum',
        id: 'platform',
        label: t('toolbar.platform'),
        multi: false,
        options: PLATFORM_CHOICES.filter((choice) => choice !== 'all').map((choice) => ({
          value: choice,
          label: t(`platforms.${messageKey(choice)}`),
        })),
      },
    ],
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
        {!props.firstParty && overview !== undefined ? (
          <MarketChip market={overview.market} placement="toolbar" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1 basis-24">
        <FilterBar
          fields={fields}
          values={platformFilterValues(platform)}
          onChange={(values) => props.onPlatformChange(platformFromFilterValues(values))}
          hideAddWhenFull
        />
      </div>
      <div className="flex min-w-0 items-center gap-x-4 xl:ml-auto">
        {!props.firstParty && overview?.sample != null ? (
          <p className="num type-meta text-foreground-secondary">{sampleText(overview.sample, t)}</p>
        ) : null}
        {props.refresh}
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
