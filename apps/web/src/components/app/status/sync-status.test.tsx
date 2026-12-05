import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SyncStatus, type SyncStatusProps } from './sync-status';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const WAIT = 'Synced a moment ago. Try again in a few minutes.';

const props = (changes: Partial<SyncStatusProps> = {}): SyncStatusProps => ({
  text: 'Synced 2h ago',
  detail: 'Search Console synced 2h ago. Data through Nov 28, 2026.',
  syncedAt: '2026-12-01T10:00:00Z',
  label: 'Sync now',
  accessibleLabel: 'Sync Search Console now',
  busyLabel: 'Syncing',
  iconLabel: 'Sync Search Console',
  iconTooltip: 'Sync Search Console. Last synced 2 hours ago.',
  busy: false,
  waitReason: null,
  note: null,
  onSync: vi.fn(),
  ...changes,
});

describe('SyncStatus', () => {
  it('shows when the data was synced and asks for a sync on a press', async () => {
    const onSync = vi.fn();
    const { user, container } = renderWithProviders(<SyncStatus {...props({ onSync })} />);

    expect(screen.getByText('Synced 2h ago').closest('time')).toHaveAttribute('datetime', '2026-12-01T10:00:00Z');
    await user.click(screen.getByRole('button', { name: 'Sync Search Console now' }));

    expect(onSync).toHaveBeenCalledTimes(1);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is disabled and says Syncing while a sync is under way', () => {
    renderWithProviders(<SyncStatus {...props({ busy: true })} />);

    expect(screen.getByRole('button', { name: 'Syncing' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('does not press while a sync is under way', async () => {
    const onSync = vi.fn();
    const { user } = renderWithProviders(<SyncStatus {...props({ busy: true, onSync })} />);

    await user.click(screen.getByRole('button', { name: 'Syncing' }));

    expect(onSync).not.toHaveBeenCalled();
  });

  it('is disabled while a press must wait, and says why in a tooltip', async () => {
    const onSync = vi.fn();
    const { user } = renderWithProviders(<SyncStatus {...props({ waitReason: WAIT, onSync })} />);
    const button = screen.getByRole('button', { name: 'Sync Search Console now' });

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(WAIT);
    await user.click(button);
    expect(onSync).not.toHaveBeenCalled();
  });

  it('shows the time and no button to a person who may not sync', () => {
    renderWithProviders(<SyncStatus {...props({ onSync: undefined })} />);

    expect(screen.getByText('Synced 2h ago')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sync Search Console now|Syncing/ })).not.toBeInTheDocument();
  });

  it('announces what happened to the last press', () => {
    renderWithProviders(<SyncStatus {...props({ note: 'The last sync failed' })} />);

    // The app's own live region is also a status, so the note is found by its text
    expect(screen.getByText('The last sync failed')).toHaveAttribute('role', 'status');
  });

  it('says so in plain text when nothing was synced yet', () => {
    renderWithProviders(
      <SyncStatus {...props({ text: 'Not synced yet', detail: 'Not synced yet', syncedAt: null })} />,
    );

    expect(screen.getByRole('button', { name: 'Not synced yet' }).querySelector('time')).toBeNull();
  });
});
