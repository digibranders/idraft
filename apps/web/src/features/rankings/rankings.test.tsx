import { screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import type { UrlUpdateEvent } from 'nuqs/adapters/testing';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';

import type { Integration, TrackedKeywordRow, TrackedKeywordState } from '@/lib/api/types';
import { integrationFactory } from '@/mocks/factories/integrations';
import { MOCK_ENTITY_IDS } from '@/mocks/entity-fixtures';
import { MOCK_KEYWORDS, MOCK_TRACKED_KEYWORDS } from '@/mocks/keyword-fixtures';
import { KEYWORD_TABLE } from '@/mocks/keyword-table';
import { mockId } from '@/mocks/mock-ids';
import { rankStateOf } from '@/mocks/rank-state';
import { FAILED_IDS, FAILING_IDS } from '@/mocks/serp-world';
import { mswPath, problem } from '@/mocks/respond';
import { axe } from '@/test/axe';
import { SORT_FIELDS } from './keyword-columns';
import { parseSort } from '@/lib/tables/table-state';
import { server } from '@/test/msw';
import {
  answerTrackedAsMany,
  cleanstart,
  fynix,
  columnIndex,
  columnTexts,
  keywordsIn,
  loadedGrid,
  pendingMetricCells,
  rankingsAs as as,
  restoreWideScreen,
  stubWideScreen,
  visibleColumnTexts,
} from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

vi.mock('@/components/app/chart/echart', () => ({ EChart: () => <div data-testid="echart-canvas" /> }));
const router = vi.hoisted(() => ({ push: vi.fn<(path: string) => void>() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: router.push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/fynix/seo/keywords',
}));

const TRACKED = '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords';
const ACTIVE = KEYWORD_TABLE.filter((row) => row.archived !== true);
/** The active keywords tracked on desktop, the device the table opens on. */
const DESKTOP = ACTIVE.filter((row) => row.device === 'desktop');
/** Rows on screen: a keyword tracked on both devices is one row, and one tracked on mobile only is not listed. */
const SHOWN = new Set(DESKTOP.map((row) => [row.text, row.location, row.language].join('|'))).size;

beforeEach(() => {
  stubWideScreen();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  restoreWideScreen();
});

/** The query strings the screen wrote, newest last. */
function urlWrites(): { onUrlUpdate: (event: UrlUpdateEvent) => void; latest: () => URLSearchParams } {
  const writes: string[] = [];
  return {
    onUrlUpdate: (event) => writes.push(event.queryString),
    latest: () => new URLSearchParams(writes.at(-1) ?? ''),
  };
}

/** Whether a row header names the keyword: its text, and after it the count of pages beside the arrow. */
const named = (header: HTMLElement, text: string): boolean =>
  (header.textContent ?? '').startsWith(text) && /^\d*$/.test((header.textContent ?? '').slice(text.length));

/** The project's properties, as the integrations list answers them. */
function serveIntegrations(rows: Integration[]): void {
  server.use(
    http.get('*/api/v1/workspaces/:w/projects/:p/integrations', () =>
      HttpResponse.json({ data: rows, page: { offset: 0, limit: 100, total: rows.length } }),
    ),
  );
}

describe('Rankings', () => {
  it('offers the sync in the top bar with the last sync time in its tooltip, only with a live property', async () => {
    serveIntegrations([integrationFactory({ last_success_at: new Date(Date.now() - 2 * 3_600_000).toISOString() })]);
    renderWithProviders(as('owner'));
    await loadedGrid();
    const sync = await screen.findByRole('button', { name: 'Sync Search Console' });
    expect(sync.closest('header')).not.toBeNull();
    // The page header no longer says when it synced
    expect(screen.queryByText(/^Synced /)).toBeNull();
    expect(sync).toHaveAccessibleDescription('Sync Search Console. Last synced 2h ago.');
  });

  it('shows no sync control without a Search Console property', async () => {
    serveIntegrations([]);
    renderWithProviders(as('owner'));
    await loadedGrid();
    expect(screen.queryByText(/^Synced /)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sync Search Console' })).toBeNull();
  });

  it('lists the active keywords by volume, the ones still without metrics last, with the project count', async () => {
    const { container } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(SHOWN));
    expect(keywordsIn(grid).slice(0, 2)).toEqual(['seo agency', 'backlink checker']);
    // The three without metrics tie on volume, so they follow in the order of their ids, as the API orders ties
    expect(keywordsIn(grid).slice(-3)).toEqual(['generative engine optimization', 'llm seo', 'chatgpt seo agency']);
    expect(within(grid).getAllByText('Pending').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole('columnheader', { name: /Volume/ })).toHaveAttribute('aria-sort', 'descending');
    // The strip counts the keywords; the header does not quote a second count beside it
    expect(await screen.findByLabelText('Summary for the filtered keywords')).toBeInTheDocument();
    expect(screen.queryByText(/tracked keywords/)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names a keyword’s row by its location, and by language when it is not the project’s', async () => {
    renderWithProviders(as('editor'));
    const grid = await loadedGrid();
    // One row holds both devices, so the device is not in the name
    expect(within(grid).getByRole('checkbox', { name: 'Select seo agency berlin, Germany' })).toBeInTheDocument();
    expect(
      within(grid).getByRole('checkbox', { name: 'Select seo agentur berlin, Germany, German' }),
    ).toBeInTheDocument();
  });

  it('shows one rank column for the device chosen, and the other device’s figures when it is switched', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    // Desktop is the default: one Rank column, no Desktop or Mobile column
    expect(within(grid).getByRole('columnheader', { name: /^Rank$/ })).toBeInTheDocument();
    expect(within(grid).queryByRole('columnheader', { name: /^Desktop$/ })).toBeNull();
    expect(within(grid).queryByRole('columnheader', { name: /^Mobile$/ })).toBeNull();
    // The device is not a column: it is a control beside the filters. The location is one column (named Country before the glossary pass), not one per location
    expect(within(grid).queryByRole('columnheader', { name: /^Device$/ })).toBeNull();
    expect(within(grid).getAllByRole('columnheader', { name: /^Location$/ })).toHaveLength(1);
    // Two options only
    expect(screen.queryByRole('radio', { name: 'Desktop and mobile' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Desktop' })).toBeChecked();
    // seo agency berlin is tracked on both devices, with a different rank on each. The cell reads the rank, then its change.
    const rankOf = (keyword: string): string => {
      const index = keywordsIn(grid).indexOf(keyword);
      if (index < 0) throw new Error(`No row for ${keyword}`);
      return (visibleColumnTexts(grid, /^Rank$/)[index] ?? '').split(' ')[0] ?? '';
    };
    const onDesktop = rankOf('seo agency berlin');
    expect(onDesktop).toMatch(/^\d+$/);
    await user.click(screen.getByRole('radio', { name: 'Mobile' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Mobile' })).toBeChecked());
    expect(within(grid).getByRole('columnheader', { name: /^Rank$/ })).toBeInTheDocument();
    await waitFor(() => expect(rankOf('seo agency berlin')).not.toBe(onDesktop));
    expect(rankOf('seo agency berlin')).toMatch(/^\d+$/);
  });

  it('puts one row for a keyword tracked on both devices', async () => {
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const row = within(grid)
      .getAllByRole('rowheader')
      .find((header) => header.textContent?.includes('seo agency berlin'))
      ?.closest('tr');
    if (row === null || row === undefined) throw new Error('No row for seo agency berlin');
    expect(within(row).getAllByRole('gridcell').length).toBeGreaterThan(2);
  });

  it('opens on the country asked for in the URL and sends it to the API', async () => {
    const asked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (request.method === 'GET' && url.pathname.endsWith('/tracked-keywords')) asked.push(url.searchParams);
    });
    renderWithProviders(as('viewer'), { searchParams: '?loc=2276' });
    await loadedGrid();
    await waitFor(() => expect(asked.some((query) => query.get('filter[country_id]') === '2276')).toBe(true));
  });

  it('gives a keyword no description of its own, and a column header one only where it explains something', async () => {
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const header = within(grid).getAllByRole('rowheader')[0];
    expect(header).not.toHaveAccessibleDescription();
    // The rank headers say what they are, so they have no description either
    expect(screen.getByRole('columnheader', { name: /^Rank$/ })).not.toHaveAccessibleDescription();
    expect(screen.getByRole('columnheader', { name: /KD/ })).toHaveAccessibleDescription(
      'Keyword difficulty, from 0 to 100',
    );
    // A keyword with no metrics yet says so in its Volume, KD and CPC cells; its Rank cell says Pending for the first check
    expect(pendingMetricCells(grid)[0]).toHaveAccessibleDescription(
      'Metrics arrive within minutes of adding a keyword',
    );
    // A time names its zone in the header's description: 22-content-formatting.md section 4
    expect(screen.getByRole('columnheader', { name: /Added/ })).toHaveAccessibleDescription(
      'Times in Europe/Berlin (project time zone)',
    );
  });

  it('copies a keyword from inspector and links the ranking URL without opening the keyword', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(SHOWN));
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    // The first row that ranks with a URL
    const openPattern = new RegExp(
      '^' + en.rankings.columns.openRankingPage.replace('{keyword}', '.*').replace('{url}', 'https?:\\/\\/\\S+') + '$',
    );
    const link = within(grid).getAllByRole('link', { name: openPattern })[0];
    const row = link?.closest('tr');
    const header = row === null || row === undefined ? undefined : within(row).getByRole('rowheader');
    const keyword = header?.querySelector('.truncate')?.textContent;
    if (
      row === null ||
      row === undefined ||
      header === undefined ||
      keyword === undefined ||
      keyword === '' ||
      link === undefined
    ) {
      throw new Error('No row with a ranking URL');
    }
    // The row header is named by the keyword alone, whatever buttons it holds
    expect(header).toHaveAccessibleName(keyword);
    expect(link).toHaveAttribute('href', expect.stringMatching(/^https:\/\//));
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const keep = (event: Event): void => event.preventDefault();
    // Capturing: the link's own handler stops the click before it reaches the document
    document.addEventListener('click', keep, true);
    try {
      await user.click(link);
    } finally {
      document.removeEventListener('click', keep, true);
    }
    // Nothing of that opened the keyword; a click on the keyword itself still does
    expect(url.latest().has('inspect')).toBe(false);
    await user.click(header);
    await waitFor(() => expect(url.latest().get('inspect')).toMatch(/^keyword:/));
    await user.click(screen.getByRole('button', { name: new RegExp(`^More actions for ${keyword}`) }));
    await user.click(await screen.findByRole('menuitem', { name: 'Copy keyword' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(keyword));
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('says once how fresh the metrics are: in the page header, not again in the table footer', async () => {
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(SHOWN));
    expect(screen.getAllByText(/Updated /)).toHaveLength(1);
    expect(screen.getByText(/^Updated [^·]*$/)).toBeInTheDocument();
  });

  it('writes a sort from a header into the URL, and leaves the default out', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(within(grid).getByRole('button', { name: 'Keyword' }));
    await waitFor(() => expect(url.latest().get('sort')).toBe('keyword'));
    expect(keywordsIn(grid)[0]).toBe('ai overviews seo');
    await user.click(within(grid).getByRole('button', { name: 'Keyword' }));
    await user.click(within(grid).getByRole('button', { name: 'Keyword' }));
    // Back to Volume descending, the default: no `sort` in the URL
    await waitFor(() => expect(url.latest().has('sort')).toBe(false));
  });

  it('opens in compact density from a link without one, keeps a link that says default, and writes a change to the URL', async () => {
    const url = urlWrites();
    const first = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    const rowsOf = (): HTMLElement[] => within(grid).getAllByRole('row').slice(1);
    expect(rowsOf().every((row) => row.classList.contains('h-row-compact'))).toBe(true);
    await first.user.click(screen.getByRole('button', { name: 'Density' }));
    await first.user.click(await screen.findByRole('menuitemradio', { name: 'Comfortable' }));
    await waitFor(() => expect(url.latest().get('density')).toBe('default'));
    await waitFor(() => expect(rowsOf().every((row) => row.classList.contains('h-row'))).toBe(true));
    first.unmount();
    renderWithProviders(as('viewer'), { searchParams: '?density=default' });
    const again = await loadedGrid();
    expect(within(again).getAllByRole('row')[1]).toHaveClass('h-row');
  });

  it('reads filters from the URL as chips, and writes a removed chip back', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), {
      searchParams: '?intent=commercial&vol=5000..',
      onUrlUpdate: url.onUrlUpdate,
    });
    const grid = await loadedGrid();
    const commercialLoud = DESKTOP.filter(
      (row) => row.metrics?.intent === 'commercial' && (row.metrics.volume ?? 0) >= 5000,
    ).length;
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(commercialLoud));
    expect(screen.getByRole('button', { name: 'Volume: at least 5,000. Edit filter' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove filter Intent: Commercial' }));
    await waitFor(() => expect(url.latest().has('intent')).toBe(false));
    expect(url.latest().get('vol')).toBe('5000..');
    const louder = DESKTOP.filter((row) => (row.metrics?.volume ?? 0) >= 5000).length;
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(louder));
  });

  it('switches to the archived keywords and back', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Show archived keywords' }));
    await waitFor(() => expect(url.latest().get('archived')).toBe('true'));
    await waitFor(() =>
      expect(keywordsIn(grid).sort()).toEqual(['seo meme', 'seo newsletter', 'wordpress seo plugin']),
    );
    // The chip that says the archived keywords are shown takes the table back to the active ones
    await user.click(screen.getByRole('button', { name: 'Show active keywords' }));
    await waitFor(() => expect(url.latest().has('archived')).toBe(false));
  });

  it('says when the project tracks nothing yet, and when the filters match nothing', async () => {
    const { unmount } = renderWithProviders(as('viewer', cleanstart.project_id));
    expect(await screen.findByRole('heading', { name: 'No keywords tracked yet' })).toBeInTheDocument();
    unmount();
    const { user } = renderWithProviders(as('viewer'), { searchParams: '?vol=50000..' });
    const noMatches = await screen.findByRole('heading', { name: 'No keywords match these filters' });
    // The tracked count, and the filters that exclude them as chips that cannot be changed (17 section 2)
    expect(await screen.findByText('59 keywords are tracked; the active filter excludes all of them.')).toBeVisible();
    const applied = screen.getByRole('list', { name: 'Applied filters' });
    expect(within(applied).getByText('Volume: at least 50,000')).toBeInTheDocument();
    expect(within(applied).queryByRole('button')).toBeNull();
    // The empty state's own button, besides the filter bar's
    const clear = screen.getAllByRole('button', { name: 'Clear filters' });
    expect(clear).toHaveLength(2);
    // While the unfiltered list loads, the empty answer to the filters does not read as an empty project
    server.use(
      http.get(mswPath(TRACKED), async () => {
        await delay(200);
      }),
    );
    await user.click(clear.at(-1) ?? noMatches);
    expect(screen.queryByRole('heading', { name: 'No keywords tracked yet' })).toBeNull();
    expect(await loadedGrid()).toBeInTheDocument();
  });

  it('does not quote the active count when the archive is filtered to nothing', async () => {
    renderWithProviders(as('viewer'), { searchParams: '?archived=true&vol=50000..' });
    expect(await screen.findByText('The active filter excludes every archived keyword.')).toBeInTheDocument();
  });

  it('searches the loaded keywords at once in client mode, and offers to clear a search that finds nothing', async () => {
    const asked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/tracked-keywords')) asked.push(new URL(request.url).searchParams);
    });
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await user.type(screen.getByRole('searchbox', { name: /Search/ }), 'agentur');
    await waitFor(() => expect(keywordsIn(grid)).toEqual(['seo agentur', 'seo agentur berlin']));
    // In memory: no request carries the search
    expect(asked.some((params) => params.has('filter[q]'))).toBe(false);
    await user.clear(screen.getByRole('searchbox', { name: /Search/ }));
    await user.type(screen.getByRole('searchbox', { name: /Search/ }), 'zebra');
    expect(await screen.findByRole('heading', { name: 'No keywords match “zebra”' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(SHOWN));
    server.events.removeAllListeners();
  });

  it('shows an archived search that finds nothing as a search, not as an empty archive', async () => {
    renderWithProviders(as('viewer'), { searchParams: '?archived=true&q=zebra' });
    expect(await screen.findByRole('heading', { name: 'No keywords match “zebra”' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No archived keywords' })).toBeNull();
  });

  it('leaves out a filter of the link that the list does not have, and says so', async () => {
    const url = urlWrites();
    renderWithProviders(as('viewer'), { searchParams: '?intent=bogus&vol=1000..', onUrlUpdate: url.onUrlUpdate });
    expect(await screen.findByText('A filter from the link was left out')).toBeInTheDocument();
    await waitFor(() => expect(url.latest().has('intent')).toBe(false));
    expect(url.latest().get('vol')).toBe('1000..');
  });

  it('leaves out a range of the link outside its bounds, so the API never refuses it, and says so once', async () => {
    const asked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/tracked-keywords')) asked.push(new URL(request.url).searchParams);
    });
    const url = urlWrites();
    renderWithProviders(<StrictMode>{as('viewer')}</StrictMode>, {
      searchParams: '?kd=..500&prio=..9&vol=-5..',
      onUrlUpdate: url.onUrlUpdate,
    });
    expect(await screen.findByText('3 filters from the link were left out')).toBeInTheDocument();
    await waitFor(() => expect(['kd', 'prio', 'vol'].some((key) => url.latest().has(key))).toBe(false));
    expect(await loadedGrid()).toBeInTheDocument();
    expect(screen.getAllByText('3 filters from the link were left out')).toHaveLength(1);
    const bounded = ['filter[keyword_difficulty_lte]', 'filter[priority_lte]', 'filter[search_volume_gte]'];
    expect(asked.some((params) => bounded.some((key) => params.has(key)))).toBe(false);
    server.events.removeAllListeners();
  });

  it('keeps the page when the list does not load, and tries again', async () => {
    let fail = true;
    server.use(
      http.get(mswPath(TRACKED), ({ request }) =>
        fail ? problem(request, 'not_found', { detail: 'Gone for this test' }) : undefined,
      ),
    );
    const { user } = renderWithProviders(as('viewer'));
    expect(await screen.findByText('The keywords did not load')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Keywords' })).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await loadedGrid()).toBeInTheDocument();
  });

  it('pages on the server above 10,000 matches, in the API sort, by cursor, 100 or 200 a page', async () => {
    const asked = answerAsMany({ total: 12_000 });
    const { user } = renderWithProviders(as('viewer'));
    expect(await screen.findByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
    // The page asked for in server mode carries the table's sort
    await waitFor(() => expect(asked.some((params) => params.get('sort') === '-search_volume')).toBe(true));
    // Two quick clicks move one page: the second lands while the next page loads
    slowPages = true;
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    // The range stays with the rows on screen until the next page has loaded
    expect(screen.getByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
    expect(await screen.findByText(/^Showing 201 to 259 of 12,000 keywords/)).toBeInTheDocument();
    slowPages = false;
    expect(asked.at(-1)?.get('cursor')).toBe('cursor-1');
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
    // The API answers at most 200 a page, so 500 is not offered
    await user.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      '100 per page',
      '200 per page',
    ]);
  });

  it('sends the search to the API in server mode, once typing stops', async () => {
    const asked = answerAsMany({ total: 12_000 });
    const { user } = renderWithProviders(as('viewer'));
    expect(await screen.findByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: /Search/ }), 'audit');
    await waitFor(() => expect(asked.at(-1)?.get('filter[q]')).toBe('audit'));
    // Not a request per keystroke
    expect(asked.filter((params) => params.has('filter[q]')).map((params) => params.get('filter[q]'))).toEqual([
      'audit',
    ]);
  });

  it('sends only what the API takes of a search: printable, at most 200 characters, and nothing when nothing is left', async () => {
    const asked = answerAsMany({ total: 12_000 });
    const { user } = renderWithProviders(as('viewer'));
    expect(await screen.findByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
    const box = screen.getByRole('searchbox', { name: /Search/ });
    // The box takes no more than the API does
    expect(box).toHaveAttribute('maxlength', '200');
    // A tab and a zero-width space come in with a paste; the API refuses both
    await user.click(box);
    await user.paste('seo\tagency​');
    await waitFor(() => expect(asked.at(-1)?.get('filter[q]')).toBe('seo agency'));
    // Only such characters: no search at all, not a refused one
    await user.clear(box);
    await user.paste('​\t');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(asked.map((params) => params.get('filter[q]')).filter((value) => value !== null)).toEqual(['seo agency']);
    expect(await screen.findByText(/^Showing 1 to 59 of 12,000 keywords/)).toBeInTheDocument();
  });

  it('loads every page in client mode, and says when a later page failed until it loads', async () => {
    let failSecond = true;
    answerAsMany({ total: 118, pages: 2, failSecond: () => failSecond });
    const { user } = renderWithProviders(as('viewer'));
    expect(
      await screen.findByText(
        'Some keywords did not load: 59 of 118 are shown, and sorting and search cover these only.',
      ),
    ).toBeInTheDocument();
    failSecond = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const grid = await loadedGrid();
    // Above 100 rows the table renders the rows near the view, so the count tells how many it holds
    // Each of the two pages holds the fixture rows, so the keywords tracked on desktop come twice
    await waitFor(() => expect(grid).toHaveAttribute('aria-rowcount', String(2 * DESKTOP.length + 1)));
    expect(screen.getAllByText(new RegExp(`^${String(2 * DESKTOP.length)} keywords`)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Some keywords did not load/)).toBeNull();
  });

  it('renders default visible column set and hides Ranking URL and Priority by default', async () => {
    const { unmount } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const headers = within(grid).getAllByRole('columnheader');
    const headerTexts = headers.map((h) => h.textContent?.replace(/[\s\n]+/g, ' ').trim()).filter(Boolean);
    for (const expected of ['Rank', 'Volume', 'KD', 'CPC (USD)', 'Intent', 'Group', 'Tags', 'Updated', 'Added']) {
      expect(headerTexts.some((t) => t?.includes(expected))).toBe(true);
    }
    expect(headerTexts.some((t) => t?.includes('Ranking URL'))).toBe(false);
    expect(headerTexts.some((t) => t?.includes('Priority'))).toBe(false);
    unmount();

    // When explicitly named in cols, Ranking URL and Priority are shown
    renderWithProviders(as('viewer'), { searchParams: '?cols=keyword,current_rank,ranking_url,priority' });
    const customGrid = await loadedGrid();
    const customHeaders = within(customGrid).getAllByRole('columnheader');
    const customTexts = customHeaders.map((h) => h.textContent?.replace(/[\s\n]+/g, ' ').trim()).filter(Boolean);
    expect(customTexts.some((t) => t?.includes('Ranking URL'))).toBe(true);
    expect(customTexts.some((t) => t?.includes('Priority'))).toBe(true);
  });

  it('drops rank_change quietly from cols parameter without toast or error', async () => {
    renderWithProviders(as('viewer'), { searchParams: '?cols=keyword,current_rank,rank_change,search_volume' });
    const grid = await loadedGrid();
    expect(grid).toBeInTheDocument();
    expect(document.querySelector('[data-slot="toast"]')).toBeNull();
    const headers = within(grid).getAllByRole('columnheader');
    const headerTexts = headers.map((h) => h.textContent?.replace(/[\s\n]+/g, ' ').trim()).filter(Boolean);
    expect(headerTexts.some((t) => t?.toLowerCase().includes('change'))).toBe(false);
    expect(within(grid).queryByRole('columnheader', { name: /change/i })).toBeNull();
    expect(headerTexts.some((t) => t?.includes('Rank'))).toBe(true);
    expect(headerTexts.some((t) => t?.includes('Volume'))).toBe(true);
  });

  it('shows Over 100 in the Rank filter bucket when depth is 100 at screen level', async () => {
    const { unmount } = renderWithProviders(as('viewer', fynix.project_id, { depth: 100 }), {
      searchParams: '?rank=beyond',
    });
    await loadedGrid();
    expect(screen.getByRole('button', { name: 'Rank: Over 100. Edit filter' })).toBeInTheDocument();
    unmount();

    // Without depth or at depth 20, the filter chip says Beyond depth
    renderWithProviders(as('viewer', fynix.project_id, { depth: 20 }), {
      searchParams: '?rank=beyond',
    });
    await loadedGrid();
    expect(screen.getByRole('button', { name: 'Rank: Beyond depth. Edit filter' })).toBeInTheDocument();
  });

  it('allows rank_change as a valid sort key in the URL', async () => {
    expect(SORT_FIELDS.has('rank_change')).toBe(true);
    expect(parseSort('rank_change', SORT_FIELDS)).toEqual([{ id: 'rank_change', desc: false }]);
    expect(parseSort('-rank_change', SORT_FIELDS)).toEqual([{ id: 'rank_change', desc: true }]);
    renderWithProviders(as('viewer'), { searchParams: '?sort=rank_change' });
    const grid = await loadedGrid();
    expect(grid).toBeInTheDocument();
  });
});

/** The fixture keywords as the mocks state them now: what the API will answer for each active row. */
function fixtureStates(): { text: string; device: TrackedKeywordRow['device']; state: TrackedKeywordState }[] {
  const texts = new Map(MOCK_KEYWORDS.map((keyword) => [keyword.keyword_id, keyword.text]));
  return MOCK_TRACKED_KEYWORDS.filter((row) => row.is_active).map((row) => ({
    text: texts.get(row.keyword_id) ?? '',
    device: row.device,
    state: rankStateOf(
      row.tracked_keyword_id,
      row.created_at,
      Date.now(),
      'fynix.digital',
      row.versions.at(-1)?.target_url ?? null,
    ),
  }));
}

/** The text of the keyword a tracked keyword tracks. */
function textOfKeyword(trackedId: string): string {
  const keywordId = MOCK_TRACKED_KEYWORDS.find((row) => row.tracked_keyword_id === trackedId)?.keyword_id;
  const text = MOCK_KEYWORDS.find((keyword) => keyword.keyword_id === keywordId)?.text;
  if (text === undefined) throw new Error(`No keyword text for ${trackedId}`);
  return text;
}

describe('Rankings rank columns', () => {
  it('shows the rank, the change and the ranking URL of a ranked keyword from its own state', async () => {
    const all = fixtureStates();
    const moved = all.find(
      ({ text, state }) =>
        state.current.state === 'ranked' &&
        state.change.label === 'numeric' &&
        Math.abs(state.change.value ?? 0) > 2 &&
        state.current.url !== null &&
        all.filter((other) => other.text === text).length === 1,
    );
    if (moved === undefined) throw new Error('No fixture keyword moved by more than 2 places');
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((candidate) => named(candidate, moved.text));
    const row = header?.closest('tr');
    if (row === null || row === undefined || header === undefined) throw new Error(`No row for ${moved.text}`);
    const change = moved.state.change.value ?? 0;
    const rankCell = row.cells[columnIndex(grid, /^Rank$/)];
    if (rankCell === undefined) throw new Error('No Rank cell');
    expect(within(rankCell).getByText(String(moved.state.current.rank))).toHaveClass('num');
    expect(within(rankCell).getByText(`${change > 0 ? '↑' : '↓'}${String(Math.abs(change))}`)).toHaveClass(
      change > 0 ? 'text-positive-text' : 'text-negative-text',
    );
    const expectedLink = en.rankings.columns.openRankingPage
      .replace('{keyword}', moved.text)
      .replace('{url}', moved.state.current.url?.canonical_url ?? '');
    const link = within(header).getByRole('link', { name: expectedLink });
    expect(link).toHaveAttribute('href', moved.state.current.url?.canonical_url);
  });

  it('says how many pages rank when the keyword has more than one, beside the arrow', async () => {
    const states = fixtureStates();
    const multi = states.find(({ state }) => state.ranking_url_count > 1);
    expect(multi).toBeDefined();
    if (!multi) return;
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const row = within(grid).getByRole('row', { name: new RegExp(multi.text) });
    const expectedLink = en.rankings.columns.openRankingPageMany
      .replace('{keyword}', multi.text)
      .replace('{url}', multi.state.current.url?.canonical_url ?? '')
      .replace('{count}', String(multi.state.ranking_url_count));
    const link = within(row).getByRole('link', { name: expectedLink });
    expect(link).toBeInTheDocument();
  });

  it('opens the pages that rank for a keyword from the arrow, each with its rank', async () => {
    const multi = fixtureStates().find(({ state }) => state.ranking_url_count > 1);
    if (!multi) throw new Error('No fixture keyword ranks with more than one page');
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((candidate) => named(candidate, multi.text));
    if (!header) throw new Error(`No row for ${multi.text}`);

    await user.hover(within(header).getByRole('link'));

    expect(
      await screen.findByText(
        `${String(multi.state.ranking_url_count)} pages rank for this keyword`,
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Best rank')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^\// }).length).toBeGreaterThanOrEqual(multi.state.ranking_url_count);
  });

  it('shows what is not a rank in words: beyond the depth, still waiting, a failed check, and stale', async () => {
    const states = fixtureStates().map(({ state }) => state);
    const beyond = states.filter(({ current }) => current.state === 'beyond_depth').length;
    const stale = states.filter(({ is_stale: isStale }) => isStale).length;
    expect(beyond).toBeGreaterThan(0);
    expect(stale).toBeGreaterThan(0);
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const ranks = visibleColumnTexts(grid, /^Rank$/);
    // A hyphen is what shows; the depth is in hidden words
    expect(ranks.filter((text) => text.startsWith('-'))).toHaveLength(beyond);
    expect(ranks.filter((text) => text === 'Pending')).toHaveLength(
      states.filter(({ current }) => current.state === 'not_checked').length,
    );
    expect(within(grid).getAllByRole('img', { name: 'Check failed' }).length).toBeGreaterThan(0);
    // The marker follows the API's flag: one per stale keyword, nowhere else
    expect(within(grid).getAllByText('Stale')).toHaveLength(stale);
  });

  it('says Pending in Rank for a keyword added a moment ago', async () => {
    const { user } = renderWithProviders(as('editor'));
    await loadedGrid();
    await user.click(screen.getByRole('button', { name: 'Add keywords' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Add keywords' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add keywords' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Keywords' }), 'rank tracker api');
    await user.click(within(dialog).getByRole('radio', { name: 'Desktop' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 keyword' }));
    expect(await screen.findByText('1 keyword added')).toBeInTheDocument();
    const grid = await loadedGrid();
    await waitFor(() => expect(keywordsIn(grid)).toContain('rank tracker api'));
    const at = keywordsIn(grid).indexOf('rank tracker api');
    expect(columnTexts(grid, /^Rank$/)[at]).toBe('Pending');
  }, 15_000);

  /** The cells of the row at a place in the grid, found by their column. */
  function rowCells(grid: HTMLElement, at: number): (name: RegExp) => HTMLElement {
    const row = within(grid).getAllByRole('rowheader')[at]?.closest('tr');
    if (row === null || row === undefined) throw new Error(`No row ${String(at)}`);
    return (name) => {
      const cell = row.cells[columnIndex(grid, name)];
      if (cell === undefined) throw new Error(`No ${String(name)} cell`);
      return cell;
    };
  }

  it('marks every stale keyword in its Rank cell too, and warns beside the rank when checks since then failed', async () => {
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const stale = fixtureStates().filter(({ state }) => state.is_stale);
    expect(stale.length).toBeGreaterThan(1);
    // The Rank cell speaks "stale" for exactly the keywords the API flags, whatever columns the width shows
    expect(columnTexts(grid, /^Rank$/).filter((text) => text.includes('stale'))).toHaveLength(stale.length);
    const failing = columnTexts(grid, /^Rank$/).flatMap((text, at) => (text.includes('last check failed') ? [at] : []));
    expect(failing).toHaveLength(FAILING_IDS.size);
    for (const at of failing) {
      const cell = rowCells(grid, at)(/^Rank$/);
      expect(within(cell).getByText('last check failed')).toHaveClass('sr-only');
      expect(within(cell).getByText('stale')).toHaveClass('sr-only');
      // The rank of the last good check is still there: a number, or the not ranked mark when it was beyond the depth
      expect(cell.querySelector('.num')?.textContent).toMatch(/^\d+$|^-$/);
      expect(keywordsIn(grid)[at]).toBe(textOfKeyword([...FAILING_IDS][0] ?? ''));
    }
  });

  it('shows SERP features icons and the spoken list for a keyword with features', async () => {
    const withFeatures = fixtureStates().find(({ state }) => state.feature_types_present.length > 0);
    if (withFeatures === undefined) throw new Error('No fixture keyword has features');
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((candidate) => named(candidate, withFeatures.text));
    const row = header?.closest('tr');
    if (row === null || row === undefined) throw new Error(`No row for ${withFeatures.text}`);
    const cell = row.cells[columnIndex(grid, /^SERP features$/)];
    if (cell === undefined) throw new Error('No SERP features cell');
    expect(cell.querySelectorAll('svg[data-slot="icon"]').length).toBeGreaterThan(0);
    expect(within(cell).getByText(/^SERP features:/)).toHaveClass('sr-only');
  });

  it('shows #n with a check for a keyword cited in the AI Overview', async () => {
    const withAioCited = fixtureStates().find(
      ({ state }) => state.aio.state === 'present_cited' && state.aio.citation_position !== null,
    );
    if (withAioCited === undefined) throw new Error('No fixture keyword has a cited AI Overview');
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((candidate) => named(candidate, withAioCited.text));
    const row = header?.closest('tr');
    if (row === null || row === undefined) throw new Error(`No row for ${withAioCited.text}`);
    const cell = row.cells[columnIndex(grid, /^Google AI Overview$/)];
    if (cell === undefined) throw new Error('No AI Overview cell');
    expect(within(cell).getByText(`#${withAioCited.state.aio.citation_position}`)).toBeInTheDocument();
    expect(within(cell).queryByText(/Cited/)).toBeNull();
  });

  it('shows the search volume trend of each keyword from its metrics, and asks for no rank sparkline', async () => {
    const asked: string[] = [];
    const listener = ({ request }: { request: Request }): void => {
      if (request.url.includes('/tracked-keywords')) {
        const url = new URL(request.url, 'http://localhost');
        asked.push(...url.searchParams.getAll('include').flatMap((v) => v.split(',')));
      }
    };
    server.events.on('request:start', listener);
    try {
      renderWithProviders(as('viewer'));
      const grid = await loadedGrid();
      expect(within(grid).getByRole('columnheader', { name: /^Trend/ })).toBeInTheDocument();
      await waitFor(() => expect(asked).toContain('metrics'));
      expect(asked).not.toContain('sparkline');

      const checked = fixtureStates().find(({ state }) => state.current.state === 'ranked');
      if (checked === undefined) throw new Error('No checked keyword');
      const checkedRow = within(grid)
        .getAllByRole('rowheader')
        .find((candidate) => named(candidate, checked.text))
        ?.closest('tr');
      if (!checkedRow) throw new Error(`No row for ${checked.text}`);
      const checkedCell = checkedRow.cells[columnIndex(grid, /^Trend$/)];
      if (checkedCell === undefined) throw new Error('No Trend cell on checked row');
      expect(
        within(checkedCell).getByRole('img', {
          name: /^Search volume trend, last 12 months: from [\d,]+ to [\d,]+, peak [\d,]+$/,
        }),
      ).toBeInTheDocument();

      // A keyword that is still waiting for its first rank check has its own volumes all the same
      const pendingRow = within(grid)
        .getAllByRole('rowheader')
        .find((candidate) => named(candidate, 'generative engine optimization'))
        ?.closest('tr');
      if (!pendingRow) throw new Error('No row for pending keyword');
      const pendingCell = pendingRow.cells[columnIndex(grid, /^Trend$/)];
      if (pendingCell === undefined) throw new Error('No Trend cell on pending row');
      expect(within(pendingCell).getByRole('img', { name: /^Search volume trend/ })).toBeInTheDocument();
    } finally {
      server.events.removeListener('request:start', listener);
    }
  });

  it('tells one story for a keyword whose checks all failed: a warning, Not known, no change, a stale marker', async () => {
    renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    for (const id of FAILED_IDS) {
      const cells = rowCells(grid, keywordsIn(grid).indexOf(textOfKeyword(id)));
      expect(within(cells(/^Rank$/)).getByRole('img', { name: 'Check failed' })).toBeInTheDocument();
      expect(within(cells(/^Rank$/)).getByText('stale')).toHaveClass('sr-only');
      expect(within(cells(/^SERP features$/)).getByRole('img', { name: 'Check failed' })).toBeInTheDocument();
      expect(within(cells(/^SERP features$/)).getByText('stale')).toHaveClass('sr-only');
      expect(within(cells(/^Google AI Overview$/)).getByRole('img', { name: 'Check failed' })).toBeInTheDocument();
      expect(within(cells(/^Google AI Overview$/)).getByText('stale')).toHaveClass('sr-only');
      // Updated says the check failed and, because the API flags the keyword stale, shows the marker as well
      expect(within(cells(/^Updated$/)).getByText('Check failed')).toBeInTheDocument();
      expect(within(cells(/^Updated$/)).getByText('Stale')).toBeInTheDocument();
    }
  });

  it('sorts by rank best first with the keywords that have none last in both directions', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(within(grid).getByRole('button', { name: 'Rank' }));
    await waitFor(() => expect(url.latest().get('sort')).toBe('current_rank'));
    const parseRank = (text: string): number | null => {
      const match = text.match(/^(\d+)/);
      return match ? Number(match[1]) : null;
    };
    const places = (): string[] => visibleColumnTexts(grid, /^Rank$/);
    const asc = places();
    const ranked = asc.map(parseRank).filter((val): val is number => val !== null);
    expect(ranked.length).toBeGreaterThan(5);
    expect(ranked).toEqual([...ranked].sort((a, b) => a - b));
    expect(asc.slice(0, ranked.length).every((text) => parseRank(text) !== null)).toBe(true);
    await user.click(within(grid).getByRole('button', { name: 'Rank' }));
    await waitFor(() => expect(url.latest().get('sort')).toBe('-current_rank'));
    const desc = places();
    expect(desc.slice(0, ranked.length).map(parseRank)).toEqual([...ranked].reverse());
    expect(desc.slice(ranked.length).some((text) => parseRank(text) !== null)).toBe(false);
  });

  it('gives the rank cell that holds the keyboard focus no tooltip: the cell and its markers say it all', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    for (let presses = 0; presses < 14 && !grid.contains(document.activeElement); presses += 1) await user.tab();
    // From the first header to the first row, then past its keyword (a viewer has no checkbox column) to the Rank cell
    await user.keyboard('{ArrowDown}{ArrowRight}');
    const cell = document.activeElement;
    expect(cell).toHaveAttribute('role', 'gridcell');
    expect(cell).not.toHaveAccessibleDescription();
  });

  it('asks the API to sort by rank above 10,000 keywords', async () => {
    const asked = answerAsMany({ total: 12_000 });
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await user.click(within(grid).getByRole('button', { name: 'Rank' }));
    await waitFor(() => expect(asked.some((params) => params.get('sort') === 'current_rank')).toBe(true));
  });

  it('lists Best rank in the column chooser, off by default, and shows it when chosen', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    expect(within(grid).queryByRole('columnheader', { name: /Best rank/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const choice = screen.getByRole('checkbox', { name: 'Best rank' });
    expect(choice).not.toBeChecked();
    await user.click(choice);
    expect(within(grid).getByRole('columnheader', { name: /Best rank/ })).toBeInTheDocument();
  });

  it('shows the first competitor column by default, lists others in column chooser, and shows Not tracked when excluded', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname.endsWith('/tracked-keywords') && request.method === 'GET') {
        asked.push(url.search);
      }
    });
    try {
      const { user } = renderWithProviders(as('viewer'));
      const grid = await loadedGrid();

      // First competitor column (Brightwave Digital) is present by default
      expect(within(grid).getByRole('columnheader', { name: /^Brightwave Digital/ })).toBeInTheDocument();
      // Other competitor columns (e.g. Meridian Growth) are off by default
      expect(within(grid).queryByRole('columnheader', { name: /^Meridian Growth/ })).toBeNull();

      // Open column chooser
      await user.click(screen.getByRole('button', { name: 'Columns' }));
      const meridianChoice = screen.getByRole('checkbox', { name: 'Meridian Growth' });
      expect(meridianChoice).not.toBeChecked();

      const requestsBefore = asked.length;
      await user.click(meridianChoice);

      // Now Meridian Growth column is in the grid
      expect(within(grid).getByRole('columnheader', { name: /^Meridian Growth/ })).toBeInTheDocument();
      // Turning it on does not make a new list request
      expect(asked.length).toBe(requestsBefore);

      // Keyword 1 (seo agency berlin) excludes Meridian Growth, so its cell has "Not tracked"
      const row1Header = within(grid)
        .getAllByRole('rowheader')
        .find((candidate) => named(candidate, 'seo agency berlin'));
      const row1 = row1Header?.closest('tr');
      if (!row1) throw new Error('No row for seo agency berlin');
      const meridianColIndex = columnIndex(grid, /^Meridian Growth$/);
      const meridianCell = row1.cells[meridianColIndex];
      if (meridianCell === undefined) throw new Error('No meridianCell');
      expect(within(meridianCell).getByText('Not tracked')).toBeInTheDocument();
    } finally {
      server.events.removeAllListeners();
    }
  });

  it('preserves competitor column in URL cols parameter on round trip without flash', async () => {
    const meridianColId = `competitor_${MOCK_ENTITY_IDS.meridian}`;
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), {
      searchParams: `?cols=keyword,current_rank,${meridianColId}`,
      onUrlUpdate: url.onUrlUpdate,
    });
    const grid = await loadedGrid();

    // Meridian Growth header is present
    expect(within(grid).getByRole('columnheader', { name: /^Meridian Growth/ })).toBeInTheDocument();

    // Opens column chooser and confirms Meridian Growth is checked
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const meridianChoice = screen.getByRole('checkbox', { name: 'Meridian Growth' });
    expect(meridianChoice).toBeChecked();

    // Toggling updates cols and preserves competitor column round-trip
    await user.click(meridianChoice);
    await waitFor(() => expect(url.latest().get('cols') ?? '').not.toContain(meridianColId));

    await user.click(meridianChoice);
    await waitFor(() => expect(url.latest().get('cols') ?? '').toContain(meridianColId));
  });

  it('asserts competitor header before entities query resolves without blank-name placeholder', async () => {
    const meridianColId = `competitor_${MOCK_ENTITY_IDS.meridian}`;
    server.use(
      http.get('*/api/v1/workspaces/:workspace_id/projects/:project_id/entities', async () => {
        await delay(500);
        return HttpResponse.json({ data: [] });
      }),
    );
    renderWithProviders(as('viewer'), {
      searchParams: `?cols=keyword,current_rank,${meridianColId}`,
    });
    const grid = await loadedGrid();
    const headers = within(grid).getAllByRole('columnheader');
    const headerTexts = headers.map((h) => h.textContent?.trim()).filter(Boolean);
    expect(headerTexts.some((text) => text === '')).toBe(false);
    expect(headerTexts.some((text) => text?.includes(MOCK_ENTITY_IDS.meridian))).toBe(true);
  });

  it('shows error banner when entities query fails and preserves competitor ids in cols on next toggle', async () => {
    const meridianColId = `competitor_${MOCK_ENTITY_IDS.meridian}`;
    server.use(
      http.get('*/api/v1/workspaces/:workspace_id/projects/:project_id/entities', () => {
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), {
      searchParams: `?cols=keyword,current_rank,${meridianColId}`,
      onUrlUpdate: url.onUrlUpdate,
    });
    await loadedGrid();
    expect(await screen.findByText('The project competitors did not load.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const priorityChoice = screen.getByRole('checkbox', { name: 'Priority' });
    await user.click(priorityChoice);
    await waitFor(() => {
      const cols = url.latest().get('cols') ?? '';
      expect(cols).toContain(meridianColId);
    });
  });
});

describe('Rankings rank filters', () => {
  afterEach(() => server.events.removeAllListeners());

  /** The queries of the list's own reads, newest last (not its count, not the poll for first metrics). */
  function listQueries(): URLSearchParams[] {
    const asked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (request.method !== 'GET' || !url.pathname.endsWith('/tracked-keywords')) return;
      if (url.searchParams.get('limit') === '1' || url.searchParams.get('sort') === '-created_at') return;
      asked.push(url.searchParams);
    });
    return asked;
  }

  type User = ReturnType<typeof renderWithProviders>['user'];

  /** Adds a single choice chip through the field picker, which applies the choice at once. */
  async function choose(user: User, grid: HTMLElement, field: string, option: string): Promise<void> {
    await user.click(screen.getByRole('button', { name: 'Add a filter' }));
    // The grid's own header buttons carry the same names as some fields
    const picker = (await screen.findAllByRole('button', { name: field })).find((button) => !grid.contains(button));
    if (picker === undefined) throw new Error(`The field picker has no ${field}`);
    await user.click(picker);
    await user.click(await screen.findByRole('radio', { name: option }));
  }

  it('sends the places of a bucket to the API, writes it to the URL and keeps the keywords in range', async () => {
    const asked = listQueries();
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await choose(user, grid, 'Rank', '4 to 10');
    await waitFor(() => expect(url.latest().get('rank')).toBe('top10'));
    await waitFor(() =>
      expect(
        asked.some((query) => query.get('filter[rank_gte]') === '4' && query.get('filter[rank_lte]') === '10'),
      ).toBe(true),
    );
    // The table shows one device, desktop unless mobile is chosen
    const within4to10 = fixtureStates().filter(
      ({ device, state }) =>
        device === 'desktop' && state.current.rank !== null && state.current.rank >= 4 && state.current.rank <= 10,
    );
    expect(within4to10.length).toBeGreaterThan(0);
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(within4to10.length));
    const places = visibleColumnTexts(grid, /^Rank$/).map((text) => parseInt(text, 10));
    expect(places.every((place) => place >= 4 && place <= 10)).toBe(true);
    expect(screen.getByRole('button', { name: 'Rank: 4 to 10. Edit filter' })).toBeInTheDocument();
  });

  it('sends Top 3 as places 1 to 3', async () => {
    const asked = listQueries();
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await choose(user, grid, 'Rank', 'Top 3');
    await waitFor(() =>
      expect(
        asked.some((query) => query.get('filter[rank_gte]') === '1' && query.get('filter[rank_lte]') === '3'),
      ).toBe(true),
    );
  });

  it('sends Improved, and keeps the keywords that moved up', async () => {
    const asked = listQueries();
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await choose(user, grid, 'Change', 'Improved');
    await waitFor(() => expect(url.latest().get('chg')).toBe('improved'));
    await waitFor(() => expect(asked.some((query) => query.get('filter[improved]') === 'true')).toBe(true));
    const improved = fixtureStates().filter(({ state }) => (state.change.value ?? 0) > 0);
    expect(improved.length).toBeGreaterThan(0);
    // Two tracked keywords of one keyword (its desktop and mobile) make one row
    await waitFor(() => expect(keywordsIn(grid).length).toBeGreaterThan(0));
    expect(keywordsIn(grid).length).toBeLessThanOrEqual(improved.length);
  });

  it('sends Entered as the new label and Lost as the lost label', async () => {
    const asked = listQueries();
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await choose(user, grid, 'Change', 'Entered');
    await waitFor(() => expect(asked.some((query) => query.get('filter[rank_change_label_in]') === 'new')).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Change: Entered. Edit filter' }));
    await user.click(await screen.findByRole('radio', { name: 'Lost' }));
    await waitFor(() => expect(asked.some((query) => query.get('filter[rank_change_label_in]') === 'lost')).toBe(true));
  });

  it('sends Stale, and keeps the keywords the API flags as stale', async () => {
    const asked = listQueries();
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    // The chip reads "Freshness: Stale", not "Stale: Stale"
    await choose(user, grid, 'Freshness', 'Stale');
    expect(await screen.findByRole('button', { name: 'Freshness: Stale. Edit filter' })).toBeInTheDocument();
    await waitFor(() => expect(asked.some((query) => query.get('filter[is_stale]') === 'true')).toBe(true));
    const stale = fixtureStates().filter(({ state }) => state.is_stale);
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(stale.length));
  });

  it('lists under the Stale filter only rows that show the marker, the failed keyword included', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await choose(user, grid, 'Freshness', 'Stale');
    const stale = fixtureStates().filter(({ state }) => state.is_stale);
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(stale.length));
    expect(keywordsIn(grid)).toContain(textOfKeyword([...FAILED_IDS][0] ?? ''));
    const updated = columnTexts(grid, /^Updated$/);
    expect(updated).toHaveLength(stale.length);
    for (const text of updated) expect(text).toContain('Stale');
    // The Rank cell of each says it too
    for (const text of columnTexts(grid, /^Rank$/)) expect(text).toContain('stale');
  });

  it('applies a rank filter from a link, and sends no filter it does not have', async () => {
    const asked = listQueries();
    renderWithProviders(as('viewer'), { searchParams: '?rank=beyond' });
    const grid = await loadedGrid();
    expect(screen.getByRole('button', { name: 'Rank: Beyond depth. Edit filter' })).toBeInTheDocument();
    const beyond = fixtureStates().filter(({ state }) => state.current.state === 'beyond_depth');
    await waitFor(() => expect(keywordsIn(grid)).toHaveLength(beyond.length));
    expect(asked.every((query) => query.get('filter[rank_is_null]') === 'true')).toBe(true);
    for (const name of ['rank_gte', 'rank_lte', 'improved', 'declined', 'rank_change_label_in', 'is_stale']) {
      expect(asked.some((query) => query.has(`filter[${name}]`))).toBe(false);
    }
  });

  it('keeps the first bucket of a link that names two, and says the other was left out', async () => {
    // The API takes one range of places, so the chip holds one bucket; a spec-form link may name more
    const asked = listQueries();
    const url = urlWrites();
    renderWithProviders(as('viewer'), { searchParams: '?rank=top3,top10', onUrlUpdate: url.onUrlUpdate });
    expect(await screen.findByText('A filter from the link was left out')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Rank: Top 3. Edit filter' })).toBeInTheDocument();
    await waitFor(() => expect(url.latest().get('rank')).toBe('top3'));
    await loadedGrid();
    expect(asked.some((query) => query.get('filter[rank_lte]') === '10')).toBe(false);
    expect(asked.some((query) => query.get('filter[rank_lte]') === '3')).toBe(true);
  });

  it('drops an invalid value of a link with the notice the other chips give, and sends nothing for it', async () => {
    const asked = listQueries();
    const url = urlWrites();
    renderWithProviders(as('viewer'), { searchParams: '?rank=top7&chg=sideways', onUrlUpdate: url.onUrlUpdate });
    expect(await screen.findByText('2 filters from the link were left out')).toBeInTheDocument();
    await waitFor(() => expect(url.latest().has('rank') || url.latest().has('chg')).toBe(false));
    await loadedGrid();
    expect(asked.some((query) => [...query.keys()].some((key) => /rank_|improved|declined/.test(key)))).toBe(false);
  });

  it('chooses SERP feature: Video, sends filter[feature_present]=video and writes feat=video to the URL', async () => {
    const asked = listQueries();
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await choose(user, grid, 'SERP feature', 'Video');
    await waitFor(() => expect(asked.some((query) => query.get('filter[feature_present]') === 'video')).toBe(true));
    await waitFor(() => expect(url.latest().get('feat')).toBe('video'));
  });

  it('drops an unknown feature code from a link with a notice', async () => {
    const asked = listQueries();
    const url = urlWrites();
    renderWithProviders(as('viewer'), { searchParams: '?feat=image_pack', onUrlUpdate: url.onUrlUpdate });
    expect(await screen.findByText('A filter from the link was left out')).toBeInTheDocument();
    await waitFor(() => expect(url.latest().has('feat')).toBe(false));
    await loadedGrid();
    expect(asked.some((query) => query.has('filter[feature_present]'))).toBe(false);
  });

  it('chooses AI Overview: Cited, sends filter[aio_state]=present_cited and keeps only matching rows', async () => {
    const asked = listQueries();
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(screen.getByRole('button', { name: 'Add a filter' }));
    const picker = (await screen.findAllByRole('button', { name: 'Google AI Overview' })).find(
      (button) => !grid.contains(button),
    );
    if (picker === undefined) throw new Error('The field picker has no AI Overview');
    await user.click(picker);
    await user.click(await screen.findByRole('checkbox', { name: 'Cited' }));
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(asked.some((query) => query.get('filter[aio_state]') === 'present_cited')).toBe(true));
    await waitFor(() => expect(url.latest().get('aio')).toBe('present_cited'));
    await waitFor(() => {
      const texts = keywordsIn(grid);
      expect(texts.length).toBeGreaterThan(0);
      expect(
        texts.every((text) => {
          const item = fixtureStates().find((candidate) => candidate.text === text);
          return item?.state.aio.state === 'present_cited';
        }),
      ).toBe(true);
    });
  });

  it('marks a keyword whose ranking URL does not match its target and filters by target URL match', async () => {
    const asked = listQueries();
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();

    const mismatchRow = within(grid)
      .getAllByRole('rowheader')
      .find((candidate) => named(candidate, 'website seo audit'));
    expect(mismatchRow).toBeDefined();
    if (!mismatchRow) throw new Error('No mismatch row found');
    const icon = mismatchRow.querySelector('svg.text-warning-text');
    expect(icon).toBeInTheDocument();
    expect(mismatchRow).toHaveAccessibleDescription(/Ranks with \/blog\/local-seo, not the target \/audits\./);

    await choose(user, grid, 'Target URL', 'Ranks with another URL');
    await waitFor(() => expect(asked.some((query) => query.get('filter[target_url_match]') === 'false')).toBe(true));
    await waitFor(() => expect(url.latest().get('tmatch')).toBe('mismatch'));
    await waitFor(() => {
      const texts = keywordsIn(grid);
      expect(texts.length).toBeGreaterThan(0);
      expect(
        texts.every((text) => {
          const item = fixtureStates().find((candidate) => candidate.text === text);
          return item?.state.target_url_match === false;
        }),
      ).toBe(true);
    });
  });
});

describe('Rankings summary strip', () => {
  afterEach(() => server.events.removeAllListeners());

  it('is absent in the Archived view', async () => {
    renderWithProviders(as('viewer'), { searchParams: '?archived=true' });
    await loadedGrid();
    expect(screen.queryByText('Summary for the filtered keywords')).toBeNull();
  });

  it('is absent when the project tracks nothing yet', async () => {
    renderWithProviders(as('viewer', cleanstart.project_id));
    expect(await screen.findByRole('heading', { name: 'No keywords tracked yet' })).toBeInTheDocument();
    expect(screen.queryByText('Summary for the filtered keywords')).toBeNull();
  });

  it('follows a filter change', async () => {
    const stripAsked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (
        request.method === 'GET' &&
        url.pathname.endsWith('/tracked-keywords') &&
        url.searchParams.get('limit') === '1'
      ) {
        stripAsked.push(url.searchParams);
      }
    });

    renderWithProviders(as('viewer'), { searchParams: '?dev=mobile' });
    await loadedGrid();

    // One read carries the list's filters (the device shown) and asks for the six counts
    await waitFor(() => {
      expect(
        stripAsked.some((query) => query.get('filter[device]') === 'mobile' && query.get('include') === 'counts'),
      ).toBe(true);
    });
  });

  it('counts the device shown, while the list reads both devices of every keyword', async () => {
    const listAsked: URLSearchParams[] = [];
    const stripAsked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (request.method !== 'GET' || !url.pathname.endsWith('/tracked-keywords')) return;
      // The project's own count (one row, no filter) is not the strip's
      if (url.searchParams.get('limit') === '1') {
        if ([...url.searchParams.keys()].some((key) => key.startsWith('filter['))) stripAsked.push(url.searchParams);
      } else if (url.searchParams.get('sort') !== '-created_at') listAsked.push(url.searchParams);
    });

    renderWithProviders(as('viewer'), { searchParams: '?dev=mobile' });
    await loadedGrid();

    await waitFor(() => expect(stripAsked.length).toBeGreaterThanOrEqual(1));
    expect(stripAsked.every((query) => query.get('filter[device]') === 'mobile')).toBe(true);
    expect(listAsked.length).toBeGreaterThan(0);
    expect(listAsked.every((query) => !query.has('filter[device]'))).toBe(true);
  });

  it('ignores the search query in server mode and reads its counts from the strip', async () => {
    answerAsMany({ total: 12_000 });
    const stripAsked: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (
        request.method === 'GET' &&
        url.pathname.endsWith('/tracked-keywords') &&
        url.searchParams.get('limit') === '1'
      ) {
        stripAsked.push(url.searchParams);
      }
    });

    const { user } = renderWithProviders(as('viewer'));
    await loadedGrid();
    expect(screen.getByLabelText('Summary for the filtered keywords')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: /Search/ }), 'audit');
    await waitFor(() => {
      expect(stripAsked.length).toBeGreaterThan(0);
      expect(stripAsked.every((query) => !query.has('filter[q]'))).toBe(true);
    });
    expect(screen.getByLabelText('Summary for the filtered keywords')).toBeInTheDocument();
  });
});

describe('Rankings Add menu', () => {
  it('opens the import from the menu of Add keywords for a member who may import', async () => {
    const onImportOpenChange = vi.fn<(open: boolean) => void>();
    const { user } = renderWithProviders(as('editor', undefined, { onImportOpenChange }));
    await loadedGrid();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add keywords' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(2);
    await user.click(screen.getByRole('menuitem', { name: 'Import from a file' }));
    expect(onImportOpenChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('lists only Add keywords for a member who may not import', async () => {
    const { user } = renderWithProviders(as('editor', undefined, { withoutPermissions: ['imports:write'] }));
    await loadedGrid();
    await user.click(screen.getByRole('button', { name: 'Add keywords' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'Add keywords' })).toBeInTheDocument();
  });

  it('lists only the import for a member who may import and not write', async () => {
    const { user } = renderWithProviders(as('editor', undefined, { withoutPermissions: ['keywords:write'] }));
    await loadedGrid();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findAllByRole('menuitem')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'Import from a file' })).toBeInTheDocument();
  });

  it('shows no Add button to a viewer', async () => {
    renderWithProviders(as('viewer'));
    await loadedGrid();
    expect(screen.queryByRole('button', { name: 'Add keywords' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  });
});

describe('Rankings link to the keyword page', () => {
  const PAGE_OF = /^\/digibranders\/fynix\/seo\/keywords\/([0-9a-f-]{36})$/;
  const rowHeaderOf = (grid: HTMLElement, keyword: string): HTMLElement => {
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((cell) => cell.querySelector('.truncate')?.textContent === keyword);
    if (header === undefined) throw new Error(`No row for ${keyword}`);
    return header;
  };

  beforeEach(() => {
    router.push.mockClear();
  });
  // The spy on window.open goes whether the test passed or not
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens the page of the keyword from Open page in the inspector, and the inspector id is the page id', async () => {
    const url = urlWrites();
    const { user } = renderWithProviders(as('editor'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(rowHeaderOf(grid, 'seo agency'));
    await waitFor(() => expect(url.latest().get('inspect')).toMatch(/^keyword:/));
    const id = url.latest().get('inspect')?.replace('keyword:', '');
    await user.click(await screen.findByRole('button', { name: 'Open page' }));
    expect(router.push).toHaveBeenCalledOnce();
    const path = router.push.mock.calls[0]?.[0] ?? '';
    expect(path).toMatch(PAGE_OF);
    expect(PAGE_OF.exec(path)?.[1]).toBe(id);
  });

  it('asks before it leaves unsaved changes for the page, and goes only when they are discarded', async () => {
    const { user } = renderWithProviders(as('editor'));
    const grid = await loadedGrid();
    await user.click(rowHeaderOf(grid, 'seo agency'));
    const inspector = await screen.findByRole('complementary', { name: 'seo agency' });
    await user.click(await within(inspector).findByRole('button', { name: 'Edit Tracking' }));
    await user.type(within(inspector).getByRole('textbox', { name: /Target URL/ }), 'https://fynix.io/x');
    await user.click(within(inspector).getByRole('button', { name: 'Open page' }));
    const question = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' });
    expect(router.push).not.toHaveBeenCalled();
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(router.push).not.toHaveBeenCalled();
    await user.click(within(inspector).getByRole('button', { name: 'Open page' }));
    await user.click(
      within(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    expect(router.push).toHaveBeenCalledOnce();
    expect(router.push.mock.calls[0]?.[0]).toMatch(PAGE_OF);
  });

  it('opens the page in a new tab on a Ctrl click on a row, and leaves this tab as it was', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.keyboard('{Control>}');
    await user.click(rowHeaderOf(grid, 'seo agency'));
    await user.keyboard('{/Control}');
    expect(open).toHaveBeenCalledOnce();
    const [target, name, features] = open.mock.calls[0] ?? [];
    expect(String(target)).toMatch(PAGE_OF);
    expect(name).toBe('_blank');
    expect(features).toBe('noopener');
    // No inspector in this tab, and no navigation
    expect(url.latest().has('inspect')).toBe(false);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens the page in a new tab on a middle click, and leaves this tab as it was', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.pointer({ keys: '[MouseMiddle]', target: rowHeaderOf(grid, 'seo agency') });
    expect(open).toHaveBeenCalledOnce();
    const [target, name, features] = open.mock.calls[0] ?? [];
    expect(String(target)).toMatch(PAGE_OF);
    expect(name).toBe('_blank');
    expect(features).toBe('noopener');
    expect(url.latest().has('inspect')).toBe(false);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens the same page on a Cmd click as on a Ctrl click', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await user.keyboard('{Meta>}');
    await user.click(rowHeaderOf(grid, 'seo agency'));
    await user.keyboard('{/Meta}');
    expect(open).toHaveBeenCalledOnce();
    expect(String(open.mock.calls[0]?.[0])).toMatch(PAGE_OF);
  });

  it('still opens the inspector on a plain click, and opens no page', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const url = urlWrites();
    const { user } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const grid = await loadedGrid();
    await user.click(rowHeaderOf(grid, 'seo agency'));
    await waitFor(() => expect(url.latest().get('inspect')).toMatch(/^keyword:/));
    expect(await screen.findByRole('complementary', { name: 'seo agency' })).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('The keyword drawer lays over the table', () => {
  const headerOf = (grid: HTMLElement, keyword: string): HTMLElement => {
    const header = within(grid)
      .getAllByRole('rowheader')
      .find((cell) => cell.querySelector('.truncate')?.textContent === keyword);
    if (header === undefined) throw new Error(`No row for ${keyword}`);
    return header;
  };
  const rowOf = (header: HTMLElement): HTMLElement => {
    const row = header.closest<HTMLElement>('[role="row"]');
    if (row === null) throw new Error('The row header is in no row');
    return row;
  };
  /** The class and inline style of the grid and every ancestor: a drawer that took room from the table changes one. */
  const layoutAround = (grid: HTMLElement): string[] => {
    const layout: string[] = [];
    for (let node: HTMLElement | null = grid; node !== null && node !== document.body; node = node.parentElement) {
      layout.push(`${node.className}|${node.getAttribute('style') ?? ''}`);
    }
    return layout;
  };
  const tableGrid = (): HTMLElement => screen.getByRole('grid', { name: 'Tracked keywords' });

  it('opens a keyword over the table without narrowing it', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    const before = layoutAround(grid);
    await user.click(headerOf(grid, 'seo agency'));
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    expect(drawer).toHaveClass('fixed');
    expect(layoutAround(tableGrid())).toEqual(before);
  });

  it('swaps the drawer when another row is clicked, with one aside throughout', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await user.click(headerOf(grid, 'seo agency'));
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    expect(rowOf(headerOf(grid, 'seo agency'))).toHaveAttribute('aria-current', 'true');
    await user.click(headerOf(tableGrid(), 'backlink checker'));
    await waitFor(() => expect(drawer).toHaveAccessibleName('backlink checker'));
    expect(screen.getAllByRole('complementary')).toEqual([drawer]);
    expect(rowOf(headerOf(tableGrid(), 'backlink checker'))).toHaveAttribute('aria-current', 'true');
    expect(rowOf(headerOf(tableGrid(), 'seo agency'))).not.toHaveAttribute('aria-current');
  });

  it('asks before a row click replaces a drawer with unsaved edits', async () => {
    const { user } = renderWithProviders(as('editor'));
    const grid = await loadedGrid();
    await user.click(headerOf(grid, 'seo agency'));
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    await user.click(await within(drawer).findByRole('button', { name: 'Edit Tracking' }));
    await user.type(within(drawer).getByRole('textbox', { name: /Target URL/ }), 'https://fynix.io/x');
    await user.click(headerOf(tableGrid(), 'backlink checker'));
    const question = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' });
    expect(drawer).toHaveAccessibleName('seo agency');
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(within(drawer).getByRole('textbox', { name: /Target URL/ })).toHaveValue('https://fynix.io/x');
    await user.click(headerOf(tableGrid(), 'backlink checker'));
    await user.click(
      within(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    await waitFor(() => expect(drawer).toHaveAccessibleName('backlink checker'));
    expect(within(drawer).queryByRole('textbox', { name: /Target URL/ })).toBeNull();
  });

  it('steps with ArrowDown and ArrowUp from the title and keeps the "N of M" line', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const grid = await loadedGrid();
    await user.click(headerOf(grid, 'seo agency'));
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    expect(within(drawer).getByText(/^1 of \d+$/)).toBeInTheDocument();
    await waitFor(() => expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(drawer).toHaveAccessibleName('backlink checker'));
    expect(within(drawer).getByText(/^2 of \d+$/)).toBeInTheDocument();
    await user.keyboard('{ArrowUp}');
    await waitFor(() => expect(drawer).toHaveAccessibleName('seo agency'));
    expect(within(drawer).getByText(/^1 of \d+$/)).toBeInTheDocument();
  });

  it('asks before ArrowDown leaves a keyword with unsaved edits', async () => {
    const { user } = renderWithProviders(as('editor'));
    const grid = await loadedGrid();
    await user.click(headerOf(grid, 'seo agency'));
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    await user.click(await within(drawer).findByRole('button', { name: 'Edit Tracking' }));
    await user.type(within(drawer).getByRole('textbox', { name: /Target URL/ }), 'https://fynix.io/x');
    await user.click(within(drawer).getByRole('heading', { level: 2 }));
    await user.keyboard('{ArrowDown}');
    await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' });
    expect(drawer).toHaveAccessibleName('seo agency');
  });

  it('returns focus to the row of the keyword when Escape closes its drawer', async () => {
    // Opened by the link: the test URL cannot go "back", so Close replaces the URL, as it does for a shared link
    const tracked = mockId(
      'tracked',
      KEYWORD_TABLE.findIndex((row) => row.text === 'seo agency' && row.device === 'desktop') + 1,
    );
    const { user } = renderWithProviders(as('viewer'), { searchParams: `?inspect=keyword:${tracked}` });
    const drawer = await screen.findByRole('complementary', { name: 'seo agency' });
    await loadedGrid();
    await waitFor(() => expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await waitFor(() => expect(headerOf(tableGrid(), 'seo agency')).toHaveFocus());
  });
});

/** While true, pages after the first answer after 300 ms. */
let slowPages = false;

const answerAsMany = (options: { total: number; pages?: number; failSecond?: () => boolean }): URLSearchParams[] =>
  answerTrackedAsMany({ ...options, slow: () => slowPages });
