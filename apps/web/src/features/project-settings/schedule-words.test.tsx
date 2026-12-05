import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import { useScheduleWords } from './schedule-words';
import type { Schedule } from '@/lib/api/types';
import { renderWithProviders } from '@/test/render';

const SCHEDULE: Schedule = {
  schedule_id: '44444444-4444-4444-8444-444444444444',
  project_id: '55555555-5555-4555-8555-555555555555',
  name: 'AI answers, every other day',
  workload: 'ai_prompt',
  cadence: 'every_two_days',
  cron_expr: null,
  weekday: null,
  month_day: null,
  anchor_date: '2026-12-07',
  window_start_local: '01:00:00',
  window_hours: 8,
  timezone: 'Asia/Kolkata',
  priority: 'standard',
  provider_mode: 'standard_queue',
  selector: { all: true },
  is_active: true,
  next_run_at: '2026-12-08T19:30:00Z',
  last_run_id: null,
  created_at: '2026-12-04T00:00:00Z',
};

function When({ schedule }: { schedule: Schedule }): ReactElement {
  const words = useScheduleWords();
  return <p>{words.when(schedule)}</p>;
}

describe('the words of a schedule', () => {
  it('say a monthly schedule as its day of the month and the window it opens and closes', () => {
    renderWithProviders(
      <When
        schedule={{
          ...SCHEDULE,
          cadence: 'monthly',
          month_day: 24,
          anchor_date: null,
          window_start_local: '00:00:00',
          window_hours: 9,
        }}
      />,
    );
    expect(screen.getByText('On the 24th of each month, between 00:00 and 09:00')).toBeInTheDocument();
  });

  it('say an every second day schedule as every other day, with its time and window', () => {
    renderWithProviders(<When schedule={SCHEDULE} />);
    expect(screen.getByText(/Every other day at 01:00, 8 hour window/)).toBeInTheDocument();
  });
});
