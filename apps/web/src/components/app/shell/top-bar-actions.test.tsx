import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TopBar } from './top-bar';
import { TopBarActions, type TopBarActionsProps } from './top-bar-actions';
import { TopBarSlotProvider } from './top-bar-slot';
import type { SyncStatusProps } from '@/components/app/status/sync-status';
import type { MenuItemDef } from '@/components/ui/menu';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const sync = (changes: Partial<SyncStatusProps> = {}): SyncStatusProps => ({
  text: 'Synced 2h ago',
  detail: 'Search Console synced 2h ago.',
  syncedAt: '2026-12-01T10:00:00Z',
  label: 'Sync now',
  accessibleLabel: 'Sync Search Console now',
  busyLabel: 'Syncing',
  iconLabel: 'Sync Search Console',
  iconTooltip: 'Sync Search Console. Last synced 2h ago.',
  busy: false,
  waitReason: null,
  note: null,
  onSync: vi.fn(),
  ...changes,
});
const items = (...labels: string[]): MenuItemDef[] => labels.map((label) => ({ id: label, label, onSelect: vi.fn() }));

function show(props: TopBarActionsProps) {
  return renderWithProviders(
    <TopBarSlotProvider>
      <TopBar breadcrumb={<span>Crumb</span>} controls={<button type="button">Help</button>} navigation={null} />
      <main>
        <TopBarActions {...props} />
      </main>
    </TopBarSlotProvider>,
  );
}
const names = (): string[] =>
  within(screen.getByRole('banner'))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent ?? '');

describe('TopBarActions', () => {
  it('draws Sync, Export and Add in that order, before the fixed controls', () => {
    show({
      add: { label: 'Add keywords', items: items('Add', 'Import file') },
      export: { label: 'Export', items: items('Excel', 'CSV') },
      sync: sync(),
    });
    expect(names()).toEqual(['Sync Search Console', 'Export', 'Add keywords', 'Help']);
  });

  it('draws Import before Export when the page has no Add menu, and leaves it out when Add lists importing', () => {
    const importAction = { label: 'Import', onImport: vi.fn() };
    const view = show({ import: importAction, export: { label: 'Export', items: items('CSV') } });
    expect(names()).toEqual(['Import', 'Export', 'Help']);
    view.unmount();
    show({ import: importAction, add: { label: 'Add keywords', items: items('Add', 'Import file') } });
    expect(names()).toEqual(['Add keywords', 'Help']);
  });

  it('draws only what the page passes', () => {
    show({ export: { label: 'Export', items: items('CSV') } });
    expect(names()).toEqual(['Export', 'Help']);
  });

  it('draws no button for a menu with no choices, as for a member who may do none of it', () => {
    show({ add: { label: 'Add keywords', items: [] }, export: { label: 'Export', items: [] } });
    expect(names()).toEqual(['Help']);
  });

  it('draws no Sync button without a way to sync', () => {
    show({ sync: sync({ onSync: undefined }) });
    expect(names()).toEqual(['Help']);
  });

  it('names each button for its action, opens the menus and has no violations', async () => {
    const csv = vi.fn();
    const { user, container } = show({
      export: { label: 'Export', items: [{ id: 'csv', label: 'CSV, table only', onSelect: csv }] },
      add: { label: 'Add keywords', items: items('Add') },
    });
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(await screen.findByRole('menuitem', { name: 'CSV, table only' }));
    expect(csv).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Add keywords' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('disables a menu button while its action is off, and keeps Sync busy and waiting states', async () => {
    show({
      export: { label: 'Export', items: items('CSV'), disabled: true },
      sync: sync({ busy: true }),
    });
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Syncing' })).toHaveAttribute('aria-disabled', 'true');
  });
});
