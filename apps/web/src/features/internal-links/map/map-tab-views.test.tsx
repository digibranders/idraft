import { act, screen, waitFor, within } from '@testing-library/react';
import { useImperativeHandle, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LinkGraphCanvasHandle, LinkGraphCanvasProps } from '@/components/app/link-map/link-graph-canvas';
import type { LinkMapCanvasProps } from '@/components/app/link-map/link-map-canvas';
import { FOLDER, UNREACHED } from '@/lib/internal-links/graph-tree';
import { GRAPH_DEFAULTS, keepGraphSettings } from '@/lib/internal-links/graph-view';
import { axe } from '@/test/axe';
import { EVENTUS_LINKS, internalLinksAs } from '@/test/internal-links-harness';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/seo/internal-links',
  useSearchParams: () => new URLSearchParams(),
}));

// The canvases are their own modules with their own tests: here each is a stand-in that shows what the tab hands it
const graph = vi.hoisted(() => ({
  props: null as unknown,
  handle: { zoomBy: vi.fn(), fit: vi.fn(), frame: vi.fn(), save: vi.fn(), screenOf: vi.fn() },
}));
vi.mock('@/components/app/link-map/link-graph-canvas', () => ({
  forgetGraphPlaces: vi.fn(),
  LinkGraphCanvas: (props: LinkGraphCanvasProps): ReactElement => {
    graph.props = props;
    useImperativeHandle(props.ref, () => graph.handle as LinkGraphCanvasHandle, []);
    return <div role="img" aria-label={props.label} data-layout={props.layout} />;
  },
}));
vi.mock('@/components/app/link-map/link-map-canvas', () => ({
  LinkMapCanvas: (props: LinkMapCanvasProps): ReactElement => (
    <div role="img" aria-label={props.label} data-layout="hubs" />
  ),
}));
const current = (): LinkGraphCanvasProps => {
  if (graph.props === null) throw new Error('the graph was not drawn');
  return graph.props as LinkGraphCanvasProps;
};

beforeEach(() => {
  graph.props = null;
  for (const spy of Object.values(graph.handle)) spy.mockClear();
  keepGraphSettings(GRAPH_DEFAULTS);
  stubWideScreen();
});
afterEach(() => restoreWideScreen());

const open = (query = '?tab=map', urls?: string[]): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(internalLinksAs('editor', EVENTUS_LINKS), {
    searchParams: query,
    onUrlUpdate: ({ queryString }) => urls?.push(queryString),
  });
const drawn = (): Promise<HTMLElement> => screen.findByRole('img', { name: /^Map of internal links\./ });

describe('the views of the Link map', () => {
  it('opens as a diagram of the addresses, with a node for a part of an address that is no page', async () => {
    const { container } = open();

    expect(await drawn()).toHaveAttribute('data-layout', 'diagram');
    expect(current().treeKey).toBe('address');
    expect(current().shown.roots).toEqual(['1']);
    expect(current().shown.ids).toContain(`${FOLDER}/cybersecurity`);
    expect(current().tree.parent.get('5')).toBe('4');
    expect(screen.getByRole('button', { name: 'View, Diagram' })).toBeInTheDocument();
    expect(screen.getByText('15 of 15 pages')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'What the colours stand for' })).getByText('Section, not a page'),
    ).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('switches the view through the address, and keeps the Hubs view', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await drawn();

    await user.click(screen.getByRole('button', { name: 'View, Diagram' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Tree' }));
    await waitFor(() => expect(urls.at(-1)).toContain('mv=tree'));
    await waitFor(() => expect(current().layout).toBe('tree'));

    await user.click(screen.getByRole('button', { name: 'View, Tree' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Hubs' }));
    await waitFor(() => expect(urls.at(-1)).toContain('mv=hubs'));
    await waitFor(async () => expect(await drawn()).toHaveAttribute('data-layout', 'hubs'));
    // What the lines of a tree follow means nothing in the Hubs view
    expect(screen.queryByRole('radiogroup', { name: 'What the lines follow' })).not.toBeInTheDocument();
  });

  it('opens Click paths from the View menu: a ladder from the home page, with no canvas, no tree switch and no highlight', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await drawn();

    await user.click(screen.getByRole('button', { name: 'View, Diagram' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Click paths' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mv=paths'));
    expect(await screen.findByRole('list', { name: 'Start' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Click 1' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Map of internal links\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'By link path' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Highlight/ })).not.toBeInTheDocument();
  });

  it('opens a page chosen in the ladder in the panel', async () => {
    const { user } = open('?tab=map&mv=paths');
    const first = await screen.findByRole('list', { name: 'Click 1' });

    await user.click(within(first).getAllByRole('button')[0] as HTMLElement);

    expect(await screen.findByRole('complementary', { name: 'Selected page' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Click 2' })).toBeInTheDocument();
  });

  it('lets the selected page of the ladder go on Escape', async () => {
    const { user } = open('?tab=map&mv=paths');
    const first = await screen.findByRole('list', { name: 'Click 1' });
    await user.click(within(first).getAllByRole('button')[0] as HTMLElement);
    expect(await screen.findByRole('complementary', { name: 'Selected page' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Selected page' })).not.toBeInTheDocument());
  });

  it('hangs the pages by the links from the home page when asked, with the rest not reached', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await drawn();

    await user.click(screen.getByRole('radio', { name: 'By link path' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mt=links'));
    await waitFor(() => expect(current().treeKey).toBe('links'));
    expect(current().tree.parent.get('2')).toBe('1');
    expect(current().tree.parent.get('15')).toBe(UNREACHED);
    expect(
      within(screen.getByRole('list', { name: 'What the colours stand for' })).getByText(
        'Not reached from the home page',
      ),
    ).toBeVisible();
  });

  it('folds a branch on a double-click and unfolds it on the next', async () => {
    open();
    await drawn();
    expect(current().shown.ids).toContain('5');

    act(() => current().onFold('4'));
    expect(current().shown.ids).not.toContain('5');
    expect(current().shown.hidden.get('4')).toBe(3);
    expect(screen.getByText('12 of 15 pages')).toBeInTheDocument();
    expect(screen.getByText('Folded')).toBeVisible();

    act(() => current().onFold('4'));
    expect(current().shown.ids).toContain('5');
    expect(screen.queryByText('Folded')).not.toBeInTheDocument();
  });

  it('shows one branch alone from the menu of a page, and Escape brings the whole site back', async () => {
    const { user } = open();
    await drawn();

    act(() => current().onMenu({ id: '4', x: 40, y: 40 }));
    await user.click(await screen.findByRole('menuitem', { name: 'Show this branch alone' }));

    await waitFor(() => expect(current().shown.roots).toEqual(['4']));
    expect(current().shown.ids).toEqual(['4', '5', '6', '7']);
    const crumb = screen.getByRole('group', { name: 'Branch in view' });
    expect(crumb).toHaveTextContent('/blog');
    expect(within(crumb).getByRole('button', { name: 'Back' })).toBeEnabled();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(current().shown.roots).toEqual(['1']));
    // The branch stays one step forward
    expect(
      within(screen.getByRole('group', { name: 'Branch in view' })).getByRole('button', { name: 'Back' }),
    ).toBeEnabled();
  });

  it('lights the links into a page from its menu and says how many pages they come from', async () => {
    const { user } = open();
    await drawn();

    act(() => current().onMenu({ id: '2', x: 40, y: 40 }));
    await user.click(await screen.findByRole('menuitem', { name: 'Show links in' }));

    expect(await screen.findByText('Links into /managed-soc-service: 4 pages')).toBeVisible();
    expect(current().light?.pairs).toHaveLength(4);
    expect(current().light?.lit.has('2')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Show every page again' }));
    await waitFor(() => expect(current().light).toBeNull());
  });

  it('offers a section its branch, not the actions of a page', async () => {
    open();
    await drawn();

    act(() => current().onMenu({ id: `${FOLDER}/cybersecurity`, x: 40, y: 40 }));

    expect(await screen.findByRole('menuitem', { name: 'Fold this branch' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Show links into this branch' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Page details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Show links in' })).not.toBeInTheDocument();
  });

  it('opens the panel of a selected page, brings a folded page into view, and finds a path in the Hubs view', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await drawn();
    act(() => current().onFold('4'));
    expect(current().shown.ids).not.toContain('5');

    act(() => current().onSelect('5'));

    const card = await screen.findByRole('complementary', { name: 'Selected page' });
    await waitFor(() => expect(current().shown.ids).toContain('5'));
    expect(current().focus.selected).toBe('5');

    await user.click(within(card).getByRole('button', { name: 'Find a path to...' }));
    await waitFor(() => expect(urls.at(-1)).toContain('mfrom=5'));
    expect(urls.at(-1)).toContain('mv=hubs');
  });

  it('keeps the picture when a page in view is selected, and lets a fold win over a page brought into view', async () => {
    open();
    await drawn();
    const picture = current().shown;

    act(() => current().onSelect('5'));
    await screen.findByRole('complementary', { name: 'Selected page' });
    // A selection is no new picture: the canvas keeps its dots, its view and what the pointer holds
    expect(current().shown).toBe(picture);

    act(() => current().onFold('4'));
    expect(current().shown.ids).not.toContain('5');
    act(() => current().onFold('4'));
    expect(current().shown.ids).toContain('5');
  });

  it('shows a branch alone while a page outside it is selected, and lets that page go', async () => {
    const { user } = open();
    await drawn();
    act(() => current().onSelect('2'));
    await screen.findByRole('complementary', { name: 'Selected page' });

    act(() => current().onMenu({ id: '4', x: 40, y: 40 }));
    await user.click(await screen.findByRole('menuitem', { name: 'Show this branch alone' }));

    await waitFor(() => expect(current().shown.roots).toEqual(['4']));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Selected page' })).not.toBeInTheDocument());
  });

  it('keeps the drawing settings in one popover, and Reset brings them back', async () => {
    const { user } = open();
    await drawn();
    expect(current().colourBy).toBe('group');

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    // The canvas follows the theme of the app: Settings has no switch for it
    expect(screen.queryByRole('combobox', { name: 'Canvas' })).not.toBeInTheDocument();
    // The popover is named and every control in it is: it lives outside the tab, at the end of the page
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(await axe(document.body)).toHaveNoViolations();
    await user.click(await screen.findByRole('combobox', { name: 'Colour by' }));
    await user.click(await screen.findByRole('option', { name: 'Level' }));
    await waitFor(() => expect(current().colourBy).toBe('depth'));
    expect(screen.getByText('Paler: further from the home page')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Keep a page where I drop it' }));
    await waitFor(() => expect(current().options.fix).toBe(true));
    await user.type(screen.getByRole('textbox', { name: 'Ring the addresses that match a pattern' }), '(');
    expect(await screen.findByText('This pattern cannot be read.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(current().colourBy).toBe('group'));
    expect(current().options.fix).toBe(false);
    expect(current().options.match).toBe('');
  });

  it('draws 3D and the foot zooms, fits and saves the picture', async () => {
    const { user } = open('?tab=map&mv=3d');
    expect(await drawn()).toHaveAttribute('data-layout', '3d');

    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: 'Fit everything' }));
    await user.click(screen.getByRole('button', { name: 'Save as an image' }));

    expect(graph.handle.zoomBy).toHaveBeenCalledWith(1.4);
    expect(graph.handle.fit).toHaveBeenCalledTimes(1);
    expect(graph.handle.save).toHaveBeenCalledWith('link-map-address-3d.png');
  });

  it('folds the strip on the foot away and brings it back', async () => {
    const { user } = open('?tab=map&mv=3d');
    await drawn();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide the zoom, legend and count' }));
    expect(screen.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();
    expect(screen.queryByText('15 of 15 pages')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show the zoom, legend and count' }));
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
  });

  it('shows the problem chips on the whole map', async () => {
    open('?tab=map&mv=3d');
    await drawn();
    expect(screen.getByRole('group', { name: 'Find pages with a problem' })).toBeInTheDocument();
  });

  it('hides the problem chips while a page is in focus', async () => {
    open('?tab=map&mv=3d&mpage=4');
    await drawn();
    expect(screen.queryByRole('group', { name: 'Find pages with a problem' })).not.toBeInTheDocument();
  });

  it('keeps the problem chips while a problem is lit, they are its switch', async () => {
    open('?tab=map&mv=3d&mpage=4&mhl=deadEnd');
    await drawn();
    expect(screen.getByRole('group', { name: 'Find pages with a problem' })).toBeInTheDocument();
  });

  it('explains a tree view in its key', async () => {
    const { user } = open();
    await drawn();
    await user.click(screen.getByRole('button', { name: 'Reading the map' }));

    const key = await screen.findByRole('region', { name: 'Reading the map' });
    for (const word of ['By address', 'By link path', 'Right-click', 'Double-click', 'Keyboard']) {
      expect(within(key).getByText(word)).toBeInTheDocument();
    }
    expect(within(key).queryByText('Glowing band')).not.toBeInTheDocument();
  });
});
