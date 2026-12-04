import { screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TrafficTable } from './traffic-table';
import type { TrafficGroup } from './types';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const previous = { sessions: 100, engaged_sessions: 60, key_events: '5.00', revenue: '80.00' };
const group = (patch: Partial<TrafficGroup>): TrafficGroup => ({
  key: 'Organic Search',
  channel_group: 'Organic Search',
  source: null,
  medium: null,
  url_id: null,
  url: null,
  sessions: 120,
  engaged_sessions: 78,
  key_events: '6.00',
  revenue: '96.00',
  previous,
  ...patch,
});

const CHANNELS: TrafficGroup[] = [
  group({}),
  group({ key: 'Direct', channel_group: 'Direct', sessions: 40, engaged_sessions: 10, previous: null }),
];

function show(props: Partial<ComponentProps<typeof TrafficTable>> = {}): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <TrafficTable
      group="channel"
      onGroupChange={vi.fn()}
      rows={CHANNELS}
      groupsTotal={2}
      landingCollected
      status="ready"
      {...props}
    />,
  );
}

describe('TrafficTable', () => {
  it('lists each channel with its visits, the change, engaged visits, the rate, key events and revenue', () => {
    show();
    const table = screen.getByRole('table', { name: 'Visits by channel, for the period' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Channel', 'Visits', 'Change', 'Engaged visits', 'Engagement rate', 'Key events', 'Revenue']);
    const [first] = within(table).getAllByRole('row').slice(1);
    // `PlainTable` draws the first column as the row header
    expect(within(first as HTMLElement).getByRole('rowheader')).toHaveTextContent('Organic Search');
    expect(
      within(first as HTMLElement)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['120', '+20.0%', '78', '65.0%', '6.00', '96.00']);
  });

  it('says Not known, never zero, for the change of a channel with no row in the previous period', () => {
    show();
    const table = screen.getByRole('table');
    const direct = within(table).getByText('Direct').closest('tr');
    expect(within(direct as HTMLElement).getByText('Not known')).toBeInTheDocument();
  });

  it('shows the source and its medium side by side', () => {
    show({
      group: 'source',
      rows: [group({ key: 'google / organic', channel_group: null, source: 'google', medium: 'organic' })],
    });
    const table = screen.getByRole('table', { name: 'Visits by source and medium, for the period' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .slice(0, 2)
        .map((cell) => cell.textContent),
    ).toEqual(['Source', 'Medium']);
    expect(within(table).getByRole('rowheader')).toHaveTextContent('google');
    expect(within(table).getByRole('cell', { name: 'organic' })).toBeInTheDocument();
  });

  it('shows the path of a landing page, with the whole address as its name', () => {
    show({
      group: 'landing_page',
      rows: [group({ key: '7', channel_group: null, url_id: 7, url: 'https://example.com/pricing' })],
    });
    const table = screen.getByRole('table', { name: 'Visits by landing page, for the period' });
    expect(within(table).getByText('/pricing')).toHaveAttribute('title', 'https://example.com/pricing');
  });

  it('says how many of all the groups it shows', () => {
    show({ groupsTotal: 140, rows: [group({})] });
    expect(screen.getByText('Top 1 of 140')).toBeInTheDocument();
  });

  it('says nothing about a top when it shows every group', () => {
    show();
    expect(screen.queryByText(/^Top /)).toBeNull();
  });

  it('says landing pages are not collected yet, instead of an empty table', () => {
    show({ group: 'landing_page', rows: [], groupsTotal: 0, landingCollected: false });
    expect(screen.getByText('Landing pages are not collected yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says there are no visits when a collected period has no row', () => {
    show({ rows: [], groupsTotal: 0 });
    expect(screen.getByText('No visits in this period')).toBeInTheDocument();
  });

  it('changes the grouping through the control above the table', async () => {
    const onGroupChange = vi.fn();
    const { user } = show({ onGroupChange });
    await user.click(screen.getByRole('radio', { name: 'Sources' }));
    expect(onGroupChange).toHaveBeenCalledWith('source');
    expect(screen.getByRole('radio', { name: 'Channels' })).toBeChecked();
  });

  it('has no accessibility violations', async () => {
    const { container } = show();
    expect(await axe(container)).toHaveNoViolations();
  });
});
