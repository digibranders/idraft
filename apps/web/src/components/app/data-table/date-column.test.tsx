import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { col } from './columns';

interface Row {
  at: string;
}

const draw = (withTime: boolean): void => {
  const column = col.date<Row>('at', (row) => row.at, { header: 'Updated', timeZone: 'Asia/Kolkata', withTime });
  render(<>{column.cell({ at: '2026-09-29T13:02:00Z' })}</>);
};

describe('col.date', () => {
  it('shows the date only by default and the full timestamp on hover', () => {
    draw(false);
    const date = screen.getByText(/^Sep 29/);
    expect(date).not.toHaveTextContent('18:32');
    expect(date).toHaveAttribute('title', 'Sep 29, 2026, 18:32 GMT+5:30');
  });

  it('shows the time too with withTime', () => {
    draw(true);
    expect(screen.getByText(/^Sep 29.*18:32$/)).toBeInTheDocument();
  });
});
