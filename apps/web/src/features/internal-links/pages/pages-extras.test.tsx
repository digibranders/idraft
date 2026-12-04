import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HISTORY_RUN_IDS, setLinksScenario } from '@/mocks/internal-links-world';
import { mswPath } from '@/mocks/respond';
import { EVENTUS_LINKS } from '@/test/internal-links-harness';
import { server } from '@/test/msw';
import { pagesAs } from '@/test/pages-harness';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/seo/pages/all',
  useSearchParams: () => new URLSearchParams(),
}));

const DROPPED = HISTORY_RUN_IDS[4] ?? '';
const SETTINGS = mswPath('/api/v1/workspaces/:workspace_id/projects/:project_id/settings');

beforeEach(() => stubWideScreen());
afterEach(() => {
  restoreWideScreen();
  server.events.removeAllListeners();
});

function pageReads(): () => URLSearchParams[] {
  const seen: URLSearchParams[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/internal-links/pages')) seen.push(url.searchParams);
  });
  return () => seen;
}

const grid = (): Promise<HTMLElement> => screen.findByRole('grid', { name: 'Pages' });
const rowOf = async (path: string): Promise<HTMLElement> =>
  within(await grid()).findByRole('row', { name: new RegExp(path.replaceAll('/', '\\/')) });

/** The columns turned on in the address: the page and the ones named. */
const cols = (...ids: string[]): string => `?cols=${['page', ...ids].join(',')}`;

describe('the columns that read the extras of a row', () => {
  it('asks for the changes with the default columns, and for more parts as the chooser turns columns on', async () => {
    const reads = pageReads();
    const { user } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS));
    await rowOf('/pricing');
    expect(reads()[0]?.get('include')).toBe('gsc');
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Average rank today' }));
    await waitFor(() => expect(reads().some((read) => read.get('include') === 'keywords,gsc')).toBe(true));
    await user.click(await screen.findByRole('checkbox', { name: 'AI citations today' }));
    await waitFor(() => expect(reads().some((read) => read.get('include') === 'keywords,citations,gsc')).toBe(true));
    // Link strength and equity are not offered
    expect(screen.queryByRole('checkbox', { name: /equity|strength/i })).toBeNull();
  });

  it('shows the change of a page, and sorts by it on the server', async () => {
    const reads = pageReads();
    const { user } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `${cols('change')}&q=services%2Fvapt`,
    });
    const row = await rowOf('/services/vapt');
    // The mock crawl gained one editorial link to it
    await waitFor(async () => expect(await rowOf('/services/vapt')).toHaveTextContent('+1'));
    expect(row).not.toHaveTextContent(/equity/i);
    await user.click(within(await grid()).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(reads().some((read) => read.get('sort') === '-change')).toBe(true));
  });

  it('shows rank, citations and anchors for a page, and Search Console clicks', async () => {
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `${cols('keywords', 'rank', 'citations', 'anchors', 'matches', 'clicks')}&q=soc-vs-mdr`,
    });
    const row = await rowOf('/blog/soc-vs-mdr');
    await waitFor(() => expect(row).toHaveTextContent('640'));
    expect(row).toHaveTextContent(/anchors?, \d+% generic/);
    expect(document.body.textContent).not.toMatch(/equity/i);
  });

  it('says there is no earlier crawl for a first crawl, and Updating while the comparison is worked out', async () => {
    setLinksScenario({ firstCrawl: true });
    const first = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `${cols('change')}&q=pricing`,
    });
    const row = await rowOf('/pricing');
    await waitFor(() => expect(row).toHaveTextContent('Not known'));
    expect(row).not.toHaveTextContent(/unchanged/i);
    first.unmount();
    setLinksScenario({ firstCrawl: false, enrich: 'running' });
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: `${cols('change')}&q=pricing` });
    await waitFor(async () => expect(await rowOf('/pricing')).toHaveTextContent('Updating'));
  });

  it('says Syncing while Search Console is pending and Not connected without it', async () => {
    setLinksScenario({ gsc: 'pending' });
    const pending = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `${cols('clicks')}&q=pricing`,
    });
    await waitFor(async () => expect(await rowOf('/pricing')).toHaveTextContent('Syncing'));
    pending.unmount();
    setLinksScenario({ gsc: 'not_connected' });
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: `${cols('clicks')}&q=pricing` });
    await waitFor(async () => expect(await rowOf('/pricing')).toHaveTextContent('Not connected'));
  });

  it('shows Not stored for the anchors of a crawl whose links were dropped', async () => {
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `${cols('anchors', 'matches')}&run=${DROPPED}&q=pricing`,
    });
    await waitFor(async () => expect(await rowOf('/pricing')).toHaveTextContent('Not stored'));
  });
});

describe('the flag and the worklists of slice 2', () => {
  it('sends the generic anchors flag from the flag filter', async () => {
    const reads = pageReads();
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: '?flag=generic_anchors' });
    await grid();
    await waitFor(() => expect(reads().some((read) => read.get('filter[flags]') === 'generic_anchors')).toBe(true));
  });

  it('lists the two new views in the View menu with their counts, and sets the view from them', async () => {
    const reads = pageReads();
    const { user } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS));
    await user.click(await screen.findByRole('button', { name: 'View: All pages' }));
    const lost = await screen.findByRole('menuitemradio', { name: 'Lost links to T1 and T2' });
    await waitFor(() => expect(lost).toHaveAccessibleDescription(/^\d+$/));
    expect(
      await screen.findByRole('menuitemradio', { name: 'T1 pages linking out to weak pages' }),
    ).toHaveAccessibleDescription(/^\d+$/);
    await user.click(lost);
    expect(await screen.findByRole('button', { name: 'View: Lost links to T1 and T2' })).toBeInTheDocument();
    await waitFor(() => expect(reads().some((read) => read.get('filter[worklist]') === 'lost_links_top')).toBe(true));
  });

  it('holds the lost links view until the alert setting answers, so its name never changes under the user', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(SETTINGS, async () => {
        await held;
        return undefined;
      }),
    );
    const names: string[] = [];
    const watcher = new MutationObserver(() => {
      for (const item of screen.queryAllByRole('menuitemradio', { name: /^Lost links/ })) names.push(item.textContent);
    });
    watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
    const { user } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS));
    await user.click(await screen.findByRole('button', { name: 'View: All pages' }));
    await screen.findByRole('menuitemradio', { name: /^T1 pages linking out to weak pages/ });
    expect(screen.queryByRole('menuitemradio', { name: /^Lost links/ })).toBeNull();
    release();
    await screen.findByRole('menuitemradio', { name: 'Lost links to T1 and T2' });
    watcher.disconnect();
    expect(names.every((name) => name.startsWith('Lost links to T1 and T2'))).toBe(true);
  });

  it('shows the no earlier crawl tip on a first crawl, and never Updating once the summary has answered', async () => {
    setLinksScenario({ firstCrawl: true });
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: `${cols('change')}&q=pricing` });
    const row = await rowOf('/pricing');
    await waitFor(async () => expect(await rowOf('/pricing')).toHaveTextContent('Not known'));
    const cell = within(await rowOf('/pricing'))
      .getByText('Not known')
      .closest('[role="gridcell"]');
    expect(cell).toHaveAccessibleDescription(/No earlier crawl/);
    expect(row).not.toHaveTextContent('Updating');
  });

  it('shows the dropped links message and a disabled Export for a typed weak outlinks view of a dropped crawl', async () => {
    const { user: userEvent } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: `?view=weak_outlinks&run=${DROPPED}`,
    });
    expect(await screen.findByText(/This crawl’s links are no longer stored/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByRole('menuitem', { name: /Export this tab \(CSV\)/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('opens on the worklist named in the address', async () => {
    const reads = pageReads();
    renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: '?view=weak_outlinks' });
    await grid();
    await waitFor(() => expect(reads().some((read) => read.get('filter[worklist]') === 'weak_outlinks')).toBe(true));
  });

  it('offers no weak outlinks view for a crawl whose links were dropped', async () => {
    const { user } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), { searchParams: `?run=${DROPPED}` });
    await user.click(await screen.findByRole('button', { name: 'View: All pages' }));
    const live = await screen.findByRole('menuitemradio', { name: 'Live pages' });
    await waitFor(() => expect(live).toHaveAccessibleDescription(/\d/));
    expect(screen.queryByRole('menuitemradio', { name: /weak pages/ })).toBeNull();
  });
});

describe('accessibility of the new columns', () => {
  it.each(['light', 'dark'])('has no axe violations with every column on, in the %s theme', async (theme) => {
    const { axe } = await import('@/test/axe');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const { container } = renderWithProviders(pagesAs('editor', 'all', EVENTUS_LINKS), {
      searchParams: cols('change', 'keywords', 'rank', 'citations', 'anchors', 'matches', 'clicks', 'impressions'),
    });
    try {
      await rowOf('/pricing');
      expect(await axe(container)).toHaveNoViolations();
    } finally {
      document.documentElement.classList.remove('dark');
    }
  });
});
