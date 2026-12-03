'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { LinkButton } from '@/components/ui/link-button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { isApiProblem } from '@/lib/api/problem';
import { formatCurrency } from '@/lib/format';
import { budgetsPath } from '@/lib/routes/paths';
import { refreshEstimateQuery, refreshMutation, type FootprintProject } from '@/lib/site-footprint/queries';

export interface RefreshDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: FootprintProject;
  workspaceSlug: string;
  projectSlug: string;
  /** The brand to read, as a domain. */
  brand: string;
  /** The words for the brand: "your site" or the domain. */
  site: string;
  /** `read` for a brand with no read yet, `refresh` for one that has. */
  kind: 'read' | 'refresh';
  /** A read of the brand is under way. */
  reading: boolean;
  /** Whether the person may open Budgets (`budgets:manage`). */
  canManageBudgets: boolean;
}

/**
 * The confirmation of a paid read (WP-79 D-4): it reads the estimate for the brand, shows the amount and the budget left, and
 * sends `confirm_estimate_usd` with the brand. A stale amount is a 409 `estimate_changed`: the dialog stays open with the new
 * amount and says so, and the next confirm carries it. Nothing is spent without the confirm.
 */
export function RefreshDialog(props: RefreshDialogProps): ReactElement {
  const t = useTranslations('siteFootprint.read');
  const queryClient = useQueryClient();
  const { project, brand, site } = props;
  const [changed, setChanged] = useState(false);
  const [failed, setFailed] = useState(false);
  const estimate = useQuery({ ...refreshEstimateQuery(project, brand), enabled: props.open });
  const refresh = useMutation(refreshMutation(project, queryClient));
  const data = estimate.data;
  const overBudget =
    data !== undefined &&
    (data.blocked === 'budget' || (data.budget_left_usd !== null && data.estimate_usd > data.budget_left_usd));
  const unavailable = data?.blocked !== null && data?.blocked !== undefined && data.blocked !== 'budget';
  const blocked = data === undefined || props.reading || overBudget || unavailable;

  const close = (next: boolean): void => {
    props.onOpenChange(next);
    if (!next) {
      setChanged(false);
      setFailed(false);
    }
  };
  const confirm = (): void => {
    if (data === undefined) return;
    setFailed(false);
    refresh.mutate(
      { brand, confirm_estimate_usd: data.estimate_usd },
      {
        onSuccess: () => {
          close(false);
          toast({ type: 'success', title: t('queued', { site }) });
        },
        onError: (error) => {
          if (isApiProblem(error, 'estimate_changed')) {
            // The amount moved while the dialog was open: read it again, say so, and let the person confirm the new one
            setChanged(true);
            void queryClient.invalidateQueries({ queryKey: refreshEstimateQuery(project, brand).queryKey });
          } else setFailed(true);
        },
      },
    );
  };

  return (
    <Dialog open={props.open} onOpenChange={close} size="sm">
      <DialogHeader
        title={t('title', { kind: props.kind, site })}
        description={t('description', { site })}
        closeLabel={t('close')}
      />
      <DialogBody className="flex flex-col gap-2">
        {estimate.isError ? (
          <p role="alert" className="type-body text-negative-text">
            {t('estimateFailed')}
          </p>
        ) : data === undefined ? (
          <Skeleton shape="text-14" widthPct={64} />
        ) : (
          <>
            <p className="num type-body-strong text-foreground">
              {t('cost', { amount: formatCurrency(data.estimate_usd, { context: 'summary' }) })}
            </p>
            {data.budget_left_usd === null ? null : (
              <p className="num type-body text-foreground-secondary">
                {t('budgetLeft', { amount: formatCurrency(data.budget_left_usd, { context: 'summary' }) })}
              </p>
            )}
            <p className="type-meta">{t('costNote')}</p>
          </>
        )}
        {changed && data !== undefined ? (
          <p role="status" className="type-body text-warning-text">
            {t('changed', { amount: formatCurrency(data.estimate_usd, { context: 'summary' }) })}
          </p>
        ) : null}
        {props.reading ? <p className="type-body text-foreground-secondary">{t('active', { site })}</p> : null}
        {unavailable ? <p className="type-body text-foreground-secondary">{t('unavailable')}</p> : null}
        {overBudget ? (
          <p className="type-body text-negative-text">
            {t('overBudget', { left: formatCurrency(data.budget_left_usd ?? 0, { context: 'summary' }) })}
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="type-body text-negative-text">
            {t('failed')}
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter
        start={
          overBudget && props.canManageBudgets ? (
            <LinkButton
              variant="secondary"
              size="sm"
              render={<Link href={budgetsPath(props.workspaceSlug, props.projectSlug)} />}
            >
              {t('budgets')}
            </LinkButton>
          ) : undefined
        }
        secondary={
          <DialogClose>
            <Button variant="secondary">{t('cancel')}</Button>
          </DialogClose>
        }
        primary={
          <Button variant="primary" loading={refresh.isPending} disabled={blocked} onClick={confirm}>
            {data === undefined
              ? t(props.kind === 'read' ? 'readNow' : 'refresh')
              : t('confirm', { amount: formatCurrency(data.estimate_usd, { context: 'summary' }) })}
          </Button>
        }
      />
    </Dialog>
  );
}
