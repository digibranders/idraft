'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';

import { checkBrand, domainOf, type BrandProblem } from './brand-input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { Field, FieldError, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { isApiProblem } from '@/lib/api/problem';
import { formatCurrency } from '@/lib/format';
import { addBrandMutation, refreshEstimateQuery, type FootprintProject } from '@/lib/site-footprint/queries';
import type { FootprintBrandList } from '@/lib/site-footprint/types';

export interface AddBrandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: FootprintProject;
  ownSite: string;
  brands: FootprintBrandList;
  /** Called with the domain once the API has added it, so the page can move to it. */
  onAdded: (domain: string) => void;
}

/**
 * "Add a brand by domain..." (WP-79 D-8): one field, checked as it is typed, the cost said before anything is added and a
 * count of "n of 5 brands added". The API checks again (a sixth brand, a duplicate) and its refusal is shown under the field.
 */
export function AddBrandDialog({
  open,
  onOpenChange,
  project,
  ownSite,
  brands,
  onAdded,
}: AddBrandDialogProps): ReactElement {
  const t = useTranslations('siteFootprint.addBrand');
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const [refused, setRefused] = useState<BrandProblem | 'failed' | null>(null);
  const estimate = useQuery({ ...refreshEstimateQuery(project, undefined), enabled: open });
  const add = useMutation(addBrandMutation(project, queryClient));
  const check = checkBrand(text, {
    ownSite,
    domains: brands.data.map((brand) => brand.domain),
    added: brands.added,
    limit: brands.limit,
  });
  const problem: BrandProblem | 'failed' | null = refused ?? (touched && !check.ok ? check.problem : null);
  const typed = domainOf(text);

  const close = (next: boolean): void => {
    onOpenChange(next);
    if (!next) {
      setText('');
      setTouched(false);
      setRefused(null);
    }
  };
  const submit = (): void => {
    setTouched(true);
    if (!check.ok) return;
    add.mutate(
      { domain: check.domain },
      {
        onSuccess: (brand) => {
          close(false);
          onAdded(brand.domain);
        },
        onError: (error) =>
          setRefused(
            isApiProblem(error, 'brand_limit_reached')
              ? 'limit'
              : isApiProblem(error, 'brand_already_listed') || isApiProblem(error, 'duplicate')
                ? 'duplicate'
                : isApiProblem(error, 'invalid_brand')
                  ? 'invalid'
                  : 'failed',
          ),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close} size="sm">
      <form
        className="contents"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <DialogHeader title={t('title')} description={t('description')} closeLabel={t('close')} />
        <DialogBody className="flex flex-col gap-3">
          <Field invalid={problem !== null}>
            <FieldLabel>{t('field')}</FieldLabel>
            <Input
              value={text}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                setRefused(null);
              }}
              onBlur={() => setTouched(true)}
            />
            {problem === null ? (
              <FieldDescription>{typed === null ? t('help') : t('will', { domain: typed })}</FieldDescription>
            ) : (
              <FieldError message={t(`errors.${problem}`, { limit: brands.limit })} />
            )}
          </Field>
          <p className="type-meta text-foreground-secondary">
            {estimate.data === undefined
              ? ''
              : t('cost', { amount: formatCurrency(estimate.data.estimate_usd, { context: 'summary' }) })}
          </p>
          <p className="num type-meta text-foreground-secondary">
            {t('count', { added: brands.added, limit: brands.limit })}
          </p>
        </DialogBody>
        <DialogFooter
          secondary={
            <DialogClose>
              <Button variant="secondary">{t('cancel')}</Button>
            </DialogClose>
          }
          primary={
            <Button type="submit" loading={add.isPending}>
              {t('submit')}
            </Button>
          }
        />
      </form>
    </Dialog>
  );
}
