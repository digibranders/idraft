'use client';

import { TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, type ReactElement } from 'react';
import type { Control } from 'react-hook-form';

import type { AddValues } from './add-values';
import { engineSettingsHref } from './market-model';
import { FormField } from '@/components/app/forms/form-field';
import { useMultiSelectHints } from '@/components/app/forms/use-multi-select-hints';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { MultiSelect } from '@/components/ui/multi-select';
import { Select } from '@/components/ui/select';
import { TextLink } from '@/components/ui/text-link';
import type { ProjectEngine } from '@/lib/api/types';
import { LANGUAGE_CODES, languageName } from '@/lib/format/language';
import type { Country } from '@/lib/locations/countries';

export interface MarketFieldsProps {
  control: Control<AddValues>;
  /** The project's enabled engines: none on is warned about under the fields. */
  engines: readonly ProjectEngine[];
  /** Every country the API lists: all of them are offered. */
  countries: readonly Country[];
  /** The list could not be read; `onRetry` asks again. */
  countriesFailed: boolean;
  onRetry: () => void;
}

function EngineSettingsLink({ href }: { href: Route | null }): ReactElement | null {
  const t = useTranslations('prompts.add');
  if (href === null) return null;
  return (
    <TextLink variant="inline" render={<Link href={href} target="_blank" rel="noopener noreferrer" />}>
      {t('engineSettings')} <span className="sr-only">{t('newTab')}</span>
    </TextLink>
  );
}

/**
 * Countries first, then language (prompt-dialogs 4.1, 4.6). Any number of countries can be chosen, as chips: each
 * prompt is added once in each of them. Under the fields, a warning that does not block when no engine is on, with
 * a link to the platform settings. A countries list that could not be read says so, with a retry.
 */
export function MarketFields({
  control,
  engines,
  countries,
  countriesFailed,
  onRetry,
}: MarketFieldsProps): ReactElement {
  const t = useTranslations('prompts.add');
  const common = useTranslations('common');
  const locale = useLocale();
  const hints = useMultiSelectHints();
  const settingsHref = engineSettingsHref(usePathname());
  const byIso = useMemo(() => new Map(countries.map((country) => [country.country_iso, country])), [countries]);
  const languageOptions = useMemo(
    () => LANGUAGE_CODES.map((code) => ({ value: code, label: languageName(code, locale) })),
    [locale],
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-4">
        <FormField
          control={control}
          name="country_isos"
          label={t('countries')}
          description={t('countriesHint')}
          render={(field) => (
            <MultiSelect
              inputRef={field.ref}
              onBlur={field.onBlur}
              aria-required={field.required}
              value={field.value.flatMap((iso) => byIso.get(iso) ?? [])}
              onValueChange={(chosen) => field.onChange(chosen.map((country) => country.country_iso))}
              items={countries}
              itemToString={(country) => country.name}
              itemKey={(country) => country.country_iso}
              placeholder={t('countriesPlaceholder')}
              emptyText={(query) => t('countriesEmpty', { query })}
              chipsLabel={t('countriesChips')}
              removeLabel={(value) => t('countriesRemove', { value })}
              {...hints}
            />
          )}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2">
          <FormField
            control={control}
            name="language_code"
            label={t('language')}
            render={(field) => (
              <Select<string>
                {...field.controlProps}
                value={field.value}
                onValueChange={field.onChange}
                placeholder={t('language')}
                options={languageOptions}
              />
            )}
          />
        </div>
      </div>
      {countriesFailed ? (
        <div className="flex items-center gap-2">
          <p role="alert" className="flex-1 type-meta text-negative-text">
            {t('countriesFailed')}
          </p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {common('retry')}
          </Button>
        </div>
      ) : null}
      {engines.length === 0 ? (
        <p className="flex items-start gap-1.5 type-meta text-warning-text">
          <Icon icon={TriangleAlert} size="sm" className="mt-0.5" />
          <span>
            {t('noEngineWarning')} <EngineSettingsLink href={settingsHref} />
          </span>
        </p>
      ) : null}
    </div>
  );
}
