'use client';

import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';

import { RefreshDialog } from './refresh-dialog';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tooltip } from '@/components/ui/tooltip';
import { useCan } from '@/lib/permissions';
import type { FootprintProject } from '@/lib/site-footprint/queries';

export interface RefreshControlProps {
  project: FootprintProject;
  workspaceSlug: string;
  projectSlug: string;
  brand: string;
  site: string;
  /** "Read now" for a brand with no read, "Refresh now" for one that has. */
  kind: 'read' | 'refresh';
  /** A read of the brand is under way (the page's state), so another is not offered. */
  reading: boolean;
}

/**
 * The button of a paid read (WP-79 D-4): hidden without `runs:trigger`, disabled while a read of the brand is under way, and
 * opening the confirmation.
 */
export function RefreshControl(props: RefreshControlProps): ReactElement | null {
  const t = useTranslations('siteFootprint.read');
  const canTrigger = useCan('runs:trigger');
  const canManageBudgets = useCan('budgets:manage');
  const [open, setOpen] = useState(false);
  if (!canTrigger) return null;
  const active = props.reading;
  const label = t(props.kind === 'read' ? 'readNow' : 'refresh');
  const button = (
    <Button variant={props.kind === 'read' ? 'primary' : 'secondary'} disabled={active} onClick={() => setOpen(true)}>
      {props.kind === 'refresh' ? <Icon icon={RefreshCw} size="sm" /> : null}
      {label}
    </Button>
  );
  return (
    <>
      {active ? (
        <Tooltip content={t('active', { site: props.site })} purpose="description">
          <span className="inline-flex">{button}</span>
        </Tooltip>
      ) : (
        button
      )}
      <RefreshDialog {...props} open={open} onOpenChange={setOpen} canManageBudgets={canManageBudgets} />
    </>
  );
}
