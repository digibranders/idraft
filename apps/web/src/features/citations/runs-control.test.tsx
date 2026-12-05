import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RunsControl } from './runs-control';
import { renderWithProviders } from '@/test/render';

const DAYS = ['09-28', '09-21', '09-14', '09-07', '08-31', '08-24', '08-17', '08-10'];
const TREND = [8, 7, 6, 5, 4, 3, 2, 1].map((slot) => ({
  slot,
  first_at: `2026-${DAYS[slot - 1] ?? ''}T00:10:00.000Z`,
  last_at: `2026-${DAYS[slot - 1] ?? ''}T00:15:00.000Z`,
  answers: 10,
}));

describe('the Citations runs control of the top bar', () => {
  it('is named after its choice, notes the choices with their dates and picks one (C 116)', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <RunsControl
        runs={4}
        trend={TREND}
        timeZone="Europe/Berlin"
        latest="2026-09-28T00:15:00.000Z"
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Runs: Last 4 runs' }));
    expect(await screen.findByRole('menuitemradio', { name: /Last 4 runs/ })).toHaveTextContent('28 days');
    expect(screen.getByRole('menuitemradio', { name: /Last 2 runs/ })).toHaveTextContent('Sep 21 to Sep 28');
    await user.click(screen.getByRole('menuitemradio', { name: /Last run/ }));
    expect(onChange).toHaveBeenCalledWith(1);
  });
});
