import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CannScreen, type CannScreenProps } from './cann-screen';
import { TopBarSlotProvider, TopBarSlotTarget } from '@/components/app/shell/top-bar-slot';
import { PermissionProvider } from '@/lib/permissions';
import { cannConflicts, cannKeyword, cannPage } from '@/mocks/cannibalization-fixture';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';

const saved = vi.hoisted(() => ({ blobs: [] as { blob: Blob; name: string }[] }));
vi.mock('@/lib/csv/csv-write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/csv/csv-write')>()),
  downloadBlob: (blob: Blob, name: string) => saved.blobs.push({ blob, name }),
}));

// jsdom has no canvas: the chart draws on a stub
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => null }));

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');
const BASE = `*/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/cannibalization`;
const PROPS: CannScreenProps = {
  workspaceId: MOCK_WORKSPACE.workspace_id,
  workspaceSlug: 'digibranders',
  project: { id: fynix.project_id, slug: 'fynix', name: 'Fynix' },
};
const TABLE = 'Tracked keywords and the pages of yours that rank for them';

const STRIP = [
  { t: 0, x: 'a' },
  { t: 1, x: 'b' },
  { t: 2, x: 'a' },
].map(({ t, x }) => ({
  date: `2026-11-0${String(t + 1)}`,
  kind: 'page' as const,
  url_id: x,
  rank: 3,
  together: false,
}));
const KEYWORDS = [
  cannKeyword('alpha', 'likely', {
    rank_gap: 6,
    volume: 1200,
    strip: STRIP,
    on_target: false,
    target_url_id: 'b',
    pages: [cannPage('a', 'A'), cannPage('b', 'B', 8)],
  }),
  cannKeyword('beta', 'co_ranking', { together_rate: 0.6 }),
  cannKeyword('gamma', 'none'),
  cannKeyword('zeta', 'insufficient'),
];

function serve(): { asked: URL[] } {
  const asked: URL[] = [];
  server.use(
    http.get(BASE, ({ request }) => {
      asked.push(new URL(request.url));
      return HttpResponse.json({ data: cannConflicts(KEYWORDS) });
    }),
  );
  return { asked };
}

function render(options: ProvidedRenderOptions = {}) {
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory('editor')}>
      <TopBarSlotProvider>
        <TopBarSlotTarget />
        <CannScreen {...PROPS} />
      </TopBarSlotProvider>
    </PermissionProvider>,
    options,
  );
}

beforeEach(() => {
  saved.blobs.length = 0;
  stubWideScreen();
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
});
afterEach(() => {
  restoreWideScreen();
  vi.restoreAllMocks();
});

describe('the Cannibalization screen', () => {
  it('shows the conflicts on their chip and the text alternative of a history strip', async () => {
    const { asked } = serve();
    const { container } = render({ searchParams: 'show=conflicts' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('button', { name: 'Open alpha' })).toBeVisible();
    expect(within(table).getByRole('button', { name: 'Open beta' })).toBeVisible();
    // gamma has no conflict, zeta is too early to judge
    expect(within(table).queryByRole('button', { name: 'Open gamma' })).toBeNull();
    expect(
      within(table).getByRole('img', {
        name: '3 checks in the last 30 days: A /a 2, B /b 1. 0 switches',
      }),
    ).toBeVisible();
    expect(within(table).getByText('Not the target page')).toBeInTheDocument();
    // the scope is sent as the address holds it: 30 days, desktop, every keyword
    const query = asked[0]?.searchParams;
    expect(query?.get('days')).toBe('30');
    expect(query?.get('device')).toBe('desktop');
    expect(query?.get('verdict')).toBe('all');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('opens on All keywords with every ranked keyword, four chips and no table switch', async () => {
    serve();
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('button', { name: 'Open gamma' })).toBeVisible();
    expect(screen.getByRole('button', { name: /^All keywords/ })).toHaveAttribute('aria-pressed', 'true');
    const chips = within(screen.getByRole('group', { name: 'Show' })).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent.replace(/\d+$/, ''))).toEqual([
      'All keywords',
      'Conflicts',
      'Likely',
      'Early signs',
    ]);
    expect(screen.queryByRole('button', { name: 'By page pair' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Switching/ })).toBeNull();
  });

  it('has the columns Keyword, Location, URLs, the three Search Console numbers and Ranking page', async () => {
    serve();
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    // A header's text is its label, then its tooltip
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    const labels = ['Keyword', 'Location', 'URLs', 'Impressions', 'Clicks', 'Avg position', 'Ranking page'];
    expect(headers).toHaveLength(labels.length);
    labels.forEach((label, index) => expect(headers[index]).toMatch(new RegExp(`^${label}`)));
    const alpha = within(table).getByRole('button', { name: 'Open alpha' }).closest('tr');
    if (alpha === null) throw new Error('The row of alpha is missing');
    const cells = within(alpha)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(1, 6)).toEqual(['India', '2', '1,200', '34', '6.3']);
    expect(within(table).queryByRole('columnheader', { name: /Remark|Rank$/ })).toBeNull();
    expect(
      within(alpha).getByRole('button', { name: /^2 pages for alpha: page A, \/a; page B, \/b\./ }),
    ).toHaveTextContent('2');
  });

  it('says there is nothing to judge for a project with no tracked keywords', async () => {
    server.use(http.get(BASE, () => HttpResponse.json({ data: cannConflicts([]) })));
    render();
    expect(await screen.findByRole('heading', { name: 'No tracked keywords yet' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to Keywords' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/seo/keywords',
    );
  });

  it('shows an error with Try again when the read fails', async () => {
    server.use(http.get(BASE, ({ request }) => problem(request, 'internal_error')));
    render();
    expect((await screen.findAllByText('Could not load cannibalization'))[0]).toBeVisible();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Try again' })[0]).toBeVisible());
  });
});

describe('the Cannibalization screen: before the first verdicts', () => {
  const EARLY = [
    cannKeyword('early one', 'insufficient', {
      early_sign: true,
      second_page_checks: 3,
      ranked_checks: 6,
      pages: [cannPage('a', 'A', 6), cannPage('b', 'B', 3)],
    }),
    cannKeyword('deep one', 'too_deep', { best_median: 44, rank_gap: 9, switches: [], together_rate: 0.5 }),
    cannKeyword('plain one', 'insufficient', { ranked_checks: 6 }),
  ];

  it('says how far the checks have come, lists the early signs on their chip and leaves out the three figures', async () => {
    const list = cannConflicts(EARLY);
    server.use(
      http.get(BASE, () =>
        HttpResponse.json({ data: { ...list, meta: { ...list.meta, checks_collected: 6, min_checks: 10 } } }),
      ),
    );
    render({ searchParams: 'show=early' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(
      screen.getByText(
        '6 of 10 checks collected. Verdicts start when a keyword has 10 ranked checks, in about 4 days.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: /^Early signs/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).queryByRole('button', { name: 'Open plain one' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: /Rank gap|Switches|Together/ })).toBeNull();
  });
});

describe('the Cannibalization screen: export, widths, period notes and the live numbers', () => {
  it('saves the table in view as CSV, says how many rows, and says when the read stopped short', async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json({
          data: { ...cannConflicts(KEYWORDS), meta: { ...cannConflicts(KEYWORDS).meta, total: 812 } },
        }),
      ),
    );
    const { user } = render({ searchParams: 'show=conflicts' });
    await screen.findByRole('table', { name: TABLE });
    expect(screen.getByText('Showing the first 4 of 812 keywords')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(await screen.findByRole('menuitem', { name: 'CSV, table only' }));
    expect(saved.blobs).toHaveLength(1);
    expect(saved.blobs[0]?.name).toBe('cannibalization-keywords-desktop-30d-2026-11-26.csv');
    const text = await saved.blobs[0]?.blob.text();
    expect(text).toContain('Keyword,Location,URLs,Pages,Impressions,Clicks,Avg position,Ranking page');
    expect(text).toContain('alpha,India,2,A /a; B /b,1200,34,6.3,/a');
    expect(text).not.toContain('Volume');
    expect(text).not.toContain('gamma');
    expect(await screen.findByText(/^Exported 2 rows/)).toHaveTextContent(
      'Exported 2 rows as cannibalization-keywords-desktop-30d-2026-11-26.csv.',
    );
    expect(screen.getByText(/^The page read the first 4 of 812 keywords/)).toBeVisible();
  });

  it('puts the date range of each period under its option', async () => {
    serve();
    const { user } = render();
    await screen.findByRole('table', { name: TABLE });
    await user.click(screen.getByRole('button', { name: 'Period: Last 30 days' }));
    expect(await screen.findByText('Oct 28 to Nov 26, 2026')).toBeVisible();
    expect(await screen.findByText('Nov 13 to Nov 26, 2026')).toBeVisible();
  });

  it('offers Reset column widths only while a column differs, and takes it back', async () => {
    serve();
    const { user } = render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(screen.queryByRole('button', { name: 'Reset column widths' })).toBeNull();
    const rank = within(table).getByRole('separator', { name: 'Resize the Clicks column' });
    rank.focus();
    await user.keyboard('{ArrowRight}');
    expect(rank).toHaveAttribute('aria-valuenow', '100');
    await user.click(await screen.findByRole('button', { name: 'Reset column widths' }));
    expect(within(table).getByRole('separator', { name: 'Resize the Clicks column' })).toHaveAttribute(
      'aria-valuenow',
      '84',
    );
    expect(screen.queryByRole('button', { name: 'Reset column widths' })).toBeNull();
  });

  it('reads the other device and period from the top bar and header, and sends them to the API', async () => {
    const { asked } = serve();
    const { user } = render();
    await screen.findByRole('table', { name: TABLE });
    await user.click(screen.getByRole('radio', { name: 'Mobile' }));
    await waitFor(() => expect(asked.at(-1)?.searchParams.get('device')).toBe('mobile'));
    await user.click(screen.getByRole('button', { name: 'Period: Last 30 days' }));
    await user.click(await screen.findByRole('menuitemradio', { name: /Last 14 days/ }));
    await waitFor(() => expect(asked.at(-1)?.searchParams.get('days')).toBe('14'));
  });

  it('says Not known and why in the header when the project has no Search Console numbers', async () => {
    const list = cannConflicts([cannKeyword('beta', 'likely', { impressions: null, clicks: null, position: null })]);
    const search_console = { state: 'not_connected' as const, date_from: null, date_to: null };
    server.use(http.get(BASE, () => HttpResponse.json({ data: { ...list, meta: { ...list.meta, search_console } } })));
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getAllByText('Not known')).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: /^Impressions/ })).toHaveTextContent(
      'Connect Search Console in Integrations to see this number.',
    );
  });

  // Last in the file: in jsdom a popover that was opened leaves the next test's dropdown not visible
  it('opens the list of pages from the count in URLs', async () => {
    serve();
    const { user } = render();
    const table = await screen.findByRole('table', { name: TABLE });
    await user.click(within(table).getByRole('button', { name: /^2 pages for alpha/ }));
    expect(await screen.findByRole('dialog', { name: 'Pages for alpha' })).toBeVisible();
  });
});
