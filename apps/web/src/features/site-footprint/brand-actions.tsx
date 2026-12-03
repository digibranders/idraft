'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { removeBrandMutation, type FootprintProject } from '@/lib/site-footprint/queries';

export interface BrandActionsProps {
  project: FootprintProject;
  /** The brand in view. */
  domain: string;
  /** Only an added brand can be removed (a competitor belongs to the project's entities). */
  removable: boolean;
  /** Whether the person may add and remove brands (`projects:write`). */
  canRemove: boolean;
  /** Goes back to the own site: after a removal, and as a way out of a brand with no read. */
  onBack: () => void;
}

/** What a brand with no read offers besides reading it: remove it (an added brand, with `projects:write`) and a way back. */
export function BrandActions({ project, domain, removable, canRemove, onBack }: BrandActionsProps): ReactElement {
  const t = useTranslations('siteFootprint.brandActions');
  const queryClient = useQueryClient();
  const remove = useMutation(removeBrandMutation(project, queryClient));
  return (
    <span className="flex items-center gap-2">
      <Button variant="ghost" size="sm" onClick={onBack}>
        {t('back')}
      </Button>
      {removable && canRemove ? (
        <Button
          variant="ghost"
          size="sm"
          loading={remove.isPending}
          onClick={() =>
            remove.mutate(domain, {
              onSuccess: () => {
                toast({ type: 'success', title: t('removed', { domain }) });
                onBack();
              },
              onError: () => toast({ type: 'error', title: t('removeFailed') }),
            })
          }
        >
          {t('remove')}
        </Button>
      ) : null}
    </span>
  );
}
