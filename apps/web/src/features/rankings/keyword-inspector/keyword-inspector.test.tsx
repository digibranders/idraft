import { screen, waitFor, within } from '@testing-library/react';
import { getResponse, http, HttpResponse } from 'msw';
import type { UrlUpdateEvent } from 'nuqs/adapters/testing';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { DETAIL, GROUP_MEMBERS_REMOVE } from './inspector-queries';
import { useKeywordCountries } from '../keyword-countries';
import { MOCK_WORKSPACE } from '@/mocks/fixtures';
import { mockId } from '@/mocks/mock-ids';
import { handlers } from '@/mocks/handlers';
import { invalidField, mswPath, problem } from '@/mocks/respond';
import { RANK_HISTORY } from '@/test/api-shapes';
import { axe } from '@/test/axe';
import { readChartTokens, type ChartTokens } from '@/lib/design/read-tokens';
import { server } from '@/test/msw';
import {
  fynix,
  keywordsIn,
  loadedGrid,
  rankingsAs as as,
  restoreWideScreen,
  stubWideScreen,
} from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

// jsdom has no canvas: the chart's frame, legend and table view are what these tests read
const echartOptions: Record<string, unknown>[] = [];
vi.mock('@/components/app/chart/echart', () => ({
  EChart: ({ option }: { option: ((tokens: ChartTokens) => Record<string, unknown>) | Record<string, unknown> }) => {
    const opt = typeof option === 'function' ? option(readChartTokens()) : option;
    echartOptions.push(opt);
    return <div data-testid="echart-canvas" />;
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/fynix/seo/keywords',
}));

function latestRankChartOption(): Record<string, unknown> | undefined {
  return [...echartOptions]
    .reverse()
    .find((opt) => (opt.yAxis as Record<string, unknown> | undefined)?.inverse === true);
}

beforeEach(() => {
  stubWideScreen();
  echartOptions.length = 0;
});
afterEach(restoreWideScreen);

/** The query strings the screen wrote, newest last. */
function urlWrites(): { onUrlUpdate: (event: UrlUpdateEvent) => void; latest: () => URLSearchParams } {
  const writes: string[] = [];
  return {
    onUrlUpdate: (event) => writes.push(event.queryString),
    latest: () => new URLSearchParams(writes.at(-1) ?? ''),
  };
}

/** How many times the list of keywords (not its poll, not its count) was read. */
function countListReads(): () => number {
  let reads = 0;
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== 'GET' || !url.pathname.endsWith('/tracked-keywords')) return;
    if (url.searchParams.get('limit') === '1' || url.searchParams.get('sort') === '-created_at') return;
    reads += 1;
  });
  return () => reads;
}

/** The Priority cell of a keyword's row in the grid. */
function priorityInRow(keyword: string): string | undefined {
  const grid = screen.getByRole('grid', { name: 'Tracked keywords' });
  const header = within(grid)
    .getAllByRole('rowheader')
    .find((cell) => cell.querySelector('.truncate')?.textContent === keyword);
  const row = header?.closest('[role="row"]');
  if (row === null || row === undefined) return undefined;
  const columns = within(grid)
    .getAllByRole('columnheader')
    .map((column) => column.textContent ?? '');
  const index = columns.findIndex((name) => /^Priority/.test(name));
  return [...row.children][index]?.textContent ?? undefined;
}

/** The keyword counts of the countries in use, as a screen that shows them reads them. */
function CountryCounts(): ReactElement {
  const { countries } = useKeywordCountries({ workspaceId: MOCK_WORKSPACE.workspace_id, projectId: fynix.project_id });
  return <p data-testid="country-counts">{countries.map((country) => country.keywordCount).join(',')}</p>;
}

const inspectorOf = (keyword: string): Promise<HTMLElement> =>
  screen.findByRole('complementary', { name: keyword }, { timeout: 3000 });
const section = (inspector: HTMLElement, title: string): HTMLElement => {
  const heading = within(inspector).getByRole('heading', { level: 3, name: title });
  const card = heading.closest('section');
  if (card === null) throw new Error(`No section ${title}`);
  return card;
};

/** Opens a keyword from its row, the way a person does: a click on the keyword. */
async function openFromRow(
  user: ReturnType<typeof renderWithProviders>['user'],
  keyword: string,
): Promise<HTMLElement> {
  const grid = await loadedGrid();
  const cell = within(grid)
    .getAllByRole('rowheader')
    .find((header) => header.querySelector('.truncate')?.textContent === keyword);
  if (cell === undefined) throw new Error(`No row for ${keyword}`);
  await user.click(cell);
  return inspectorOf(keyword);
}

/** Opens "Edit tracking settings" from the More menu of the open keyword. */
async function openTracking(
  user: ReturnType<typeof renderWithProviders>['user'],
  inspector: HTMLElement,
  keyword = 'seo agency',
): Promise<HTMLElement> {
  await user.click(within(inspector).getByRole('button', { name: `More actions for ${keyword}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Edit tracking settings' }));
  return screen.findByRole('dialog', { name: 'Edit tracking settings' });
}

describe('The keyword inspector', () => {
  it('opens from a row with the keyword’s scope, metrics, months and settings', async () => {
    const url = urlWrites();
    const { user, container } = renderWithProviders(as('viewer'), { onUrlUpdate: url.onUrlUpdate });
    const inspector = await openFromRow(user, 'seo agency');
    await waitFor(() => expect(url.latest().get('inspect')).toMatch(/^keyword:/));
    expect(within(inspector).getByText('United States · Desktop')).toBeInTheDocument();
    expect(within(inspector).getByText('Google · English')).toBeInTheDocument();
    expect(within(inspector).getByText('1 of 57')).toBeInTheDocument();
    const metrics = within(inspector).getByRole('group', { name: 'Metrics for this keyword' });
    expect(await within(metrics).findByText('33,100')).toBeInTheDocument();
    expect(within(metrics).getByText('$24.10')).toBeInTheDocument();
    expect(within(metrics).getByText('High competition')).toBeInTheDocument();
    expect(await within(inspector).findByText(/^12 months · DataForSEO Labs/)).toBeInTheDocument();
    // Tracking settings are not a card: they open from the More menu
    expect(within(inspector).queryByText('Tracking')).toBeNull();
    expect(within(inspector).getByRole('heading', { name: 'Competitors' })).toBeInTheDocument();
    // Groups show as a chip in the header and the history is not a card: a keyword in no group has no chip
    expect(within(inspector).queryByText('Groups and tags')).toBeNull();
    expect(within(inspector).queryByText('Configuration history')).toBeNull();
    expect(within(inspector).queryByRole('button', { name: /^Groups: / })).toBeNull();
    // A viewer reads: no Edit, and no action of the keyword in the More menu
    expect(within(inspector).queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    // The whole screen with an open inspector, then axe over all of it: slow when the suite runs in parallel
  }, 15_000);

  it('has Overview and Notes, and a note added there is counted on the tab', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    const tabs = within(within(inspector).getByRole('tablist', { name: 'Keyword sections' })).getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveAccessibleName('Overview');
    expect(tabs[1]).toHaveAccessibleName('Notes');

    await user.click(tabs[1] as HTMLElement);
    await user.type(
      await within(inspector).findByRole('combobox', { name: 'Add a note to seo agency' }),
      'Checked the title tag.',
    );
    await user.click(within(inspector).getByRole('button', { name: 'Add note' }));
    expect(await within(inspector).findByText('Checked the title tag.')).toBeVisible();
    await waitFor(() => expect(within(inspector).getByRole('tab', { name: /^Notes/ })).toHaveAccessibleName(/1$/));
  }, 15_000);

  it('steps with J and K in the table’s order', async () => {
    const { user } = renderWithProviders(as('viewer'));
    await openFromRow(user, 'seo agency');
    await user.keyboard('j');
    const next = await inspectorOf('backlink checker');
    expect(within(next).getByText('2 of 57')).toBeInTheDocument();
    await user.keyboard('k');
    expect(await inspectorOf('seo agency')).toBeInTheDocument();
  });

  it('keeps Open page in the header, beside Close and the keyword’s More actions', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    expect(within(inspector).getByRole('button', { name: 'Open page' })).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: /^More actions/ })).toBeInTheDocument();
  });

  it('saves the tracking settings from the More menu, and the row follows', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    const dialog = await openTracking(user, inspector);
    await user.type(within(dialog).getByRole('textbox', { name: /Target URL/ }), 'not a url');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/starts with http/)).toBeInTheDocument();
    await user.clear(within(dialog).getByRole('textbox', { name: /Target URL/ }));
    await user.type(within(dialog).getByRole('textbox', { name: /Target URL/ }), 'https://fynix.io/agency');
    await user.click(within(dialog).getByRole('combobox', { name: 'Priority' }));
    await user.click(await screen.findByRole('option', { name: '3' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Tracking settings saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit tracking settings' })).toBeNull());
    // The saved values are what the dialog opens with next
    const again = await openTracking(user, inspector);
    expect(within(again).getByRole('textbox', { name: /Target URL/ })).toHaveValue('https://fynix.io/agency');
  });

  it('shows a saved value in the keyword’s row without reading the whole list again', async () => {
    const listReads = countListReads();
    const { user } = renderWithProviders(as('editor'), { searchParams: '?cols=keyword,priority' });
    const inspector = await openFromRow(user, 'seo agency');
    const before = listReads();
    expect(priorityInRow('seo agency')).toBe('1');
    const dialog = await openTracking(user, inspector);
    await user.click(within(dialog).getByRole('combobox', { name: 'Priority' }));
    await user.click(await screen.findByRole('option', { name: '3' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit tracking settings' })).toBeNull());
    await waitFor(() => expect(priorityInRow('seo agency')).toBe('3'));
    expect(listReads()).toBe(before);
  });

  it('reads the list again when the saved keyword no longer matches its filters', async () => {
    const listReads = countListReads();
    const { user } = renderWithProviders(as('editor'), { searchParams: '?prio=..1' });
    const inspector = await openFromRow(user, 'seo agency');
    const before = listReads();
    const dialog = await openTracking(user, inspector);
    await user.click(within(dialog).getByRole('combobox', { name: 'Priority' }));
    await user.click(await screen.findByRole('option', { name: '3' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit tracking settings' })).toBeNull());
    // The filter says priority 1 at most: the row is gone from the list, which was read again
    await waitFor(() => expect(listReads()).toBeGreaterThan(before));
    await waitFor(() =>
      expect(keywordsIn(screen.getByRole('grid', { name: 'Tracked keywords' }))).not.toContain('seo agency'),
    );
  });

  it('asks before the tracking dialog drops unsaved changes', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    const dialog = await openTracking(user, inspector);
    await user.type(within(dialog).getByRole('textbox', { name: /Target URL/ }), 'https://fynix.io/x');
    await user.keyboard('{Escape}');
    const question = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' });
    await user.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(within(dialog).getByRole('textbox', { name: /Target URL/ })).toHaveValue('https://fynix.io/x');
    await user.keyboard('{Escape}');
    await user.click(
      within(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit tracking settings' })).toBeNull());
  });

  it('offers no tracking settings to a viewer', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    expect(screen.queryByRole('menuitem', { name: 'Edit tracking settings' })).toBeNull();
  });

  it('shows a read-only group chip to a viewer, and none for a keyword in no group', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo audit');
    const chip = await within(inspector).findByLabelText('Groups: Services/SEO audits');
    await user.click(chip);
    expect(screen.queryByRole('dialog', { name: 'Groups' })).toBeNull();
  });

  it('files the keyword in another group from the chip, and the chip follows', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo audit');
    await user.click(
      await within(inspector).findByRole('button', { name: 'Groups: Services/SEO audits. Change groups' }),
    );
    await user.type(await screen.findByRole('combobox', { name: 'Groups' }), 'Brand');
    await user.click(await screen.findByRole('option', { name: 'Brand' }));
    // The list stays open for more choices; Escape closes it and leaves the picker open
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const chip = await within(inspector).findByRole('button', { name: /^Groups: .*Brand.*Change groups$/ });
    expect(chip).toHaveAccessibleName(/Services\/SEO audits/);
    expect(chip).toHaveTextContent(/\+1$/);
  });

  it('lists the brands that rank for the keyword in the Competitors card, with no Edit button', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    const competitors = section(inspector, 'Competitors');
    expect(await within(competitors).findByText('Rankforge')).toBeInTheDocument();
    expect(within(competitors).queryByRole('button', { name: /Edit/ })).toBeNull();
    expect(within(competitors).queryByText(/Rank checks compare/)).toBeNull();
  });

  it('changes the depth profile through its dialog', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change depth profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change depth profile' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Depth profile' }));
    await user.click(await screen.findByRole('option', { name: /^Full/ }));
    await user.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Competitive term');
    await user.click(within(dialog).getByRole('button', { name: 'Change depth' }));
    expect(await screen.findByText('Depth profile changed')).toBeInTheDocument();
    expect(within(inspector).getByText('Depth: Full')).toBeInTheDocument();
  });

  it('returns focus to the inspector’s More actions button when the depth dialog is cancelled', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change depth profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change depth profile' });
    expect(await axe(document.body)).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Change depth profile' })).toBeNull());
    expect(within(inspector).getByRole('button', { name: 'More actions for seo agency' })).toHaveFocus();
  });

  it('offers Full only: weekly and the shallow profiles are no longer offered, nor the one a later step builds', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change depth profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change depth profile' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Depth profile' }));
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent ?? '');
    // A scheduled check that is not daily reads the top 100 for every profile (42251e538), so Full is the one profile offered
    // and the keyword's own profile (Standard here) stays on the list so the field can show it
    expect(options.map((text) => text.split(/\s/)[0])).toEqual(['Full', 'Standard']);
    expect(options.some((text) => /^(Light|Deep|Weekly)/.test(text))).toBe(false);
    expect(options.some((text) => /Until own match/.test(text))).toBe(false);
  });

  it('puts a depth profile the API does not offer yet on the field, not in a general failure', async () => {
    server.use(
      http.patch(mswPath(DETAIL), ({ request }) =>
        invalidField(request, 'depth_profile', 'depth_profile_not_available', 'Not available yet.'),
      ),
    );
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change depth profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change depth profile' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Depth profile' }));
    await user.click(await screen.findByRole('option', { name: /^Full/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Change depth' }));
    expect(
      await within(dialog).findByText('This depth profile is not available yet. Choose another.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/could not be saved/i)).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Change depth profile' })).toBeInTheDocument();
  });

  it('archives the keyword with an undo', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive keyword' }));
    expect(await screen.findByText('1 keyword archived')).toBeInTheDocument();
    // It left the active list, so the inspector says the filters hide it
    expect(await within(inspector).findByText('Hidden by the current filters')).toBeInTheDocument();
    expect(within(inspector).getByText('Archived')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('1 keyword unarchived')).toBeInTheDocument();
    await waitFor(() => expect(within(inspector).queryByText('Archived')).toBeNull());
  });

  it('reads the countries in use again after an archive and after its undo', async () => {
    const countsOf = (): string => screen.getByTestId('country-counts').textContent ?? '';
    const { user } = renderWithProviders(
      <>
        {as('editor')}
        <CountryCounts />
      </>,
    );
    const inspector = await openFromRow(user, 'seo agency');
    await waitFor(() => expect(countsOf()).not.toBe(''));
    const before = countsOf();
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive keyword' }));
    await waitFor(() => expect(countsOf()).not.toBe(before));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(countsOf()).toBe(before));
  });

  it('says what to do when archiving fails: try again', async () => {
    server.use(http.patch(mswPath(DETAIL), () => new HttpResponse('Bad gateway', { status: 502 })));
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.click(within(inspector).getByRole('button', { name: 'More actions for seo agency' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive keyword' }));
    expect((await screen.findAllByText('The keyword was not archived')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Try again.').length).toBeGreaterThan(0);
  });

  it('returns focus to the More actions button when the tracking dialog is cancelled', async () => {
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo agency');
    const dialog = await openTracking(user, inspector);
    expect(within(dialog).getByRole('textbox', { name: /Target URL/ })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit tracking settings' })).toBeNull());
    expect(within(inspector).getByRole('button', { name: 'More actions for seo agency' })).toHaveFocus();
  });

  it('says the keyword is hidden when the search leaves it out of the table', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    await user.type(screen.getByRole('searchbox', { name: /Search/ }), 'agentur');
    expect(await within(inspector).findByText('Hidden by the current filters')).toBeInTheDocument();
  });

  it('says when only some of the groups were saved', async () => {
    server.use(
      http.post(mswPath(GROUP_MEMBERS_REMOVE), ({ request }) => problem(request, 'rate_limited', { retry_after: 30 })),
    );
    const { user } = renderWithProviders(as('editor'));
    const inspector = await openFromRow(user, 'seo audit');
    await user.click(
      await within(inspector).findByRole('button', { name: 'Groups: Services/SEO audits. Change groups' }),
    );
    await user.type(await screen.findByRole('combobox', { name: 'Groups' }), 'Brand');
    await user.click(await screen.findByRole('option', { name: 'Brand' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Remove Services/SEO audits' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Some of the changes were saved and some were not. Save again to finish.'),
    ).toBeInTheDocument();
  });

  it('names the inspector of a keyword that is not known by its type, and focuses that title, never an empty one', async () => {
    renderWithProviders(as('viewer'), { searchParams: `?inspect=keyword:${mockId('tracked', 9999)}` });
    const inspector = await screen.findByRole('complementary', { name: 'Keyword' });
    expect(within(inspector).getByRole('heading', { level: 2, name: 'Keyword' })).toHaveFocus();
  });

  it('gives a keyword that did not load a reason that is true when nothing else is shown', async () => {
    server.use(http.get(mswPath(DETAIL), () => new HttpResponse('Bad gateway', { status: 502 })));
    renderWithProviders(as('viewer'), { searchParams: `?inspect=keyword:${mockId('tracked', 9999)}` });
    const inspector = await screen.findByRole('complementary', { name: 'Keyword' });
    expect(
      await within(inspector).findByText('This keyword did not load', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(within(inspector).getByText('The server did not answer. Try again in a moment.')).toBeInTheDocument();
    expect(within(inspector).queryByText(/rest of the keyword/)).toBeNull();
  }, 10_000);

  it('says so when the keyword of a link does not exist', async () => {
    renderWithProviders(as('viewer'), { searchParams: `?inspect=keyword:${mockId('tracked', 9999)}` });
    expect(
      await screen.findByText('This keyword does not exist or you do not have access to it.', undefined, {
        timeout: 3000,
      }),
    ).toBeInTheDocument();
  });

  it('shows rank history with own and competitor series, table view, pending empty state, and error handling', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    const historyHeading = within(inspector).getByRole('heading', { level: 3, name: 'Rank history' });
    const historyCard = historyHeading.closest('section');
    expect(historyCard).not.toBeNull();
    if (!historyCard) throw new Error('Rank history section not found');
    expect(within(historyCard).getByText(/^Last 90 days · \d+ checks, \d+ ranked/)).toBeInTheDocument();

    expect(within(historyCard).getByRole('img', { name: 'Rank history' })).toHaveAccessibleDescription(
      /^Organic rank of Fynix \(you\) over the last 90 days/,
    );

    await waitFor(() => expect(latestRankChartOption()).toBeDefined());
    const rankOption = latestRankChartOption();
    if (!rankOption) throw new Error('Rank chart option not found');
    const yAxis = rankOption.yAxis as Record<string, unknown>;
    expect(yAxis).toMatchObject({ inverse: true, min: 1 });
    expect(yAxis.max).toBeGreaterThanOrEqual(20);
    const series = (rankOption.series as Array<Record<string, unknown>>) ?? [];
    const firstSeries = series[0];
    expect(firstSeries).toBeDefined();
    const markLine = firstSeries?.markLine as { data: Array<{ yAxis: number; name: string }> };
    expect(markLine.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ yAxis: 3 }), expect.objectContaining({ yAxis: 10 })]),
    );

    await user.click(within(historyCard).getByRole('button', { name: 'Table' }));
    const table = within(historyCard).getByRole('table', { name: 'Rank history' });
    expect(within(table).getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Fynix (you)' })).toBeInTheDocument();
    const rowHeaders = within(table).getAllByRole('rowheader');
    expect(rowHeaders.length).toBeGreaterThan(1);
    expect(rowHeaders[0]).toHaveAttribute('scope', 'row');
    expect(rowHeaders[0]?.textContent).toBeTruthy();
  });

  it('renders one-point beyond-depth rank history with table dates, empty cell, and non-collapsing markArea', async () => {
    const RANK_HISTORY_PATH = mswPath(
      '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/rank-history',
    );
    server.use(
      http.get(RANK_HISTORY_PATH, () =>
        HttpResponse.json({
          data: {
            tracked_keyword_id: mockId('tracked', 1),
            window: { from: '2026-10-01', to: '2026-10-01', timezone: 'UTC' },
            summary: { checks: 1, ranked_checks: 0, beyond_depth_checks: 1, failed_checks: 0, average_rank: null },
            series: [
              {
                entity: {
                  entity_id: 'own',
                  canonical_name: 'Fynix',
                  entity_type: 'organization',
                  role: 'own',
                  color_index: null,
                },
                points: [
                  {
                    state: 'beyond_depth',
                    rank: null,
                    absolute_rank: null,
                    date: '2026-10-01',
                    observed_at: '2026-10-01T12:00:00Z',
                    depth_requested: 20,
                    serp_snapshot_id: null,
                    url_id: null,
                  },
                ],
              },
            ],
            bands: [
              {
                entity_id: 'own',
                from: '2026-10-01',
                to: '2026-10-01',
                depth_requested: 20,
                kind: 'beyond_depth',
                label: 'Not in top 20',
              },
            ],
            columns: null,
          },
        }),
      ),
    );

    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    const historyHeading = within(inspector).getByRole('heading', { level: 3, name: 'Rank history' });
    const historyCard = historyHeading.closest('section');
    expect(historyCard).not.toBeNull();
    if (!historyCard) throw new Error('Rank history section not found');

    expect(within(historyCard).getByText('Last 90 days · 1 check, 0 ranked')).toBeInTheDocument();
    expect(within(historyCard).getByRole('img', { name: 'Rank history' })).toHaveAccessibleDescription(
      /Not in top 20 on Oct 1/i,
    );

    await waitFor(() => expect(latestRankChartOption()).toBeDefined());
    const rankOption = latestRankChartOption();
    if (!rankOption) throw new Error('Rank chart option not found');
    const yAxis = rankOption.yAxis as Record<string, unknown>;
    expect(yAxis).toMatchObject({ inverse: true, min: 1, max: 25 });
    const firstSeries = (rankOption.series as Array<Record<string, unknown>>)[0];
    expect(firstSeries).toBeDefined();
    const markLine = firstSeries?.markLine as { data: Array<{ yAxis: number; name: string }> };
    expect(markLine.data.map((d) => d.yAxis)).toEqual([3, 10, 20]);
    const markAreaData = (firstSeries?.markArea as { data: unknown[][] })?.data;
    expect(markAreaData).toEqual([[{ yAxis: 20, name: 'Not in top 20' }, { yAxis: 25 }]]);

    await user.click(within(historyCard).getByRole('button', { name: 'Table' }));
    const table = within(historyCard).getByRole('table', { name: 'Rank history' });
    const rowHeaders = within(table).getAllByRole('rowheader');
    expect(rowHeaders).toHaveLength(1);
    expect(rowHeaders[0]).toHaveAttribute('scope', 'row');
    expect(rowHeaders[0]?.textContent).toBe('Oct 1');
    const cells = within(table).getAllByRole('cell');
    expect(cells).toHaveLength(1);
    expect(cells[0]?.textContent).toBe('No data');
  });

  it('renders all-failed rank history with failed summary, failed meta count, and table failure cells', async () => {
    const RANK_HISTORY_PATH = mswPath(
      '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/rank-history',
    );
    server.use(
      http.get(RANK_HISTORY_PATH, () =>
        HttpResponse.json({
          data: {
            tracked_keyword_id: mockId('tracked', 1),
            window: { from: '2026-09-28', to: '2026-09-30', timezone: 'UTC' },
            summary: { checks: 0, ranked_checks: 0, beyond_depth_checks: 0, failed_checks: 3, average_rank: null },
            series: [
              {
                entity: {
                  entity_id: 'own',
                  canonical_name: 'Fynix',
                  entity_type: 'organization',
                  role: 'own',
                  color_index: null,
                },
                points: [
                  {
                    state: 'failed',
                    rank: null,
                    absolute_rank: null,
                    date: '2026-09-28',
                    observed_at: null,
                    depth_requested: null,
                    serp_snapshot_id: null,
                    url_id: null,
                  },
                  {
                    state: 'failed',
                    rank: null,
                    absolute_rank: null,
                    date: '2026-09-29',
                    observed_at: null,
                    depth_requested: null,
                    serp_snapshot_id: null,
                    url_id: null,
                  },
                  {
                    state: 'failed',
                    rank: null,
                    absolute_rank: null,
                    date: '2026-09-30',
                    observed_at: null,
                    depth_requested: null,
                    serp_snapshot_id: null,
                    url_id: null,
                  },
                ],
              },
            ],
            bands: [],
            columns: null,
          },
        }),
      ),
    );

    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    const historyHeading = within(inspector).getByRole('heading', { level: 3, name: 'Rank history' });
    const historyCard = historyHeading.closest('section');
    expect(historyCard).not.toBeNull();
    if (!historyCard) throw new Error('Rank history section not found');

    expect(within(historyCard).getByText('Last 90 days · 3 checks, all failed')).toBeInTheDocument();
    expect(within(historyCard).getByRole('img', { name: 'Rank history' })).toHaveAccessibleDescription(
      'Organic rank of Fynix (you) over the last 90 days: every check failed.',
    );

    await waitFor(() => expect(latestRankChartOption()).toBeDefined());
    const rankOption = latestRankChartOption();
    if (!rankOption) throw new Error('Rank chart option not found');
    const firstSeries = (rankOption.series as Array<Record<string, unknown>>)[0];
    expect(firstSeries).toBeDefined();
    const markPoint = firstSeries?.markPoint as {
      data: Array<{ coord: [number, number]; symbol: string; name: string }>;
    };
    expect(markPoint.data).toHaveLength(3);
    expect(markPoint.data[0]).toMatchObject({ coord: [0, 20], symbol: 'triangle', name: 'Check failed' });

    await user.click(within(historyCard).getByRole('button', { name: 'Table' }));
    const table = within(historyCard).getByRole('table', { name: 'Rank history' });
    const rowHeaders = within(table).getAllByRole('rowheader');
    expect(rowHeaders).toHaveLength(3);
    expect(rowHeaders[0]).toHaveAttribute('scope', 'row');
    const cells = within(table).getAllByRole('cell');
    expect(cells).toHaveLength(3);
    for (const cell of cells) {
      expect(cell.textContent).toBe('Failed');
    }
  });

  it('shows empty state for a pending keyword without rank checks', async () => {
    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'generative engine optimization');
    expect(await within(inspector).findByText('No checks yet')).toBeInTheDocument();
    expect(within(inspector).getByText('The rank history fills in after the first check.')).toBeInTheDocument();
  });

  it('shows error state with Try again on rank history read failure', async () => {
    const RANK_HISTORY_PATH = mswPath(
      '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/rank-history',
    );
    server.use(
      http.get(RANK_HISTORY_PATH, () =>
        HttpResponse.json({ code: 'query_timeout', title: 'Timeout' }, { status: 503 }),
      ),
    );

    const { user } = renderWithProviders(as('viewer'));
    const inspector = await openFromRow(user, 'seo agency');
    expect(await within(inspector).findByText(/The rank history did not load/)).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  describe('the rank history card keeps the request and the drawing it always had', () => {
    const HISTORY =
      '/api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/{tracked_keyword_id}/rank-history';
    const ANSWER = z.object({ data: RANK_HISTORY });
    const AXIS = z.object({ yAxis: z.object({ max: z.number() }) });

    it('reads the last 90 days once, with the API default entities and no other window', async () => {
      const urls: URL[] = [];
      server.events.on('request:start', ({ request }) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith('/rank-history')) urls.push(url);
      });
      const { user } = renderWithProviders(as('viewer'));
      const inspector = await openFromRow(user, 'seo agency');
      expect(await within(inspector).findByRole('img', { name: 'Rank history' })).toBeInTheDocument();
      expect(urls).toHaveLength(1);
      const params = urls[0]?.searchParams;
      expect(params?.get('window')).toBe('last_90d');
      expect([...(params?.keys() ?? [])]).toEqual(['window']);
      expect(within(inspector).getByText(/^Last 90 days · /)).toBeInTheDocument();
    });

    it('draws a deep check below rank 20 and extends the axis to it, without any toggle', async () => {
      server.use(
        http.get(mswPath(HISTORY), async ({ request }) => {
          const real = await getResponse([...handlers], new Request(request.url, { headers: request.headers }));
          const history = ANSWER.parse(await real?.json()).data;
          return HttpResponse.json({
            data: {
              ...history,
              series: (history.series ?? []).map((entry) =>
                entry.entity.role === 'own'
                  ? {
                      ...entry,
                      points: entry.points.map((point, index) =>
                        index === 3
                          ? { ...point, state: 'ranked', rank: 85, absolute_rank: 85, depth_requested: 100 }
                          : point,
                      ),
                    }
                  : entry,
              ),
            },
          });
        }),
      );
      const { user } = renderWithProviders(as('viewer'));
      const inspector = await openFromRow(user, 'seo agency');
      await within(inspector).findByRole('img', { name: 'Rank history' });
      expect(within(inspector).queryByRole('button', { name: /^Deep checks/ })).toBeNull();
      await waitFor(() => expect(latestRankChartOption()).toBeDefined());
      expect(AXIS.parse(latestRankChartOption()).yAxis.max).toBeGreaterThanOrEqual(100);
      const card = within(inspector).getByRole('heading', { level: 3, name: 'Rank history' }).closest('section');
      if (card === null) throw new Error('The rank history card has no section');
      await user.click(within(card).getByRole('button', { name: 'Table' }));
      const table = within(card).getByRole('table', { name: 'Rank history' });
      expect(
        within(table)
          .getAllByRole('cell')
          .filter((cell) => cell.textContent === '85'),
      ).toHaveLength(1);
    });
  });
});
