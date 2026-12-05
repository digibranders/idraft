import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { col } from './columns';

interface Row {
  at: string;
}

const draw = (dateOnly: boolean): void => {
  const column = col.date<Row>('at', (row) => row.at, { header: 'Updated', timeZone: 'Asia/Kolkata', dateOnly });
  render(<>{column.cell({ at: '2026-09-29T13:02:00Z' })}</>);
};

describe('col.date', () => {
  it('shows the date and the time by default', () => {
    draw(false);
    expect(screen.getByText(/^Sep 29.*18:32$/)).toBeInTheDocument();
  });

  it('shows the date only with dateOnly', () => {
    draw(true);
    expect(screen.getByText(/^Sep 29/)).toBeInTheDocument();
    expect(screen.queryByText(/18:32/)).toBeNull();
  });
});
