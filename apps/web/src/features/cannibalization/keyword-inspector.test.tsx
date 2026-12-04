import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CannScreen, type CannScreenProps } from './cann-screen';
import { CannKeywordInspector } from './keyword-inspector';
import { PermissionProvider } from '@/lib/permissions';
import { cannCheck, cannConflicts, cannDetail, cannKeyword, cannPage } from '@/mocks/cannibalization-fixture';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';

// jsdom has no canvas: the chart draws on a stub
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => null }));

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');
const BASE = `*/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/cannibalization`;
const PROPS: CannScreenProps = {
  workspaceId: MOCK_WORKSPACE.workspace_id,
  workspaceSlug: 'digibranders',
  project: { id: fynix.project_id, slug: 'fynix', name: 'Fynix' },
  keywordInspector: (
    <CannKeywordInspector
      workspaceId={MOCK_WORKSPACE.workspace_id}
      workspaceSlug="digibranders"
      projectId={fynix.project_id}
      projectSlug="fynix"
    />
  ),
};

const PAGES = [
  cannPage('a', 'A', 12, { path: '/blog/guide', title: 'Guide to endpoint security', share: 0.8, median: 4 }),
  cannPage('b', 'B', 9, { path: '/blog/compared', title: 'Endpoint security compared', is_target: true }),
];
const KEYWORD = cannKeyword('alpha', 'likely', {
  rank_gap: 6,
  volume: 1200,
  pages: PAGES,
  on_target: false,
  target_url_id: 'b',
  switches: [
    {
      date: '2026-11-03',
      from_url_id: 'a',
      to_url_id: 'b',
      rank_before: 4,
      rank_after: 9,
      held_days: 5,
      is_flip_flop: true,
    },
  ],
  strip: [
    { date: '2026-11-01', kind: 'page', url_id: 'a', rank: 3, together: false },
    { date: '2026-11-02', kind: 'page', url_id: 'b', rank: 8, together: false },
  ],
});
const NUMBERS = {
  search_console: { state: 'ok', date_from: '2026-10-28', date_to: '2026-11-24' },
  pages: [
    { url_id: 'a', impressions: 900, clicks: 30, position: 4.25, impression_share: 0.75, click_share: 1 },
    { url_id: 'b', impressions: 300, clicks: 0, position: null, impression_share: 0.25, click_share: 0 },
  ],
};
const CHECKS = [cannCheck('2026-11-01', { a: 3, b: 12 }), cannCheck('2026-11-02', { a: 11, b: 8 })];

function serve(status: 'ok' | 'missing' | 'error' = 'ok'): { asked: URL[] } {
  const asked: URL[] = [];
  server.use(
    http.get(BASE, () => HttpResponse.json({ data: cannConflicts([KEYWORD]) })),
    http.get(`${BASE}/keywords/alpha`, ({ request }) => {
      asked.push(new URL(request.url));
      if (status === 'missing') return problem(request, 'not_found');
      if (status === 'error') return problem(request, 'internal_error');
      return HttpResponse.json({ data: cannDetail(KEYWORD, CHECKS) });
    }),
    http.get(`${BASE}/keywords/:id/search-console`, () => HttpResponse.json({ data: NUMBERS })),
  );
  return { asked };
}

function render(options: ProvidedRenderOptions = {}, role: 'editor' | 'viewer' = 'editor') {
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <CannScreen {...PROPS} />
    </PermissionProvider>,
    options,
  );
}

beforeEach(() => {
  stubWideScreen();
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
});
afterEach(() => {
  restoreWideScreen();
  vi.restoreAllMocks();
});

describe('the keyword inspector', () => {
  it('reads the keyword over the page device and period and shows the evidence', async () => {
    const { asked } = serve();
    const { container } = render({ searchParams: 'inspect=cann-keyword:alpha&device=mobile&days=14' });
    const drawer = await screen.findByRole('complementary', { name: 'alpha' });
    expect(await within(drawer).findByText('+6')).toBeVisible();
    expect(within(drawer).queryByText(/took turns as the ranking page/)).toBeNull();
    expect(within(drawer).getByText('India')).toBeVisible();
    expect(within(drawer).getByRole('heading', { name: 'Rank by page' })).toBeVisible();
    // causes are hypotheses, and the target mismatch is named
    expect(within(drawer).getByRole('button', { name: 'About the possible causes' })).toHaveAccessibleDescription(
      'Hypotheses, not findings',
    );
    expect(within(drawer).getByText('The target page is /blog/compared, but /blog/guide ranks.')).toBeVisible();
    expect(within(drawer).getByRole('link', { name: 'Open the SERP snapshot' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/seo/keywords/alpha?tab=snapshots',
    );
    expect(within(drawer).getByText('Same section of the site', { exact: false })).toBeVisible();
    expect(asked[0]?.searchParams.get('device')).toBe('mobile');
    expect(asked[0]?.searchParams.get('days')).toBe('14');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the lanes and the switches on the Timeline tab', async () => {
    serve();
    render({ searchParams: 'inspect=cann-keyword:alpha&itab=timeline' });
    const lanes = await screen.findByRole('group', { name: /Ranking page on each of the last 2 checks\./ });
    expect(lanes).toHaveAccessibleName(/Page A, \/blog\/guide: ranking page on 1 check\./);
    const cells = within(screen.getByRole('group', { name: /Page A, \/blog\/guide: one cell per check/ })).getAllByRole(
      'img',
    );
    expect(cells).toHaveLength(2);
    expect(cells[0]).toHaveAccessibleName('Nov 1: rank 3, the ranking page');
    const table = screen.getByRole('table', { name: 'Confirmed switches of the ranking page' });
    expect(within(table).getByText('Flip-flop')).toBeVisible();
    expect(within(table).getByText('4 to 9')).toBeVisible();
    expect(within(table).getByText('5 days')).toBeVisible();
  });

  it('lists each page with its badges, its address as an external link and its numbers in the pages table', async () => {
    serve();
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    const link = await screen.findByRole('link', { name: '/blog/compared, opens the page in a new tab' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const table = screen.getByRole('table', { name: /Your pages for this keyword/ });
    for (const name of ['URL', 'Impressions', 'Impr. share', 'Clicks', 'Click share', 'Avg position', 'Target']) {
      expect(within(table).getByRole('columnheader', { name })).toBeVisible();
    }
    const guide = within(table).getByRole('row', { name: /\/blog\/guide/ });
    expect(within(guide).getByText('Best page')).toBeVisible();
    await within(guide).findByText('900');
    const numbers = (row: HTMLElement): (string | null)[] =>
      within(row)
        .getAllByRole('cell')
        .slice(0, 5)
        .map((cell) => cell.textContent);
    expect(numbers(guide)).toEqual(['900', '75%', '30', '100%', '4.3']);
    expect(numbers(within(table).getByRole('row', { name: /\/blog\/compared/ }))).toEqual([
      '300',
      '25%',
      '0',
      '0%',
      'Not known',
    ]);
    expect(screen.getByText(/^Search Console, Oct 28 to Nov 24, 2026\. Shares are among these pages\./)).toBeVisible();
    expect(
      within(within(table).getByRole('row', { name: /\/blog\/compared/ })).getByRole('button', {
        name: 'Clear target page, now /blog/compared',
      }),
    ).toBeVisible();
  });

  it('has three tabs, Evidence, Timeline and Notes, and no Options card', async () => {
    serve();
    render({ searchParams: 'inspect=cann-keyword:alpha&itab=pages' });
    const drawer = await screen.findByRole('complementary', { name: 'alpha' });
    expect(within(drawer).getAllByRole('tab')).toHaveLength(3);
    expect(within(drawer).getByRole('tab', { name: 'Notes' })).toBeVisible();
    expect(within(drawer).getByRole('tab', { name: 'Evidence' })).toBeVisible();
    expect(within(drawer).getByRole('tab', { name: 'Timeline' })).toBeVisible();
    expect(within(drawer).queryByRole('tab', { name: 'Pages' })).not.toBeInTheDocument();
    expect(await within(drawer).findByRole('heading', { name: 'What the checks show' })).toBeVisible();
    expect(within(drawer).queryByRole('heading', { name: 'Options' })).not.toBeInTheDocument();
  });

  it('says so when the keyword is gone, and offers Try again when the read fails', async () => {
    serve('missing');
    const first = render({ searchParams: 'inspect=cann-keyword:alpha' });
    expect(await screen.findByText('This keyword is not in the table')).toBeVisible();
    first.unmount();
    serve('error');
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible());
  });
});

describe('the keyword inspector, part 2', () => {
  const GROUPS = `*/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/keyword-groups`;
  const PATCH = `*/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/tracked-keywords/alpha`;

  it("names the keyword's groups in the header", async () => {
    serve();
    server.use(
      http.get(GROUPS, () => HttpResponse.json({ data: [{ group_id: 'g1', path: 'Services / Audits' }] })),
      http.get(`${BASE}/keywords/alpha`, () =>
        HttpResponse.json({ data: cannDetail({ ...KEYWORD, group_ids: ['g1'] }, CHECKS) }),
      ),
    );
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    const drawer = await screen.findByRole('complementary', { name: 'alpha' });
    expect(await within(drawer).findByText('Group: Services / Audits')).toBeVisible();
  });

  it('explains each figure and says one-check changes were not counted', async () => {
    serve();
    server.use(
      http.get(`${BASE}/keywords/alpha`, () =>
        HttpResponse.json({ data: cannDetail({ ...KEYWORD, one_check_changes: 2 }, CHECKS) }),
      ),
    );
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    const drawer = await screen.findByRole('complementary', { name: 'alpha' });
    const about = await within(drawer).findByRole('button', { name: 'About Switches' });
    expect(about).toHaveAccessibleDescription(
      /Confirmed switches in the last 30 days\. 2 one-check changes were not counted\./,
    );
  });

  it('sets a page as the target page with one press and says so', async () => {
    serve();
    const bodies: unknown[] = [];
    server.use(
      http.patch(PATCH, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: { tracked_keyword_id: 'alpha' } });
      }),
    );
    const user = userEvent.setup();
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    await screen.findByRole('complementary', { name: 'alpha' });
    await user.click(await screen.findByRole('button', { name: 'Set /blog/guide as target page' }));
    await waitFor(() => expect(bodies).toEqual([{ target_url: 'https://example.com/a' }]));
    expect(screen.queryByRole('button', { name: 'Set /blog/compared as target page' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear target page, now /blog/compared' })).toBeVisible();
  });

  it('clears the target page with null', async () => {
    serve();
    const bodies: unknown[] = [];
    server.use(
      http.patch(PATCH, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: { tracked_keyword_id: 'alpha' } });
      }),
    );
    const user = userEvent.setup();
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    await user.click(await screen.findByRole('button', { name: 'Clear target page, now /blog/compared' }));
    await waitFor(() => expect(bodies).toEqual([{ target_url: null }]));
  });

  it('offers no write without permission to edit keywords', async () => {
    serve();
    render({ searchParams: 'inspect=cann-keyword:alpha' }, 'viewer');
    await screen.findByRole('complementary', { name: 'alpha' });
    expect(await screen.findByText('Setting a target page needs permission to edit keywords.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /target page/ })).not.toBeInTheDocument();
  });

  it('lists the notes of the keyword on the Notes tab and adds one', async () => {
    serve();
    const NOTES = `*/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}/tracked-keywords/alpha/notes`;
    const note = (id: string, body: string) => ({
      id,
      author: { id: 'u1', name: 'Asha Rao' },
      body,
      mentions: [],
      created_at: '2026-11-20T10:00:00Z',
      edited_at: null,
      can_edit: true,
      can_delete: true,
    });
    const stored = [note('n1', 'Merged the two guides')];
    const bodies: unknown[] = [];
    server.use(
      http.get(NOTES, () =>
        HttpResponse.json({
          data: stored,
          meta: { limit: 20, next_cursor: null, has_more: false, total: stored.length },
        }),
      ),
      http.post(NOTES, async ({ request }) => {
        const body = (await request.json()) as { body: string };
        bodies.push(body);
        const added = note('n2', body.body);
        stored.unshift(added);
        return HttpResponse.json({ data: added }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    render({ searchParams: 'inspect=cann-keyword:alpha' });
    const drawer = await screen.findByRole('complementary', { name: 'alpha' });
    await user.click(await within(drawer).findByRole('tab', { name: 'Notes' }));
    expect(await within(drawer).findByText('Merged the two guides')).toBeVisible();
    await user.type(within(drawer).getByRole('textbox', { name: 'Add a note to alpha' }), 'Set the target page');
    await user.click(within(drawer).getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(bodies).toEqual([{ body: 'Set the target page' }]));
    expect(await within(drawer).findByText('Set the target page')).toBeVisible();
  });

  it('closes when the keyword is not in the table any more', async () => {
    serve();
    server.use(http.get(`${BASE}/keywords/gone`, ({ request }) => problem(request, 'not_found')));
    render({ searchParams: 'inspect=cann-keyword:gone' });
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });
});
