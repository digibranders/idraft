import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MapFoot, type MapFootProps } from './map-foot';
import type { MapColourGroup } from '@/lib/internal-links/map-graph';
import { renderWithProviders } from '@/test/render';

const groups: MapColourGroup[] = [
  { key: 't1', tier: null, section: null, colour: { kind: 'palette', index: 0 }, count: 7 },
  { key: '', tier: null, section: null, colour: { kind: 'hollow' }, count: 3 },
];

function foot(overrides: Partial<MapFootProps> = {}): MapFootProps {
  return {
    mode: 'tier',
    groups,
    hidden: new Set(),
    groupName: (group) => (group.key === '' ? 'Untiered' : 'T1 Money pages'),
    onToggle: vi.fn(),
    panelOpen: false,
    changesNote: '',
    onZoomOut: vi.fn(),
    onZoomIn: vi.fn(),
    onFit: vi.fn(),
    onSave: vi.fn(),
    helpOpen: false,
    helpId: 'help',
    onToggleHelp: vi.fn(),
    ...overrides,
  };
}

describe('MapFoot', () => {
  it('shows a legend button per group with its count, and a group off is not pressed', async () => {
    const props = foot({ hidden: new Set(['']) });
    renderWithProviders(<MapFoot {...props} />);

    const on = screen.getByRole('button', { name: /T1 Money pages/ });
    const off = screen.getByRole('button', { name: /Untiered/ });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    expect(off).toHaveAttribute('aria-pressed', 'false');
    expect(on).toHaveTextContent('7');

    await userEvent.click(on);
    expect(props.onToggle).toHaveBeenCalledWith('t1');
  });

  it('calls the view handlers and opens the key', async () => {
    const props = foot();
    renderWithProviders(<MapFoot {...props} />);

    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fit everything' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save as an image' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reading the map' }));

    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onZoomOut).toHaveBeenCalledTimes(1);
    expect(props.onZoomIn).toHaveBeenCalledTimes(1);
    expect(props.onFit).toHaveBeenCalledTimes(1);
    expect(props.onToggleHelp).toHaveBeenCalledTimes(1);
  });

  it('says what the changes overlay is doing and leaves its switch to Settings', () => {
    renderWithProviders(<MapFoot {...foot({ changesNote: 'Reading the changes...' })} />);

    expect(screen.getByText('Reading the changes...')).toBeVisible();
    for (const name of ['Changes', 'Group lines', 'Night canvas', 'All page links']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('keeps its legend away while a panel is open', () => {
    const props = foot();
    const { rerender } = renderWithProviders(<MapFoot {...props} />);

    expect(screen.getByRole('group', { name: 'Tiers shown' })).toBeVisible();

    rerender(<MapFoot {...props} panelOpen />);
    expect(screen.queryByRole('group', { name: 'Tiers shown' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  });
});
