import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CannScreen, type CannScreenProps } from './cann-screen';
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
      <CannScreen {...PROPS} />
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
  it('shows the strip with changes, the conflicts on their chip and the text alternative of a history strip', async () => {
    const { asked } = serve();
    const { container } = render({ searchParams: 'show=conflicts' });
    // Six figures; the change against the period before is shown where the API has one
    expect(await screen.findByLabelText(/^Keywords with a conflict: 2, −2\. /)).toBeVisible();
    expect(screen.getByLabelText(/^Co-ranking: 1\. /)).toBeVisible();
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
    expect(screen.getByText('1 too early to judge', { exact: false })).toBeVisible();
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

  it('has the columns Keyword, URLs, Rank, Ranking page and Remark, with the verdict and its sentence last', async () => {
    serve();
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    // A header's text is its label, then its tooltip
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    const labels = ['Keyword', 'URLs', 'Rank', 'Ranking page', 'Remark'];
    expect(headers).toHaveLength(labels.length);
    labels.forEach((label, index) => expect(headers[index]).toMatch(new RegExp(`^${label}`)));
    const alpha = within(table).getByRole('button', { name: 'Open alpha' }).closest('tr');
    if (alpha === null) throw new Error('The row of alpha is missing');
    const cells = within(alpha).getAllByRole('cell');
    expect(cells.at(-1)).toHaveTextContent('Likely cannibalization');
    expect(cells.at(-1)).toHaveTextContent('A and B take turns. 6 places lower when B ranks.');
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
    expect(
      within(table).getByText('B also ranked on 3 of 6 checks, beside A. Too early for a verdict.', {
        exact: false,
      }),
    ).toBeVisible();
    expect(within(table).queryByRole('button', { name: 'Open plain one' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: /Rank gap|Switches|Together/ })).toBeNull();
    expect(screen.getByText('2 too early to judge', { exact: false })).toBeVisible();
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
    await user.click(screen.getByRole('button', { name: 'Export this table as CSV' }));
    expect(saved.blobs).toHaveLength(1);
    expect(saved.blobs[0]?.name).toBe('cannibalization-keywords-desktop-30d-2026-11-26.csv');
    const text = await saved.blobs[0]?.blob.text();
    expect(text).toContain('Keyword,URLs,Pages,Rank,Ranking page,Status,Rank gap (places)');
    expect(text).toContain('alpha,2,A /a; B /b,3,/a,Likely cannibalization');
    expect(text).not.toContain('Volume');
    expect(text).not.toContain('gamma');
    expect(screen.getByText(/^Exported 2 rows/)).toHaveTextContent(
      'Exported 2 rows as cannibalization-keywords-desktop-30d-2026-11-26.csv. The page read the first 4 of 812 keywords, so the file does not hold the rest.',
    );
  });

  it('puts the date range of each period under its option', async () => {
    serve();
    const { user } = render();
    await screen.findByRole('table', { name: TABLE });
    await user.click(screen.getByRole('combobox', { name: 'Period: Last 30 days' }));
    expect(await screen.findByText('Oct 28 to Nov 26, 2026')).toBeVisible();
    expect(screen.getByText('Nov 13 to Nov 26, 2026')).toBeVisible();
  });

  it('shows the short status word and keeps the full name for a screen reader', async () => {
    serve();
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getAllByText('Likely cannibalization', { selector: '.sr-only' }).length).toBeGreaterThan(0);
  });

  it('offers Reset column widths only while a column differs, and takes it back', async () => {
    serve();
    const { user } = render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(screen.queryByRole('button', { name: 'Reset column widths' })).toBeNull();
    const rank = within(table).getByRole('separator', { name: 'Resize the Rank column' });
    rank.focus();
    await user.keyboard('{ArrowRight}');
    expect(rank).toHaveAttribute('aria-valuenow', '80');
    await user.click(await screen.findByRole('button', { name: 'Reset column widths' }));
    expect(within(table).getByRole('separator', { name: 'Resize the Rank column' })).toHaveAttribute(
      'aria-valuenow',
      '64',
    );
    expect(screen.queryByRole('button', { name: 'Reset column widths' })).toBeNull();
  });

  it('carries this period numbers in the strip tooltips', async () => {
    serve();
    render();
    expect(
      await screen.findByLabelText(/^Keywords with a conflict: 2, .*2 of 3 keywords with a verdict have a conflict\./),
    ).toBeVisible();
  });

  it('says a keyword is not ranked rather than Not known', async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json({ data: cannConflicts([cannKeyword('beta', 'likely', { current_rank: null })]) }),
      ),
    );
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByText('Not ranked')).toBeInTheDocument();
    expect(screen.queryByText('Not known')).toBeNull();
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
