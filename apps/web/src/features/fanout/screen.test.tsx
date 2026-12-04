import { screen, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FanoutScreen, type FanoutScreenProps } from './screen';
import type { Role } from '@/lib/api/types';
import { setAiSeeded } from '@/mocks/ai-seed';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { ENGINE_FACTS } from '@/mocks/prompt-fixtures';
import { mswPath, problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';
import { HttpResponse } from 'msw';

/** The address the page is on, which the tabs carry over (the nuqs adapter holds the same one for the state). */
const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/ai/fanout',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
if (eventus === undefined) throw new Error('The Eventus fixture project is missing');
const BASE = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${eventus.project_id}/ai`;
const ENGINES = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${eventus.project_id}/engines`;
const PROPS: FanoutScreenProps = {
  workspaceId: MOCK_WORKSPACE.workspace_id,
  workspaceSlug: 'digibranders',
  project: {
    id: eventus.project_id,
    slug: 'eventus-security',
    name: 'Eventus Security',
    timeZone: eventus.timezone,
    ownDomain: eventus.host,
  },
  tab: 'overview',
};

function render(role: Role = 'editor', options: ProvidedRenderOptions = {}, props: Partial<FanoutScreenProps> = {}) {
  nav.search = options.searchParams ?? '';
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <FanoutScreen {...PROPS} {...props} />
    </PermissionProvider>,
    options,
  );
}

// The Eventus world answers only while the AI data is seeded
beforeEach(() => {
  nav.search = '';
  setAiSeeded(true);
});
afterEach(() => setAiSeeded(false));

describe('the Fan-out queries screen shell', () => {
  it('lists the four tabs as links of the page, the current one marked, and carries the period over but not the search', async () => {
    render(
      'editor',
      { searchParams: 'win=90d&q=audit&own=none&inspect=fanout-prompt%3Ap1&sort=-prompts' },
      { tab: 'queries' },
    );
    const tabs = await screen.findByRole('navigation', { name: 'Fan-out views' });
    expect(within(tabs).getAllByRole('link')).toHaveLength(4);
    for (const name of ['Overview', 'Fan-out queries', 'Prompts', 'Pages']) {
      expect(within(tabs).getByRole('link', { name })).toBeVisible();
    }
    expect(within(tabs).getByRole('link', { name: 'Fan-out queries' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Prompts' })).toHaveAttribute(
      'href',
      '/digibranders/eventus-security/ai/fanout/prompts?win=90d',
    );
    expect(within(tabs).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'href',
      '/digibranders/eventus-security/ai/fanout?win=90d',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Fan-out queries' })).toBeInTheDocument();
  });

  it('shows the five measures of the Eventus world, each a share with its count or a number', async () => {
    render();
    expect(await screen.findByLabelText(/^Answers that searched: \d+%\. \d+ of \d+ answers/)).toBeVisible();
    expect(screen.getByLabelText(/^Fan-out queries per answer: \d+\.\d\./)).toBeVisible();
    expect(screen.getByLabelText(/^Fan-out queries: \d+\. different wordings/)).toBeVisible();
    expect(screen.getByLabelText(/^Your site retrieved: \d+%\. \d+ of \d+ answers/)).toBeVisible();
    expect(screen.getByLabelText(/^Your site cited: \d+%\. \d+ of \d+ answers/)).toBeVisible();
  });

  it('names the platforms that do not show their searches, once', async () => {
    render();
    expect(await screen.findByText(/do not expose fan-out/)).toBeVisible();
    expect(screen.getAllByText(/do not expose fan-out/)).toHaveLength(1);
  });

  it('shows "not known", never 0%, for a project with no answer', async () => {
    const other = MOCK_PROJECTS.find((project) => project.slug === 'fynix');
    if (other === undefined) throw new Error('The Fynix fixture project is missing');
    render(
      'editor',
      {},
      { project: { ...PROPS.project, id: other.project_id, slug: 'fynix', timeZone: other.timezone } },
    );
    const cited = await screen.findByLabelText(/^Your site cited: /);
    expect(cited).toHaveAccessibleName(/^Your site cited: Not known\./);
    expect(screen.getByLabelText(/^Fan-out queries per answer: Not known\./)).toBeVisible();
  });

  it('says so, and shows nothing else, when no platform shows its searches', async () => {
    server.use(
      http.get(mswPath(ENGINES), () =>
        HttpResponse.json({ data: [{ engine: ENGINE_FACTS.gemini_web, is_enabled: true }] }),
      ),
    );
    render();
    expect(await screen.findByText('Fan-out is not exposed by Gemini')).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Fan-out views' })).not.toBeInTheDocument();
  });

  it('shows the error with a retry when the overview fails', async () => {
    server.use(http.get(mswPath(`${BASE}/fanout-overview`), ({ request }) => problem(request, 'internal_error')));
    render();
    expect(await screen.findByText('Could not load the fan-out queries')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('says so when the role cannot read project data', () => {
    render('billing');
    expect(screen.getByText('You cannot open this page')).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = render();
    await screen.findByLabelText(/^Your site cited: /);
    expect(await axe(container)).toHaveNoViolations();
  });
});
