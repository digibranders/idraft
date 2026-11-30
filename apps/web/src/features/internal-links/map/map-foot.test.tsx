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
    count: '10 pages, 8 editorial links, 3 with no link',
    sentence: 'The long sentence.',
    spokes: false,
    onSpokes: vi.fn(),
    changes: false,
    changesNote: '',
    onChanges: vi.fn(),
    onZoomOut: vi.fn(),
    onZoomIn: vi.fn(),
    onFit: vi.fn(),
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

  it('calls the view handlers and toggles the group lines', async () => {
    const props = foot();
    renderWithProviders(<MapFoot {...props} />);

    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fit everything' }));
    await userEvent.click(screen.getByRole('button', { name: 'Group lines' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reading the map' }));

    expect(props.onZoomOut).toHaveBeenCalledTimes(1);
    expect(props.onZoomIn).toHaveBeenCalledTimes(1);
    expect(props.onFit).toHaveBeenCalledTimes(1);
    expect(props.onSpokes).toHaveBeenCalledTimes(1);
    expect(props.onToggleHelp).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Group lines' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches the changes overlay and says what it is doing', async () => {
    const props = foot({ changes: true, changesNote: 'Reading the changes...' });
    renderWithProviders(<MapFoot {...props} />);

    const toggle = screen.getByRole('button', { name: 'Changes' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Reading the changes...')).toBeVisible();
    await userEvent.click(toggle);
    expect(props.onChanges).toHaveBeenCalledTimes(1);
  });

  it('shows the count line and gives the sentence as its tooltip', async () => {
    renderWithProviders(<MapFoot {...foot()} />);

    const count = screen.getByText('10 pages, 8 editorial links, 3 with no link');
    expect(count).toBeVisible();
    await userEvent.hover(count);
    expect(await screen.findByText('The long sentence.')).toBeVisible();
  });
});
