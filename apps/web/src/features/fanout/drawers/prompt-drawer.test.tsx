import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FanoutScreen, type FanoutScreenProps } from '../screen';
import type { Schemas } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { setAiSeeded } from '@/mocks/ai-seed';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { mswPath } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/ai/fanout/prompts',
  useSearchParams: () => new URLSearchParams(''),
}));

const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
if (eventus === undefined) throw new Error('The Eventus fixture project is missing');
const BASE = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${eventus.project_id}/ai`;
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
  tab: 'prompts',
};
const TABLE = 'Prompts and the fan-out queries their answers issued';

function render(searchParams = '') {
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory('editor')}>
      <FanoutScreen {...PROPS} />
    </PermissionProvider>,
    { searchParams },
  );
}

/** Opens the first prompt of the table and returns the drawer. */
async function openFirst(user: ReturnType<typeof render>['user']): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: TABLE });
  const button = within(table).getAllByRole('button', { name: /^Open / })[0];
  if (button === undefined) throw new Error('No prompt row');
  await user.click(button);
  return screen.findByRole('complementary');
}

const answer = (patch: Partial<Schemas['FanoutAnswerRow']>): Schemas['FanoutAnswerRow'] => ({
  engine_code: 'chatgpt_web',
  observation_id: '1',
  observed_at: '2026-11-20T10:00:00Z',
  fanout_count: 2,
  queries: ['first search', 'second search'],
  truncated: false,
  retrieved: 3,
  own_retrieved: false,
  own_cited: false,
  ...patch,
});

beforeEach(() => {
  stubWideScreen();
  setAiSeeded(true);
});
afterEach(() => {
  setAiSeeded(false);
  restoreWideScreen();
});

describe('the prompt drawer', () => {
  it('opens from a row with its facts, its fan-out queries and its answers', async () => {
    const { user } = render();
    const drawer = await openFirst(user);
    expect(await within(drawer).findByRole('heading', { name: 'How this prompt fans out' })).toBeVisible();
    expect(within(drawer).getByText('Ran a search')).toBeVisible();
    expect(await within(drawer).findByRole('heading', { name: 'Fan-out queries its answers issued' })).toBeVisible();
    expect(await within(drawer).findAllByRole('button', { name: /^Open the fan-out query / })).not.toHaveLength(0);
    expect(await within(drawer).findByRole('heading', { name: 'Answers' })).toBeVisible();
    expect(await within(drawer).findByRole('link', { name: 'Open the prompt' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/digibranders\/eventus-security\/ai\/prompts\/[0-9a-f-]{36}$/),
    );
  });

  it('shows the note of a cut list, the flags of your site, and "Answered without a search"', async () => {
    server.use(
      http.get(mswPath(`${BASE}/fanout-answers`), () =>
        HttpResponse.json({
          data: [
            answer({
              observation_id: '1',
              fanout_count: 5,
              truncated: true,
              own_retrieved: true,
              own_cited: true,
            }),
            answer({ observation_id: '2', fanout_count: 0, queries: [], retrieved: 0 }),
          ],
          meta: {},
          page: { limit: 20, offset: 0, total: 2 },
        }),
      ),
    );
    const { user } = render();
    const drawer = await openFirst(user);
    expect(await within(drawer).findByText('3 more not stored')).toBeVisible();
    expect(within(drawer).getByText('Your site retrieved')).toBeVisible();
    expect(within(drawer).getByText('Your site cited')).toBeVisible();
    expect(within(drawer).getByText('Answered without a search')).toBeVisible();
    expect(within(drawer).getByText('first search')).toBeVisible();
  });

  it('says so for a prompt with no answer in the period', async () => {
    render('inspect=fanout-prompt%3A0192d1a8-e000-7a10-8e00-000000000999');
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText('No such prompt')).toBeVisible();
    expect(await within(drawer).findByText('No answer in this period')).toBeVisible();
  });

  it('opens the fan-out query drawer from a fan-out query', async () => {
    const { user } = render();
    const drawer = await openFirst(user);
    const [open] = await within(drawer).findAllByRole('button', { name: /^Open the fan-out query / });
    if (open === undefined) throw new Error('No fan-out query');
    await user.click(open);
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'How this prompt fans out' })).not.toBeInTheDocument(),
    );
  });

  it('passes axe', async () => {
    const { user, container } = render();
    const drawer = await openFirst(user);
    await within(drawer).findByRole('heading', { name: 'Answers' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
