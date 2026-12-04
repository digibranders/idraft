import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FanoutScreen, type FanoutScreenProps } from '../screen';
import type { Role, Schemas } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { setAiSeeded } from '@/mocks/ai-seed';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { mswPath, problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { server } from '@/test/msw';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';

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

function render(options: ProvidedRenderOptions = {}, role: Role = 'editor') {
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory(role)}>
      <FanoutScreen {...PROPS} />
    </PermissionProvider>,
    options,
  );
}

const PROMPT_ID = '0192d1a8-e000-7a10-8e00-0000000000a1';
const row = (patch: Partial<Schemas['FanoutPromptRow']> = {}): Schemas['FanoutPromptRow'] => ({
  prompt_id: PROMPT_ID,
  text: 'best managed security provider',
  answers: 10,
  answers_with_fanout: 6,
  distinct_queries: 9,
  fanout_mean: 2.5,
  stable_queries: 3,
  top_query: 'managed security provider reviews',
  top_query_observations: 5,
  own_retrieved: 2,
  own_cited: 1,
  ...patch,
});

/** The prompts read answers `rows`, with the meta of the real one. */
function answerWith(rows: Schemas['FanoutPromptRow'][], seen: URL[] = []): void {
  server.use(
    http.get(mswPath(`${BASE}/fanout-prompts`), ({ request }) => {
      seen.push(new URL(request.url));
      return HttpResponse.json({ data: rows, meta: {}, page: { limit: 50, offset: 0, total: rows.length } });
    }),
  );
}

beforeEach(() => {
  stubWideScreen();
  setAiSeeded(true);
});
afterEach(() => {
  setAiSeeded(false);
  restoreWideScreen();
});

describe('the Prompts tab', () => {
  it('lists the prompts of the Eventus world with the seven columns and a count', async () => {
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    for (const name of [
      'Prompt',
      'Ran a search',
      'Per answer',
      'Fan-out queries',
      'Same every time',
      'Issued most',
      'Your site',
    ]) {
      expect(within(table).getByRole('columnheader', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(2);
    expect(await screen.findByText(/^\d+ prompts?$/)).toBeVisible();
  });

  it('shows each count with its share, and Not known for a mean or a steady count that is null', async () => {
    answerWith([
      row(),
      row({
        prompt_id: '0192d1a8-e000-7a10-8e00-0000000000a2',
        text: 'never searched prompt',
        answers: 4,
        answers_with_fanout: 0,
        distinct_queries: 0,
        fanout_mean: null,
        stable_queries: null,
        top_query: null,
        top_query_observations: null,
        own_retrieved: 0,
        own_cited: 0,
      }),
    ]);
    render();
    const table = await screen.findByRole('table', { name: TABLE });
    const [, first, second] = within(table).getAllByRole('row');
    if (first === undefined || second === undefined) throw new Error('Two rows are expected');
    expect(within(first).getByText('6 of 10 (60%)')).toBeVisible();
    expect(within(first).getByText('2.5')).toBeVisible();
    expect(within(first).getByText('3 of 9')).toBeVisible();
    expect(within(first).getByText('2 retrieved, 1 cited')).toBeVisible();
    expect(within(second).getByText('0 of 4 (0%)')).toBeVisible();
    expect(within(second).getAllByText('Not known')).toHaveLength(2);
    expect(within(second).getByText('No search')).toBeVisible();
  });

  it('says so when no prompt has an answer', async () => {
    answerWith([]);
    render();
    expect(await screen.findByText('No prompt has an answer in this period')).toBeVisible();
  });

  it('shows the error with a retry when the prompts fail', async () => {
    server.use(http.get(mswPath(`${BASE}/fanout-prompts`), ({ request }) => problem(request, 'internal_error')));
    render();
    expect(await screen.findByText('The prompts could not be loaded')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('writes the sort to the address and reads the prompts in that order', async () => {
    const onUrlUpdate = vi.fn();
    const seen: URL[] = [];
    answerWith([row()], seen);
    const { user } = render({ onUrlUpdate });
    const table = await screen.findByRole('table', { name: TABLE });
    await user.click(within(table).getByRole('button', { name: /^Per answer/ }));
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('sort=-fanout_mean'));
    await waitFor(() => expect(seen.at(-1)?.searchParams.get('sort')).toBe('-fanout_mean'));
  });

  it('sends the search as filter[q] once typing pauses', async () => {
    const seen: URL[] = [];
    answerWith([row()], seen);
    const { user } = render();
    await screen.findByRole('table', { name: TABLE });
    await user.type(screen.getByRole('searchbox', { name: 'Search prompts' }), 'managed');
    await waitFor(() => expect(seen.at(-1)?.searchParams.get('filter[q]')).toBe('managed'));
  });

  it('passes axe', async () => {
    const { container } = render();
    await screen.findByRole('table', { name: TABLE });
    expect(await axe(container)).toHaveNoViolations();
  });
});
