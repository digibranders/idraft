import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { MapHint, resetMapHint } from './map-hint';
import { MapHelp } from './map-help';
import { renderWithProviders } from '@/test/render';

describe('MapHint', () => {
  beforeEach(() => {
    resetMapHint();
  });

  it('says what to do first, once', () => {
    const first = renderWithProviders(<MapHint dismissed={false} />);
    expect(screen.getByRole('note')).toBeInTheDocument();
    first.unmount();
    renderWithProviders(<MapHint dismissed={false} />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('goes on the first press on the canvas', () => {
    renderWithProviders(<MapHint dismissed />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('stays out of the way while the panel is open, so it never runs under it', () => {
    renderWithProviders(<MapHint dismissed={false} panelOpen />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});

describe('MapHelp', () => {
  it('lists every mark of the map, without a height cap that would hide some', () => {
    const { container } = renderWithProviders(<MapHelp id="key" />);
    expect(container.querySelectorAll('dt')).toHaveLength(15);
    // The 400 pixel cap of the popover scroll area is what cut the key short
    expect(container.querySelector('.max-h-100')).toBeNull();
  });
});
