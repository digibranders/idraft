import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TrafficChart } from './traffic-chart';
import type { TrafficDay } from './types';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

// jsdom has no canvas: the frame draws a stand-in
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => <div data-testid="echart-canvas" /> }));

const point = (day: string, channel: string, sessions: number, partial = false): TrafficDay => ({
  day,
  channel_group: channel,
  sessions,
  partial,
});
const POINTS = [
  point('2026-11-10', 'Organic Search', 40),
  point('2026-11-10', 'Direct', 25),
  point('2026-11-11', 'Organic Search', 44),
  point('2026-11-11', 'Direct', 21),
  point('2026-11-12', 'Organic Search', 18, true),
  point('2026-11-12', 'Direct', 9, true),
];
const RANGE = { from: '2026-11-10', to: '2026-11-12' };

describe('TrafficChart', () => {
  it('is named, shows the period and says the last day is not finished', async () => {
    renderWithProviders(<TrafficChart points={POINTS} {...RANGE} partialDate="2026-11-12" status="ready" />);
    expect(screen.getByText('Visits by day and channel')).toBeInTheDocument();
    expect(screen.getByText('Nov 10 to Nov 12, 2026')).toBeInTheDocument();
    expect(screen.getByText('Today so far, may still change')).toBeInTheDocument();
    expect(await screen.findByTestId('echart-canvas')).toBeInTheDocument();
  });

  it('ends the date of the unfinished day with "(so far)" in the table view', async () => {
    const { user } = renderWithProviders(
      <TrafficChart points={POINTS} {...RANGE} partialDate="2026-11-12" status="ready" />,
    );
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('rowheader', { name: 'Nov 12 (so far)' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Nov 11' })).toBeInTheDocument();
  });

  it('offers the image and the CSV of the chart in its menu', async () => {
    const { user } = renderWithProviders(
      <TrafficChart points={POINTS} {...RANGE} partialDate="2026-11-12" status="ready" />,
    );
    await user.click(screen.getByRole('button', { name: 'More actions for Visits by day and channel' }));
    expect(await screen.findByRole('menuitem', { name: 'Download CSV' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Download PNG' })).toBeInTheDocument();
  });

  it('names each channel in the legend', () => {
    renderWithProviders(<TrafficChart points={POINTS} {...RANGE} partialDate={null} status="ready" />);
    expect(screen.getByText('Organic Search')).toBeInTheDocument();
    expect(screen.getByText('Direct')).toBeInTheDocument();
  });

  it('says nothing is unfinished when the period holds no unfinished day', () => {
    renderWithProviders(<TrafficChart points={POINTS} {...RANGE} partialDate={null} status="ready" />);
    expect(screen.queryByText(/may still change/)).toBeNull();
  });

  it('says there are no visits, not an empty chart, when the period has no row', () => {
    renderWithProviders(<TrafficChart points={[]} {...RANGE} partialDate={null} status="ready" />);
    expect(screen.getByText('No visits in this period')).toBeInTheDocument();
    expect(screen.queryByTestId('echart-canvas')).toBeNull();
  });

  it('holds its place while it loads', () => {
    renderWithProviders(<TrafficChart points={[]} {...RANGE} partialDate={null} status="loading" />);
    expect(screen.queryByText('No visits in this period')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(
      <TrafficChart points={POINTS} {...RANGE} partialDate="2026-11-12" status="ready" />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
