import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SyncIconButton } from './sync-icon-button';
import type { SyncStatusProps } from './sync-status';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const WAIT = 'Try again in a few minutes.';

const props = (changes: Partial<SyncStatusProps> = {}): SyncStatusProps => ({
  text: 'Synced 2h ago',
  detail: 'Search Console synced 2h ago. Data through Nov 28, 2026.',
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

describe('SyncIconButton', () => {
  it('is named for what it syncs, describes the last sync and asks for a sync on a press', async () => {
    const onSync = vi.fn();
    const { user, container } = renderWithProviders(<SyncIconButton {...props({ onSync })} />);
    const button = screen.getByRole('button', { name: 'Sync Search Console' });

    expect(button).toHaveAccessibleDescription('Sync Search Console. Last synced 2h ago.');
    await user.click(button);

    expect(onSync).toHaveBeenCalledTimes(1);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is named Syncing and does not press while a sync is under way', async () => {
    const onSync = vi.fn();
    const { user } = renderWithProviders(<SyncIconButton {...props({ busy: true, onSync })} />);
    const button = screen.getByRole('button', { name: 'Syncing' });

    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);
    expect(onSync).not.toHaveBeenCalled();
  });

  it('stays focusable while a press must wait, and says why in the tooltip', async () => {
    const onSync = vi.fn();
    const { user } = renderWithProviders(<SyncIconButton {...props({ waitReason: WAIT, onSync })} />);
    const button = screen.getByRole('button', { name: 'Sync Search Console' });

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(`Sync Search Console. Last synced 2h ago. ${WAIT}`);
    await user.click(button);
    expect(onSync).not.toHaveBeenCalled();
  });

  it('announces what happened to the last press', () => {
    renderWithProviders(<SyncIconButton {...props({ note: 'The last sync failed' })} />);

    expect(screen.getByText('The last sync failed', { selector: '[role="status"]' })).toBeInTheDocument();
  });

  it('draws nothing for a person who may not sync', () => {
    renderWithProviders(<SyncIconButton {...props({ onSync: undefined })} />);

    expect(screen.queryByRole('button')).toBeNull();
  });
});
