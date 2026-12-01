import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrafficTiles } from './traffic-tiles';
import type { TrafficValue } from './types';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const totals = (previous: TrafficValue['previous']): TrafficValue => ({
  sessions: 1200,
  engaged_sessions: 780,
  key_events: '36.00',
  revenue: '1250.50',
  previous,
});
const BEFORE = { sessions: 1000, engaged_sessions: 600, key_events: '30.00', revenue: '1000.50' };

describe('TrafficTiles', () => {
  it('shows the five numbers of the period under their glossary names', () => {
    renderWithProviders(<TrafficTiles totals={totals(null)} status="ready" />);
    for (const label of ['Visits', 'Engaged visits', 'Engagement rate', 'Key events', 'Revenue']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    for (const value of ['1,200', '780', '65.0%', '36.00', '1,250.50', 'of 1,200 visits']) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
  });

  it('draws no change at all without a previous period, never a zero', () => {
    renderWithProviders(<TrafficTiles totals={totals(null)} status="ready" />);
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText(/pts/)).toBeNull();
    // a change is a signed number; nothing signed is drawn
    expect(screen.queryByText(/^[+\u2212-]\d/)).toBeNull();
  });

  it('draws the change of each number against the previous period, the rate in points', () => {
    renderWithProviders(<TrafficTiles totals={totals(BEFORE)} status="ready" />);
    // visits and key events +20.0%, engaged visits +30.0%, revenue +25.0%, the rate 60.0% to 65.0%
    expect(screen.getAllByText('+20.0%')).toHaveLength(2);
    expect(screen.getByText('+30.0%')).toBeInTheDocument();
    expect(screen.getByText('+25.0%')).toBeInTheDocument();
    expect(screen.getByText('+5.0 pts')).toBeInTheDocument();
  });

  it('leaves the change out when the previous period had no visits to divide by', () => {
    renderWithProviders(
      <TrafficTiles
        totals={totals({ sessions: 0, engaged_sessions: 0, key_events: '0.00', revenue: '0.00' })}
        status="ready"
      />,
    );
    expect(screen.queryByText(/^[+\u2212-]\d/)).toBeNull();
    expect(screen.queryByText(/pts/)).toBeNull();
  });

  it('draws no currency symbol: the currency of the property is not known', () => {
    renderWithProviders(<TrafficTiles totals={totals(null)} status="ready" />);
    expect(screen.queryByText(/[$€£]/)).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(<TrafficTiles totals={totals(BEFORE)} status="ready" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
