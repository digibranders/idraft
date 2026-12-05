'use client';

import { Download, Plus, Upload } from 'lucide-react';
import type { ReactElement } from 'react';

import { TopBarPortal } from './top-bar-slot';
import { SyncIconButton } from '@/components/app/status/sync-icon-button';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import type { SyncStatusView } from '@/lib/integrations/sync-model';

/** A menu button of the top bar: its accessible name and tooltip, the choices it opens, and when it is off. */
export interface TopBarMenuAction {
  /** The accessible name and the tooltip: "Export", "Add keywords". */
  label: string;
  items: readonly MenuItemDef[];
  disabled?: boolean | undefined;
  /** Open state kept by the page, for one that opens its menu from a key (the AI Overview's `e`); leave out to let the menu keep its own. */
  open?: boolean | undefined;
  /** Called as the menu opens or closes, for a page that loads what the choices need on first open. */
  onOpenChange?: ((open: boolean) => void) | undefined;
}

export interface TopBarImportAction {
  label: string;
  onImport: () => void;
  disabled?: boolean | undefined;
}

export interface TopBarActionsProps {
  /** Sync: what `SyncStatus` takes. The button needs a way to sync, so without `onSync` it is not drawn. */
  sync?: SyncStatusView | null | undefined;
  /** Import as one action. It is drawn only when the page has no Add menu, as Add already lists importing. */
  import?: TopBarImportAction | null | undefined;
  /** Export: a menu of the formats the page can save. */
  export?: TopBarMenuAction | null | undefined;
  /** Add, the primary button: a menu of the ways this member may add. No choice, no button. */
  add?: TopBarMenuAction | null | undefined;
}

/**
 * The page actions of the top bar (docs/superpowers/plans/2026-12-05-page-headers-everywhere.md): icon-only buttons in
 * the fixed order Sync, Import, Export, Add, drawn through `TopBarPortal` after what the page puts there first (its
 * location and period). A page passes only what it has, and a menu with no choices draws no button, so a member
 * who may do none of it sees nothing. No page builds these buttons itself.
 */
export function TopBarActions({
  sync,
  import: importAction,
  export: exportAction,
  add,
}: TopBarActionsProps): ReactElement {
  const addItems = add?.items ?? [];
  const exportItems = exportAction?.items ?? [];
  return (
    <TopBarPortal>
      {sync === null || sync === undefined ? null : <SyncIconButton {...sync} />}
      {importAction === null || importAction === undefined || addItems.length > 0 ? null : (
        <IconButton
          icon={Upload}
          iconSize="md"
          size="icon"
          tooltipSide="bottom"
          label={importAction.label}
          disabled={importAction.disabled ?? false}
          onClick={importAction.onImport}
        />
      )}
      {exportAction === null || exportAction === undefined || exportItems.length === 0 ? null : (
        <Menu
          align="end"
          trigger={
            <IconButton
              icon={Download}
              iconSize="md"
              size="icon"
              tooltipSide="bottom"
              label={exportAction.label}
              disabled={exportAction.disabled ?? false}
            />
          }
          items={exportItems}
          open={exportAction.open}
          onOpenChange={exportAction.onOpenChange}
        />
      )}
      {add === null || add === undefined || addItems.length === 0 ? null : (
        <Menu
          align="end"
          trigger={
            <IconButton
              icon={Plus}
              // 32 px, as the location chip and the avatar beside it: a 36 px fill looks oversized
              size="icon-sm"
              variant="primary"
              tooltipSide="bottom"
              label={add.label}
              disabled={add.disabled ?? false}
            />
          }
          items={addItems}
          open={add.open}
          onOpenChange={add.onOpenChange}
        />
      )}
    </TopBarPortal>
  );
}
