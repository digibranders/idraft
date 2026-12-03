import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useImperativeHandle, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetMapHint } from './map-hint';
import { findDrawerTitle } from '@/components/app/inspector/drawer-title';
import type { LinkMapCanvasHandle, LinkMapCanvasProps } from '@/components/app/link-map/link-map-canvas';
import { setLinksScenario } from '@/mocks/internal-links-world';
import { linkGraphFixture } from '@/mocks/fixtures/link-graph';
import { mswPath } from '@/mocks/respond';
import { axe } from '@/test/axe';
import { EVENTUS_LINKS, internalLinksAs } from '@/test/internal-links-harness';
import { server } from '@/test/msw';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/seo/internal-links',
  useSearchParams: () => new URLSearchParams(),
}));

// The canvas is its own module with its own tests: here it is a stand-in that shows what the tab hands it
const canvas = vi.hoisted(() => ({
  props: null as unknown,
  handle: { zoomBy: vi.fn(), fit: vi.fn(), save: vi.fn(), frame: vi.fn(), screenOf: vi.fn() },
}));
vi.mock('@/components/app/link-map/link-map-canvas', () => ({
  LinkMapCanvas: (props: LinkMapCanvasProps): ReactElement => {
    canvas.props = props;
    useImperativeHandle(props.ref, () => canvas.handle as LinkMapCanvasHandle, []);
    return <div role="img" aria-label={props.label} />;
  },
}));
const current = (): LinkMapCanvasProps => {
  if (canvas.props === null) throw new Error('the canvas was not drawn');
  return canvas.props as LinkMapCanvasProps;
};
/** The pages the tab hands the canvas, by id. */
const drawn = (): string[] => current().nodes.map((node) => node.id);

const GRAPH = mswPath('/api/v1/workspaces/{workspace_id}/projects/{project_id}/internal-links/graph');

beforeEach(() => {
  canvas.props = null;
  resetMapHint();
  canvas.handle.zoomBy.mockClear();
  canvas.handle.fit.mockClear();
  canvas.handle.frame.mockClear();
  stubWideScreen();
});
afterEach(() => restoreWideScreen());

// These are the tests of the Hubs view: an address that names no view opens it here (the tree views have their own
// tests in `map-tab-views.test.tsx`)
const open = (query = '?tab=map', urls?: string[]): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(internalLinksAs('editor', EVENTUS_LINKS), {
    searchParams: query.includes('mv=') ? query : `${query}&mv=hubs`,
    onUrlUpdate: ({ queryString }) => urls?.push(queryString),
  });
const map = (): Promise<HTMLElement> => screen.findByRole('region', { name: 'Link map' });
const FOUND = /^Map of internal links\./;

describe('the Link map tab', () => {
  it('shows the summary of the crawl, a legend button for each tier it has and the canvas', async () => {
    open();

    const canvasNode = await screen.findByRole('img', { name: FOUND });
    expect(canvasNode).toHaveAccessibleName(/15 pages and 13 editorial links\./);
    const region = await map();
    // The long sentence is the label of the canvas; the count line is the tooltip of the search box
    expect(canvasNode).toHaveAccessibleName(/11 pages hang together in the largest group\./);
    expect(canvasNode).toHaveAccessibleName(/4 pages have no editorial link in or out: the hollow dots\./);
    await userEvent.hover(within(region).getByRole('combobox', { name: 'Find a page on the map' }));
    expect(await screen.findByText(/15 pages, 13 editorial links, 4 with no link/)).toBeInTheDocument();
    const legend = within(region).getByRole('group', { name: 'Tiers shown' });
    const buttons = within(legend).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^T1 .*3$/),
      expect.stringMatching(/^T2 .*3$/),
      expect.stringMatching(/^T3 .*7$/),
      expect.stringMatching(/^T4 .*1$/),
      expect.stringMatching(/^Untiered.*1$/),
    ]);
  });

  it('draws every page of the crawl', async () => {
    open();
    await screen.findByRole('img', { name: FOUND });

    expect(drawn()).toHaveLength(15);
  });

  it('asks for the auto-generated links when Links is changed, and writes it to the address', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('combobox', { name: 'Links' }));
    await user.click(await screen.findByRole('option', { name: 'Editorial and auto-generated' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mauto=1'));
    expect(
      await screen.findByRole('img', { name: /15 pages and 15 editorial or auto-generated links\./ }),
    ).toBeInTheDocument();
  });

  it('counts the pages a search lights and zooms to them on Enter', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mq=case-study', urls);
    await screen.findByRole('img', { name: FOUND });

    expect(await screen.findByText('2 of 15 pages')).toBeInTheDocument();

    const box = screen.getByRole('combobox', { name: 'Find a page on the map' });
    await user.clear(box);
    await user.type(box, 'siem');
    await waitFor(() => expect(urls.at(-1)).toMatch(/mq=siem/));
    expect(urls.at(-1)).not.toContain('mpage');
    expect(await screen.findByText('1 of 15 pages')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(canvas.handle.frame).toHaveBeenCalledWith(['10']);
    // The one page found is selected too, and the box keeps focus
    await waitFor(() => expect(urls.at(-1)).toContain('mpage=10'));
    expect(box).toHaveFocus();
  });

  it('opens the card of the selected page with its links by direction', async () => {
    open('?tab=map&mpage=8');

    const card = await screen.findByRole('complementary', { name: 'Selected page' });
    expect(card).toHaveTextContent('/india/bfsi/case-study/digital-bank');
    expect(card).toHaveTextContent('Digital bank case study');
    expect(card).toHaveTextContent('Linked from (0)');
    expect(card).toHaveTextContent('Links to (3)');
  });

  it('says so on the card of a page with no link in or out, and still draws it where it stands', async () => {
    open('?tab=map&mpage=12');

    const card = await screen.findByRole('complementary', { name: 'Selected page' });
    expect(card).toHaveTextContent('No page links to this one, and it links to no page.');
    expect(current().focus.selected).toBe('12');
    expect(current().focus.sources.size + current().focus.targets.size).toBe(0);
  });

  it('adds what the page read gives to the card, only where it has a figure', async () => {
    const DETAIL = mswPath('/api/v1/workspaces/{workspace_id}/projects/{project_id}/internal-links/pages/{url_id}');
    server.use(
      http.get(DETAIL, () =>
        HttpResponse.json({
          data: {
            page: { url_id: '8', click_depth: 3 },
            extras: {
              keywords: [
                { keyword: 'digital bank soc', rank: 7, volume: 10 },
                { keyword: 'bank soc', rank: 4, volume: 20 },
                { keyword: 'never checked', rank: null, volume: 5 },
              ],
              citations: { total: 0, citations_as_of: null },
            },
          },
        }),
      ),
    );
    open('?tab=map&mpage=8');

    const card = await screen.findByRole('complementary', { name: 'Selected page' });
    await waitFor(() => expect(card).toHaveTextContent('Clicks from the home page'));
    expect(card).toHaveTextContent('Best rank');
    expect(card).toHaveTextContent('4');
    // No AI answer was collected: no citations figure, never a zero
    expect(card).not.toHaveTextContent('Citations');
  });

  it('sizes the dots by the Most links in highlight and writes it to the address', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    expect(current().weights ?? null).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Highlight, Nothing' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Most links in' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mhl=topIn'));
    // The managed SOC service has the most links in: it is drawn bigger than a page nothing links to
    expect(current().weights?.get('2')).toBeGreaterThan(1);
    expect(current().weights?.get('12')).toBeLessThan(1);
    // T1 pages carry a ring while this highlight is on
    expect(current().rings?.has('2')).toBe(true);
  });

  it('starts a path from the card, takes the second page from a click, and shows its clicks and pages', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mpage=8', urls);
    const card = await screen.findByRole('complementary', { name: 'Selected page' });

    await user.click(within(card).getByRole('button', { name: 'Find a path to...' }));
    await waitFor(() => expect(urls.at(-1)).toContain('mfrom=8'));
    expect(await screen.findByRole('complementary', { name: 'Path between two pages' })).toHaveTextContent(
      'Click the second page',
    );
    expect(current().route).toEqual(['8']);

    act(() => current().onSelect('3'));
    await waitFor(() => expect(urls.at(-1)).toContain('mto=3'));
    const path = await screen.findByRole('complementary', { name: 'Path between two pages' });
    expect(path).toHaveTextContent('2 clicks from /india/bfsi/case-study/digital-bank to /incident-response.');
    expect(path).toHaveTextContent('/cybersecurity/soc/siem');
    expect(current().route).toEqual(['8', '10', '3']);
  });

  it('says so when no run of links leads to the second page, and ends the path on Escape or Clear path', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mfrom=3&mto=1', urls);

    const path = await screen.findByRole('complementary', { name: 'Path between two pages' });
    expect(path).toHaveTextContent('No path: no run of editorial links leads from /incident-response to /.');

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Path between two pages' })).not.toBeInTheDocument(),
    );
    expect(urls.at(-1) ?? '').not.toContain('mfrom');
  });

  it('treats a path whose first page is not on the map as no path: a click selects', async () => {
    const urls: string[] = [];
    open('?tab=map&mfrom=999', urls);
    await screen.findByRole('img', { name: FOUND });
    expect(screen.queryByRole('complementary', { name: 'Path between two pages' })).not.toBeInTheDocument();

    act(() => current().onSelect('8'));
    await waitFor(() => expect(urls.at(-1)).toContain('mpage=8'));
  });

  it('marks the changes since the last crawl only while Changes is on', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    expect(current().added?.size ?? 0).toBe(0);
    expect(current().lost?.length ?? 0).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('switch', { name: 'Changes' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mch=1'));
    expect(await screen.findByText(/Ring: added since the last crawl|no earlier crawl/)).toBeInTheDocument();
  });

  it('opens the inspector and the Journey from the card', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mpage=8', urls);
    const card = await screen.findByRole('complementary', { name: 'Selected page' });

    await user.click(within(card).getByRole('button', { name: 'Page details' }));
    await waitFor(() => expect(urls.at(-1)).toMatch(/inspect=page(:|%3A)8/));
  });

  it('opens the Journey on the page from the card', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mpage=8', urls);
    const card = await screen.findByRole('complementary', { name: 'Selected page' });

    await user.click(within(card).getByRole('button', { name: 'Open in Journey' }));
    await waitFor(() => expect(urls.at(-1)).toContain('tab=journey'));
    expect(urls.at(-1)).toContain('focus=8');
  });

  it('lets go of the selected page on a click on the background and on a second click', async () => {
    const urls: string[] = [];
    open('?tab=map&mpage=8', urls);
    await screen.findByRole('complementary', { name: 'Selected page' });

    // The canvas decides what a click on a page or the background means; the tab writes the page to the address
    act(() => current().onSelect(null));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Selected page' })).not.toBeInTheDocument());

    act(() => current().onSelect('8'));
    expect(await screen.findByRole('complementary', { name: 'Selected page' })).toBeInTheDocument();
    expect(urls.at(-1)).toContain('mpage=8');
  });

  it('takes a tier off the map when its legend button is switched off', async () => {
    const { user } = open('?tab=map');
    await screen.findByRole('img', { name: FOUND });
    const t3 = screen.getByRole('button', { name: /^T3/ });

    await user.click(t3);

    expect(t3).toHaveAttribute('aria-pressed', 'false');
    expect(drawn()).toHaveLength(8);
    expect(drawn()).not.toContain('10');
    await user.click(t3);
    expect(drawn()).toHaveLength(15);
  });

  it('keeps the legend off the foot while a page panel is open', async () => {
    open('?tab=map&mpage=10');
    await screen.findByRole('complementary', { name: 'Selected page' });
    expect(screen.queryByRole('group', { name: 'Tiers shown' })).not.toBeInTheDocument();
    expect(current().panelRoom).toBe(320);
  });

  it('keeps the view controls apart from the address: zoom, fit and the help', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });

    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.click(screen.getByRole('button', { name: 'Zoom out' }));
    await user.click(screen.getByRole('button', { name: 'Fit everything' }));
    await user.click(screen.getByRole('button', { name: 'Save as an image' }));
    expect(canvas.handle.save).toHaveBeenCalledWith(expect.stringMatching(/\.png$/));
    expect(canvas.handle.zoomBy).toHaveBeenCalledWith(1.4);
    expect(canvas.handle.zoomBy).toHaveBeenCalledWith(1 / 1.4);
    expect(canvas.handle.fit).toHaveBeenCalledTimes(1);
    expect(urls.some((url) => url.includes('mgl'))).toBe(false);

    const help = screen.getByRole('button', { name: 'Reading the map' });
    expect(help).toHaveAttribute('aria-expanded', 'false');
    await user.click(help);
    expect(await screen.findByRole('region', { name: 'Reading the map' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Reading the map' })).not.toBeInTheDocument());
  });

  it('turns the group lines on and off through the address', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    // The dashed lines are part of the picture: on unless the address says otherwise
    expect(current().spokes).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('switch', { name: 'Group lines' }));

    await waitFor(() => expect(urls.at(-1)).toContain('mgl=0'));
    await waitFor(() => expect(current().spokes).toBe(false));
  });

  it('says when the map is cut to the most linked pages', async () => {
    server.use(
      http.get(GRAPH, () =>
        HttpResponse.json({
          data: {
            ...linkGraphFixture('11111111-1111-4111-8111-111111111111', [], false),
            truncated: true,
            pages_total: 4200,
          },
        }),
      ),
    );
    open();

    expect(await screen.findByText('The map shows the 15 pages with the most links, of 4,200.')).toBeInTheDocument();
  });

  it('shows the links dropped state for a crawl without links, and reads no graph', async () => {
    setLinksScenario({ latestLinksDropped: true });
    const seen: string[] = [];
    server.events.on('request:start', ({ request }) => seen.push(new URL(request.url).pathname));
    open();

    expect(await screen.findByText(/This crawl’s links are no longer stored\./)).toBeInTheDocument();
    expect(seen.some((path) => path.endsWith('/internal-links/graph'))).toBe(false);
    server.events.removeAllListeners();
  });

  it('shows an error with a retry when the read fails', async () => {
    let fail = true;
    server.use(
      http.get(GRAPH, () =>
        fail
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ data: linkGraphFixture('11111111-1111-4111-8111-111111111111', [], false) }),
      ),
    );
    const { user } = open();

    expect(await screen.findByText('The link map could not be loaded')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: FOUND })).toBeInTheDocument();
  });

  it('says there is nothing to map for a crawl with no live page', async () => {
    server.use(
      http.get(GRAPH, () =>
        HttpResponse.json({
          data: {
            ...linkGraphFixture('11111111-1111-4111-8111-111111111111', [], false),
            nodes: [],
            edges: [],
            pages_total: 0,
            home_url_id: null,
          },
        }),
      ),
    );
    open();

    expect(await screen.findByText('Nothing to map')).toBeInTheDocument();
    expect(screen.getByText('This crawl found no live page, so there is nothing to map yet.')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = open('?tab=map&mpage=8');
    await screen.findByRole('complementary', { name: 'Selected page' });

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the drawer opened from the map', () => {
  it('stays above the maximised map', async () => {
    const { user } = open('?tab=map&inspect=page:8');
    await screen.findByRole('img', { name: FOUND });
    await waitFor(() => expect(findDrawerTitle()).not.toBeNull());
    const drawer = findDrawerTitle()?.closest('aside') as HTMLElement;
    await user.click(screen.getByRole('button', { name: 'Full screen' }));
    const region = await map();
    expect(region.className).toContain('z-(--z-inspector)');
    expect(drawer.className).toContain('z-(--z-drawer)');
  });

  it('closes with a click of the empty canvas, which also lets go of the page', async () => {
    const urls: string[] = [];
    open('?tab=map&mpage=8&inspect=page:3', urls);
    await screen.findByRole('img', { name: FOUND });
    await waitFor(() => expect(findDrawerTitle()).not.toBeNull());

    act(() => {
      current().onSelect(null);
    });
    await waitFor(() => expect(findDrawerTitle()).toBeNull());
    expect(urls.at(-1)).not.toMatch(/inspect=/);
  });

  it('returns focus to the Page details button of the card when Escape closes the drawer', async () => {
    // Another page is open already: the test URL cannot go "back", so Close replaces the URL, as for a shared link
    const { user } = open('?tab=map&mpage=8&inspect=page:3');
    const card = await screen.findByRole('complementary', { name: 'Selected page' });
    const details = within(card).getByRole('button', { name: 'Page details' });
    await user.click(details);
    await waitFor(() => expect(findDrawerTitle()).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(findDrawerTitle()).toBeNull());
    await waitFor(() => expect(details).toHaveFocus());
  });
});

describe('the redesign of the Link map tab', () => {
  it('lights the pages of a problem from its chip, lists them in the panel and goes to one from a row', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    const chips = screen.getByRole('group', { name: 'Find pages with a problem' });
    const isolated = within(chips).getByRole('button', { name: /no link in or out/ });
    expect(isolated).toHaveTextContent('4');
    expect(isolated).toHaveAttribute('aria-pressed', 'false');

    await user.click(isolated);

    await waitFor(() => expect(urls.at(-1)).toContain('mhl=isolated'));
    expect(isolated).toHaveAttribute('aria-pressed', 'true');
    const panel = await screen.findByRole('complementary', { name: 'Pages with this problem' });
    expect(panel).toHaveTextContent('4 pages on this map. Choose one to see its links.');
    expect(current().focus.lit?.size).toBe(4);
    expect(current().panelRoom).toBe(320);
    expect(screen.queryByRole('group', { name: 'Tiers shown' })).not.toBeInTheDocument();

    const rows = within(panel).getAllByRole('button', { name: /^Centre the map on/ });
    expect(rows).toHaveLength(4);
    await user.click(rows[0] as HTMLElement);
    await waitFor(() => expect(urls.at(-1)).toMatch(/mpage=\d+/));
    expect(await screen.findByRole('complementary', { name: 'Selected page' })).toBeInTheDocument();

    // The same chip lets the highlight go
    await user.click(isolated);
    await waitFor(() => expect(urls.at(-1)).not.toContain('mhl'));
  });

  it('lets a search go when a problem is lit, so its list is not emptied by words left in the box', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mq=zzz-no-such-page', urls);
    await screen.findByRole('img', { name: FOUND });
    const chips = screen.getByRole('group', { name: 'Find pages with a problem' });

    await user.click(within(chips).getByRole('button', { name: /no link in or out/ }));

    await waitFor(() => expect(urls.at(-1)).toContain('mhl=isolated'));
    expect(urls.at(-1)).not.toContain('mq=');
    expect(await screen.findByRole('combobox', { name: 'Find a page on the map' })).toHaveValue('');
  });

  it('is a combobox: a pasted address is one page, found exactly, and Enter selects it', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    const box = screen.getByRole('combobox', { name: 'Find a page on the map' });
    expect(box).toHaveAttribute('aria-autocomplete', 'list');
    expect(box).toHaveAttribute('aria-expanded', 'false');

    await user.click(box);
    await user.paste('https://www.eventussecurity.com/cybersecurity/soc/siem/?utm=x#top');

    const list = await screen.findByRole('listbox', { name: 'Pages that match' });
    expect(box).toHaveAttribute('aria-controls', list.id);
    const options = within(list).getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('/cybersecurity/soc/siem');
    expect(box).toHaveAttribute('aria-activedescendant', options[0]?.id);

    await user.keyboard('{Enter}');
    await waitFor(() => expect(urls.at(-1)).toContain('mpage=10'));
    expect(await screen.findByRole('complementary', { name: 'Selected page' })).toHaveTextContent(
      '/cybersecurity/soc/siem',
    );
  });

  it('offers up to seven pages for other text, moves through them with the arrow keys and picks with the mouse', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map', urls);
    await screen.findByRole('img', { name: FOUND });
    const box = screen.getByRole('combobox', { name: 'Find a page on the map' });

    await user.type(box, 'soc');
    const list = await screen.findByRole('listbox', { name: 'Pages that match' });
    const options = within(list).getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options.length).toBeLessThanOrEqual(7);
    // Not an exact address: nothing is chosen until an arrow key
    expect(box).not.toHaveAttribute('aria-activedescendant');
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-activedescendant', options[0]?.id);
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-activedescendant', options[1]?.id);

    await user.click(options[2] as HTMLElement);
    await waitFor(() => expect(urls.at(-1)).toMatch(/mpage=\d+/));
  });

  it('goes to a page from a row of its lists, and keeps the lists to the pages on the map', async () => {
    const urls: string[] = [];
    const { user } = open('?tab=map&mpage=8', urls);
    const panel = await screen.findByRole('complementary', { name: 'Selected page' });
    const targets = within(within(panel).getByRole('list', { name: 'Links to (3)' })).getAllByRole('button');
    expect(targets).toHaveLength(3);

    await user.click(targets[0] as HTMLElement);
    await waitFor(() => expect(urls.at(-1)).toMatch(/mpage=(?!8\b)\d+/));
  });

  it('follows the page theme and shows every page link on request', async () => {
    const { user } = open('?tab=map');
    await screen.findByRole('img', { name: FOUND });
    expect(current().allLinks).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('switch', { name: 'Night canvas' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'All page links' }));
    expect(current().allLinks).toBe(true);
  });

  it('opens the key from its button with every mark in it', async () => {
    const { user } = open('?tab=map');
    await screen.findByRole('img', { name: FOUND });
    await user.click(screen.getByRole('button', { name: 'Reading the map' }));

    const key = await screen.findByRole('region', { name: 'Reading the map' });
    for (const word of [
      'Group',
      'Dot',
      'Dashed line',
      'Link',
      'Glowing band',
      'Number chips',
      'Night canvas',
      'Search',
    ]) {
      expect(within(key).getByText(word)).toBeInTheDocument();
    }
  });

  it('says the hint once while the tab lives, and takes it away on the first press on the canvas', async () => {
    const first = open('?tab=map');
    await screen.findByRole('img', { name: FOUND });
    expect(screen.getByRole('note')).toHaveTextContent('Click a page for its links');

    act(() => current().onPress?.());
    await waitFor(() => expect(screen.queryByRole('note')).not.toBeInTheDocument());

    first.unmount();
    open('?tab=map');
    await screen.findByRole('img', { name: FOUND });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('keeps the toolbar to one row with no count in it', async () => {
    open('?tab=map');
    const region = await map();
    const bar = within(region).getByRole('combobox').closest('div.border-b') as HTMLElement;
    expect(bar.className).toContain('items-center');
    expect(bar).not.toHaveTextContent(/pages, \d+ editorial links/);
  });
});
