import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MapLensPanel, MapPagePanel, type MapPagePanelProps, type PageRow } from './map-panel';
import { MapProblems } from './map-problems';
import type { MapNode } from '@/lib/internal-links/map-graph';
import type { MapLens } from '@/lib/internal-links/map-focus';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const node: MapNode = {
  id: '1',
  path: '/soc',
  title: 'Managed SOC',
  tierId: 't1',
  tierPosition: 1,
  linksIn: 3,
  linksOut: 2,
  degree: 5,
  sitewideFrom: 0,
  name: 'soc',
  section: '/soc',
};
const rows = (prefix: string, count: number): PageRow[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`,
    path: `/${prefix}/page-${i}`,
    colour: { kind: 'palette', index: 0 },
  }));

function panel(overrides: Partial<MapPagePanelProps> = {}): MapPagePanelProps {
  return {
    node,
    host: 'example.com',
    tier: 'T1 Money pages',
    colour: { kind: 'palette', index: 0 },
    from: rows('a', 3),
    to: rows('b', 2),
    fromTotal: 3,
    toTotal: 2,
    focusList: null,
    onClose: vi.fn(),
    onDetails: vi.fn(),
    onJourney: vi.fn(),
    onFindPath: vi.fn(),
    onPick: vi.fn(),
    ...overrides,
  };
}

describe('MapPagePanel', () => {
  it('names the page, its tier and the three ways on, and lists who links to it and whom it links to', async () => {
    const props = panel({ facts: { depth: 2, rank: null, citations: null } });
    renderWithProviders(<MapPagePanel {...props} />);
    const aside = screen.getByRole('complementary', { name: 'Selected page' });

    expect(aside).toHaveTextContent('/soc');
    expect(aside).toHaveTextContent('T1 Money pages');
    expect(aside).toHaveTextContent('Clicks from the home page');
    expect(aside).not.toHaveTextContent('Best rank');
    expect(within(aside).getByRole('list', { name: 'Linked from (3)' })).toBeInTheDocument();
    expect(within(aside).getByRole('list', { name: 'Links to (2)' })).toBeInTheDocument();

    await userEvent.click(within(aside).getByRole('button', { name: 'Page details' }));
    await userEvent.click(within(aside).getByRole('button', { name: 'Open in Journey' }));
    await userEvent.click(within(aside).getByRole('button', { name: 'Find a path to...' }));
    await userEvent.click(within(aside).getByRole('button', { name: 'Close the card' }));
    expect(props.onDetails).toHaveBeenCalledTimes(1);
    expect(props.onJourney).toHaveBeenCalledTimes(1);
    expect(props.onFindPath).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(within(aside).getByRole('button', { name: 'Centre the map on /b/page-1' }));
    expect(props.onPick).toHaveBeenCalledWith('b1');
  });

  it('links to the live page in a new tab, and has no link when the site is not known', () => {
    const { unmount } = renderWithProviders(<MapPagePanel {...panel()} />);
    const visit = screen.getByRole('link', { name: 'Visit /soc in a new tab' });
    expect(visit).toHaveAttribute('href', 'https://example.com/soc');
    expect(visit).toHaveAttribute('target', '_blank');
    unmount();
    renderWithProviders(<MapPagePanel {...panel({ host: '' })} />);
    expect(screen.queryByRole('link', { name: /Visit/ })).toBeNull();
  });

  it('gives a list of more than twelve a filter box that narrows it and counts the match', async () => {
    renderWithProviders(<MapPagePanel {...panel({ from: rows('a', 20), fromTotal: 20, to: rows('b', 2) })} />);

    const box = screen.getByRole('searchbox', { name: /Filter Linked from/ });
    expect(box).toHaveAttribute('placeholder', 'Filter 20 pages');
    expect(screen.getAllByRole('searchbox')).toHaveLength(1);
    await userEvent.type(box, 'page-1');
    // page-1 and page-10 to page-19
    expect(screen.getByText('Linked from (11 of 20)')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Linked from (20)' })).getAllByRole('button')).toHaveLength(11);
  });

  it('takes the keys in the list a chip under a column asked for', () => {
    const { rerender } = renderWithProviders(<MapPagePanel {...panel({ from: rows('a', 20), fromTotal: 20 })} />);
    rerender(
      <MapPagePanel {...panel({ from: rows('a', 20), fromTotal: 20, focusList: { side: 'left', asked: 1 } })} />,
    );
    expect(screen.getByRole('searchbox', { name: /Filter Linked from/ })).toHaveFocus();
  });

  it('does not take the keys for a request made before the list appeared', () => {
    renderWithProviders(
      <MapPagePanel {...panel({ from: rows('a', 20), fromTotal: 20, focusList: { side: 'left', asked: 3 } })} />,
    );
    expect(screen.getByRole('searchbox', { name: /Filter Linked from/ })).not.toHaveFocus();
  });

  it('counts the pages of groups switched off in its headings', () => {
    renderWithProviders(<MapPagePanel {...panel({ from: rows('a', 2), fromTotal: 5 })} />);
    expect(screen.getByText('Linked from (5)')).toBeInTheDocument();
  });

  it('says so for a page with no link in or out, and shows no list', async () => {
    const lonely: MapNode = { ...node, degree: 0, linksIn: 0, linksOut: 0 };
    const { container } = renderWithProviders(<MapPagePanel {...panel({ node: lonely, from: [], to: [] })} />);

    expect(screen.getByText('No page links to this one, and it links to no page.')).toBeInTheDocument();
    expect(screen.queryByText(/^Linked from/)).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a None line for an empty list', () => {
    renderWithProviders(<MapPagePanel {...panel({ from: [] })} />);
    expect(screen.getByText('None')).toBeInTheDocument();
  });
});

describe('MapLensPanel', () => {
  it('lists the pages of a problem and lets the highlight go', async () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    renderWithProviders(
      <MapLensPanel title="Dead ends" rows={rows('d', 2)} total={2} onClose={onClose} onPick={onPick} />,
    );

    expect(screen.getByText('2 pages on this map. Choose one to see its links.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Centre the map on /d/page-0' }));
    expect(onPick).toHaveBeenCalledWith('d0');
    await userEvent.click(screen.getByRole('button', { name: 'Show every page again' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('MapProblems', () => {
  const counts = new Map<MapLens, number>([
    ['isolated', 55],
    ['deadEnd', 0],
    ['starved', 12],
    ['noIn', 67],
  ]);

  it('shows a switch per problem that has pages, with its count, in order', async () => {
    const onToggle = vi.fn();
    renderWithProviders(<MapProblems counts={counts} lens="starved" onToggle={onToggle} />);
    const buttons = within(screen.getByRole('group', { name: 'Find pages with a problem' })).getAllByRole('button');

    expect(buttons.map((button) => button.textContent)).toEqual([
      '55no link in or out',
      '12money pages with few links in',
      '67no links in',
    ]);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    await userEvent.click(buttons[0] as HTMLElement);
    expect(onToggle).toHaveBeenCalledWith('isolated');
  });

  it('shows nothing when no page has a problem', () => {
    renderWithProviders(<MapProblems counts={new Map()} lens="none" onToggle={vi.fn()} />);
    expect(screen.queryByRole('group', { name: 'Find pages with a problem' })).not.toBeInTheDocument();
  });
});
