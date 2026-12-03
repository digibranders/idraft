'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';

import { InlineError } from '@/components/app/status/inline-error';
import { LinkButton } from '@/components/ui/link-button';
import { Skeleton } from '@/components/ui/skeleton';
import { SettingRow } from '@/components/ui/setting-row';
import { Switch } from '@/components/ui/switch';
import { useCan } from '@/lib/permissions';
import { budgetsPath } from '@/lib/routes/paths';
import { footprintKey } from '@/lib/site-footprint/queries';
import { apiMutation } from '@/lib/api/query';
import { projectSettingsQuery } from './project-query';

const UPDATE = apiMutation('patch', '/api/v1/workspaces/{workspace_id}/projects/{project_id}/settings');

export interface SiteFootprintPartProps {
  workspaceId: string;
  workspaceSlug: string;
  projectId: string;
  projectSlug: string;
}

/**
 * Project settings > the Site footprint part, next to the Internal links part (WP-79 D-7): one switch that turns the paid read
 * on or off, saved the moment it flips, with a link to Budgets for people
 * who manage budgets. A member who may not change the project reads the switch.
 */
export function SiteFootprintPart({
  workspaceId,
  workspaceSlug,
  projectId,
  projectSlug,
}: SiteFootprintPartProps): ReactElement {
  const t = useTranslations('siteFootprint.settings');
  const canWrite = useCan('projects:write');
  const canManageBudgets = useCan('budgets:manage');
  const project = { workspace_id: workspaceId, project_id: projectId };
  const queryClient = useQueryClient();
  const settings = useQuery(projectSettingsQuery(project));
  const update = useMutation(UPDATE);
  const [failed, setFailed] = useState(false);
  const data = settings.data?.data;
  // While a save is pending the switch shows what was asked, so its position is the confirmation
  const asked = update.isPending ? update.variables?.body.site_footprint?.enabled : undefined;
  const enabled = asked ?? data?.site_footprint?.enabled ?? false;

  return (
    <section aria-labelledby="site-footprint-settings-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="site-footprint-settings-title" className="type-section-title">
          {t('title')}
        </h2>
        <p className="type-body text-foreground-secondary">{t('description')}</p>
      </div>
      {settings.isError ? (
        <InlineError
          title={t('loadFailed')}
          reason={t('loadFailedReason')}
          errorId={null}
          onRetry={() => void settings.refetch()}
          retrying={settings.isFetching}
          retryLabel={t('retry')}
        />
      ) : data === undefined ? (
        <Skeleton shape="block" className="h-12 w-full" />
      ) : (
        <>
          <SettingRow
            label={t('switch')}
            description={t('switchHelp')}
            error={failed ? t('saveFailed') : undefined}
            control={
              <Switch
                checked={enabled}
                disabled={!canWrite}
                busy={update.isPending}
                onCheckedChange={(checked) => {
                  setFailed(false);
                  update.mutate(
                    { params: { path: project }, body: { site_footprint: { enabled: checked } } },
                    {
                      onSuccess: (saved) => {
                        queryClient.setQueryData(projectSettingsQuery(project).queryKey, saved);
                        // The page reads again: its state is `disabled` while the switch is off
                        void queryClient.invalidateQueries({
                          queryKey: footprintKey({ workspaceId, projectId }),
                        });
                      },
                      onError: () => setFailed(true),
                    },
                  );
                }}
              />
            }
          />
          {canManageBudgets ? (
            <LinkButton
              variant="secondary"
              size="sm"
              className="self-start"
              render={<Link href={budgetsPath(workspaceSlug, projectSlug)} />}
            >
              {t('budgets')}
            </LinkButton>
          ) : null}
        </>
      )}
    </section>
  );
}
