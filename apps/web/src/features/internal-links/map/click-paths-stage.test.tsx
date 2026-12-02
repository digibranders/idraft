import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import { ClickPathsStage } from './click-paths-stage';
import type { MapGraph, MapNode } from '@/lib/internal-links/map-graph';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const page = (id: string, path: string, linksIn: number): MapNode => ({
  id,
  path,
  title: '',
  tierId: null,
  tierPosition: null,
  linksIn,
  linksOut: 0,
  degree: 0,
  sitewideFrom: 0,
  name: path === '/' ? '' : (path.split('/').filter(Boolean).at(-1) ?? ''),
  section: 'top',
});

const NODES = [
  page('h', '/', 9),
  page('a', '/pricing', 5),
  page('b', '/blog', 3),
  page('c', '/pricing/teams', 2),
  page('x', '/orphan', 0),
];
const GRAPH: MapGraph = {
  nodes: NODES,
  edges: [
    { from: 'h', to: 'a', links: 1 },
    { from: 'h', to: 'b', links: 1 },
    { from: 'a', to: 'c', links: 1 },
    { from: 'b', to: 'c', links: 1 },
  ],
  byId: new Map(NODES.map((node) => [node.id, node])),
  pagesTotal: 5,
  truncated: false,
  homeId: 'h',
};

function Stage({ start = null, graph = GRAPH }: { start?: string | null; graph?: MapGraph }): ReactElement {
  const [selected, setSelected] = useState<string | null>(start);
  return (
    <>
      <ClickPathsStage
        graph={graph}
        selected={selected}
        colourOf={() => ({ kind: 'palette', index: 0 })}
        legend={[{ key: 't1', label: 'T1 Money pages', colour: { kind: 'palette', index: 0 } }]}
        panelOpen={false}
        label="Click paths"
        onSelect={setSelected}
      />
      <output aria-label="selected">{selected ?? ''}</output>
      {['a', 'c'].map((id) => (
        <button key={id} type="button" onClick={() => setSelected(id)}>
          {`choose ${id}`}
        </button>
      ))}
    </>
  );
}

describe('Click paths', () => {
  it('starts at the home page and lists the pages it links to, the most linked first', () => {
    renderWithProviders(<Stage />);
    const start = screen.getByRole('list', { name: 'Start' });
    expect(within(start).getByRole('button', { name: /^Home page, \/, 9 links in/ })).toBeInTheDocument();
    const first = screen.getByRole('list', { name: 'Click 1' });
    expect(
      within(first)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')?.split(',')[0]),
    ).toEqual(['pricing', 'blog']);
    expect(screen.getByText(/Pick a page to see where its links lead/)).toBeInTheDocument();
  });

  it('extends the path with the page that was clicked and shows its links in the next row', async () => {
    renderWithProviders(<Stage />);
    await userEvent.click(screen.getByRole('button', { name: /^pricing, \/pricing, 5 links in/ }));

    expect(screen.getByRole('status', { name: 'selected' })).toHaveTextContent('a');
    expect(
      within(screen.getByRole('list', { name: 'Click 1' })).getByRole('button', { name: /pricing/ }),
    ).toHaveAttribute('aria-current', 'step');
    expect(within(screen.getByRole('list', { name: 'Click 2' })).getAllByRole('button')).toHaveLength(1);
  });

  it('opens a page chosen elsewhere with the fewest clicks that lead to it', () => {
    renderWithProviders(<Stage start="c" />);
    expect(screen.getByRole('list', { name: 'Click 2' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Click 2' })).getByRole('button', { name: /teams/ }),
    ).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText(/has no links to other pages/)).toBeInTheDocument();
  });

  it('gives a page chosen elsewhere the fewest clicks, not the path clicked before', async () => {
    renderWithProviders(<Stage />);
    await userEvent.click(screen.getByRole('button', { name: /^blog, \/blog/ }));
    await userEvent.click(within(screen.getByRole('list', { name: 'Click 2' })).getByRole('button'));
    expect(
      within(screen.getByRole('list', { name: 'Click 1' })).getByRole('button', { name: /^blog/ }),
    ).toHaveAttribute('aria-current', 'step');

    await userEvent.click(screen.getByRole('button', { name: 'choose a' }));
    await userEvent.click(screen.getByRole('button', { name: 'choose c' }));

    expect(
      within(screen.getByRole('list', { name: 'Click 1' })).getByRole('button', { name: /^pricing/ }),
    ).toHaveAttribute('aria-current', 'step');
  });

  it('shows the trail of pages clicked and counts the clicks and links out', async () => {
    renderWithProviders(<Stage start="c" />);
    const trail = screen.getByRole('navigation', { name: /pages clicked/i });
    expect(
      within(trail)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Home page', 'pricing', 'teams']);
    expect(within(trail).getByText('2 clicks from home, 0 links out')).toBeInTheDocument();

    await userEvent.click(within(trail).getByRole('button', { name: 'pricing' }));
    expect(screen.getByRole('status', { name: 'selected' })).toHaveTextContent('a');
  });

  it('lays the rows out across and moves the view with the zoom buttons', async () => {
    renderWithProviders(<Stage />);
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: /^125%/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Lay the rows out across' }));
    expect(screen.getByRole('button', { name: 'Lay the rows out downwards' })).toBeInTheDocument();
  });

  it('walks the ladder with the arrow keys', async () => {
    renderWithProviders(<Stage />);
    screen.getByRole('button', { name: /^pricing, / }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: /^blog, / })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(within(screen.getByRole('list', { name: 'Start' })).getByRole('button')).toHaveFocus();
  });

  it('says so when no chain of links leads to the page chosen', () => {
    renderWithProviders(<Stage start="x" />);
    expect(screen.getByText(/No chain of page links leads here/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Click 2' })).toBeNull();
  });

  it('says there is no start when the crawl has no home page', () => {
    renderWithProviders(<Stage graph={{ ...GRAPH, homeId: null }} />);
    expect(screen.getByText('No start page')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    renderWithProviders(<Stage start="a" />);
    expect(await axe(document.body)).toHaveNoViolations();
  });
});
