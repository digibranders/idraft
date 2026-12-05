'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactElement, type RefObject } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { DETAIL, refreshAfterWrite, type KeywordDetail, type KeywordScope } from './inspector-queries';
import { FUNNEL_STAGES, INTENTS, PRIORITIES, oneOf } from '../keyword-values';
import { FormField } from '@/components/app/forms/form-field';
import { useSubmitOnce } from '@/components/app/forms/use-form-helpers';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { FormAlert } from '@/components/ui/form-alert';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { isApiProblem } from '@/lib/api/problem';
import { apiMutation } from '@/lib/api/query';
import { applyServerErrors } from '@/lib/forms';
import { isWebUrl, MAX_URL_LENGTH } from '@/lib/urls/web-url';

interface TrackingValues {
  target_url: string;
  priority: string;
  intent: string;
  funnel_stage: string;
}

const valuesOf = (detail: KeywordDetail): TrackingValues => ({
  target_url: detail.target_url?.canonical_url ?? '',
  priority: String(detail.priority),
  intent: detail.intent,
  funnel_stage: detail.funnel_stage,
});

/**
 * How the keyword is tracked, edited from the drawer's More menu: target URL, priority, intent and funnel stage
 * (pessimistic: they shape what is measured). The depth profile changes through its own dialog, which opens from the
 * Depth chip, since it starts a configuration version. Give it a `key` of the keyword's saved values, so a save or a
 * step to another keyword starts it again from them.
 */
export function TrackingDialog({
  scope,
  detail,
  open,
  onOpenChange,
  finalFocus,
}: {
  scope: KeywordScope;
  detail: KeywordDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The More button its menu item was in. */
  finalFocus: RefObject<HTMLElement | null>;
}): ReactElement {
  const t = useTranslations('rankings.inspector.tracking');
  const inspector = useTranslations('rankings.inspector');
  const discard = useTranslations('account.discard');
  const common = useTranslations('common');
  const filters = useTranslations('rankings.filters');
  const queryClient = useQueryClient();
  const [alert, setAlert] = useState<string | null>(null);
  const priorityOptions = PRIORITIES.map((priority) => ({
    value: String(priority),
    label: t('priorityValue', { priority: String(priority) }),
  }));
  const intentOptions = INTENTS.map((value) => ({ value, label: filters(`intents.${value}`) }));
  const stageOptions = FUNNEL_STAGES.map((value) => ({ value, label: filters(`stages.${value}`) }));
  const schema = useMemo(
    () =>
      z.object({
        target_url: z
          .string()
          .trim()
          .max(MAX_URL_LENGTH, { error: t('targetUrlTooLong', { max: MAX_URL_LENGTH }) })
          .refine((url) => url === '' || isWebUrl(url), { error: t('targetUrlInvalid') }),
        priority: z.string(),
        intent: z.string(),
        funnel_stage: z.string(),
      }),
    [t],
  );
  const form = useForm<TrackingValues>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: valuesOf(detail),
  });
  const patch = useMutation(apiMutation('patch', DETAIL));
  const { isDirty, dirtyFields } = form.formState;
  const close = (): void => {
    form.reset(valuesOf(detail));
    setAlert(null);
    onOpenChange(false);
  };

  const submit = useSubmitOnce(
    form.handleSubmit(async (values) => {
      setAlert(null);
      const targetUrl = values.target_url.trim();
      const intent = oneOf(values.intent, INTENTS);
      const stage = oneOf(values.funnel_stage, FUNNEL_STAGES);
      const body = {
        ...(dirtyFields.target_url === true ? { target_url: targetUrl === '' ? null : targetUrl } : {}),
        ...(dirtyFields.priority === true ? { priority: Number(values.priority) } : {}),
        ...(dirtyFields.intent === true && intent !== null ? { intent } : {}),
        ...(dirtyFields.funnel_stage === true && stage !== null ? { funnel_stage: stage } : {}),
      };
      if (Object.keys(body).length === 0) {
        close();
        return;
      }
      try {
        await patch.mutateAsync({
          params: {
            path: {
              workspace_id: scope.workspaceId,
              project_id: scope.projectId,
              tracked_keyword_id: scope.trackedKeywordId,
            },
          },
          body,
        });
        await refreshAfterWrite(queryClient, scope);
        toast({ type: 'success', title: inspector('trackingDialog.done') });
        // The caller draws the dialog again from the saved keyword (its key), so no draft is left and nothing is asked
        setAlert(null);
        onOpenChange(false);
      } catch (error) {
        if (isApiProblem(error, 'validation_failed')) {
          const rest = applyServerErrors(form, error.errors, {
            fields: ['target_url', 'priority', 'intent', 'funnel_stage'],
            messages: { invalid_url: t('targetUrlInvalid') },
          });
          if (rest.length > 0) setAlert(inspector('saveFailed'));
          return;
        }
        setAlert(inspector('saveFailed'));
      }
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else if (!patch.isPending) close();
      }}
      size="sm"
      finalFocus={finalFocus}
      dirty={isDirty}
      discard={{
        title: discard('title'),
        description: inspector('discard.description'),
        keepEditingLabel: discard('keepEditing'),
        discardLabel: discard('discard'),
      }}
    >
      <form noValidate className="contents" onSubmit={submit}>
        <DialogHeader
          title={inspector('trackingDialog.title')}
          description={inspector('trackingDialog.description', { keyword: detail.keyword.text })}
          closeLabel={common('close')}
        />
        <DialogBody>
          {alert === null ? null : <FormAlert message={alert} />}
          <FormField
            control={form.control}
            name="target_url"
            label={t('targetUrl')}
            optional
            description={t('targetUrlHint')}
            render={(field) => (
              <Input
                {...field.controlProps}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
          <FormField
            control={form.control}
            name="priority"
            label={t('priority')}
            render={(field) => (
              <Select<string>
                {...field.controlProps}
                value={field.value}
                onValueChange={field.onChange}
                placeholder={t('priority')}
                options={priorityOptions}
              />
            )}
          />
          <FormField
            control={form.control}
            name="intent"
            label={t('intent')}
            description={t('intentHint')}
            render={(field) => (
              <Select<string>
                {...field.controlProps}
                value={field.value}
                onValueChange={field.onChange}
                placeholder={t('intent')}
                options={intentOptions}
              />
            )}
          />
          <FormField
            control={form.control}
            name="funnel_stage"
            label={t('stage')}
            render={(field) => (
              <Select<string>
                {...field.controlProps}
                value={field.value}
                onValueChange={field.onChange}
                placeholder={t('stage')}
                options={stageOptions}
              />
            )}
          />
        </DialogBody>
        <DialogFooter
          secondary={
            <DialogClose>
              <Button type="button" variant="secondary">
                {common('cancel')}
              </Button>
            </DialogClose>
          }
          primary={
            <Button type="submit" variant="primary" loading={patch.isPending}>
              {common('save')}
            </Button>
          }
        />
      </form>
    </Dialog>
  );
}
