'use client';

import { Ban } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { LinkButton } from '@/components/ui/link-button';
import { useCan } from '@/lib/permissions';
import { integrationsPath } from '@/lib/routes/paths';

/** A member without `data:read`, as Monitoring says it. */
export function NoAccess(): ReactElement {
  const t = useTranslations('traffic');
  return <EmptyState icon={Ban} title={t('noAccessTitle')} reason={t('noAccessReason')} headingLevel={2} />;
}

/** Google Analytics is not linked to the project: the way to link it for a member who can, the way to ask for the rest. */
export function NotConnected({
  workspaceSlug,
  projectSlug,
}: {
  workspaceSlug: string;
  projectSlug: string;
}): ReactElement {
  const t = useTranslations('traffic');
  const canManage = useCan('integrations:manage');
  return (
    <EmptyState
      title={t('notConnectedTitle')}
      reason={canManage ? t('notConnectedReason') : t('askAdmin')}
      headingLevel={2}
      primaryAction={
        canManage ? (
          <LinkButton size="sm" render={<Link href={integrationsPath(workspaceSlug, projectSlug)} />}>
            {t('openIntegrations')}
          </LinkButton>
        ) : undefined
      }
    />
  );
}

/** Connected, and the first collection has not stored a day yet. */
export function NotCollected(): ReactElement {
  const t = useTranslations('traffic');
  return <EmptyState title={t('notCollectedTitle')} reason={t('notCollectedReason')} headingLevel={2} />;
}

export function LoadFailed({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }): ReactElement {
  const t = useTranslations('traffic');
  const common = useTranslations('common');
  return (
    <InlineError
      title={t('errorTitle')}
      reason={t('errorReason')}
      errorId={null}
      onRetry={onRetry}
      retrying={retrying}
      retryLabel={common('retry')}
    />
  );
}
