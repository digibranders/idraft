import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nav } from './nav-mock';
import { FanoutScreen, type FanoutScreenProps } from '../screen';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { SESSION_COOKIE } from '@/mocks/session';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';
import { setAiSeeded } from '@/mocks/ai-seed';
import { mswPath, problem } from '@/mocks/respond';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';

vi.mock('next/navigation', async () => (await import('./nav-mock')).navigationMock());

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
  tab: 'queries',
};

function renderQueries(options: ProvidedRenderOptions = {}): ReturnType<typeof renderWithProviders> {
  nav.search = options.searchParams ?? '';
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory('editor')}>
      <FanoutScreen {...PROPS} />
    </PermissionProvider>,
    options,
  );
}

const lastQuery = (spy: ReturnType<typeof vi.fn<OnUrlUpdateFunction>>): string | undefined =>
  spy.mock.calls.at(-1)?.[0].queryString;
const TABLE = 'Fan-out queries';

beforeEach(() => {
  nav.search = '';
  setAiSeeded(true);
});
afterEach(() => setAiSeeded(false));

describe('the Fan-out queries tab', () => {
  it('lists the fan-out queries of the mock, most answers first, with the seven columns', async () => {
    renderQueries();
    const table = await screen.findByRole('table', { name: TABLE });
    for (const name of ['Fan-out query', 'Answers', 'Trend', 'Prompts', 'Your site', 'Pages retrieved', 'Last seen']) {
      expect(within(table).getByRole('columnheader', { name: new RegExp(name) })).toBeVisible();
    }
    expect(within(table).getByRole('columnheader', { name: /^Answers/ })).toHaveAttribute('aria-sort', 'descending');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(2);
    expect(within(table).getAllByRole('img', { name: /^Answers per week: / }).length).toBeGreaterThan(0);
    expect(await screen.findByText(/^\d+ fan-out quer(y|ies)$|^\d+ of \d+ fan-out queries$/)).toBeVisible();
  });

  it('writes the sort to the address when a header is clicked', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderQueries({ onUrlUpdate });
    const table = await screen.findByRole('table', { name: TABLE });
    await user.click(within(table).getByRole('button', { name: /^Prompts/ }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('sort=-prompts'));
  });

  it('filters by your site, writes it to the address and shows the value only, never "Show:"', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderQueries({ onUrlUpdate });
    await screen.findByRole('table', { name: TABLE });
    const trigger = screen.getByRole('combobox', { name: 'Filter by your site' });
    expect(trigger).toHaveTextContent('All fan-out queries');
    expect(trigger).not.toHaveTextContent(/show\s*:/i);
    await user.click(trigger);
    expect(screen.queryByText(/show\s*:/i)).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'Your site cited' }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('own=cited'));
    expect(screen.getByRole('combobox', { name: 'Filter by your site' })).toHaveTextContent('Your site cited');
  });

  it('says no fan-out query matches a search, with an action that clears it', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderQueries({ onUrlUpdate, searchParams: 'q=zzzzqq' });
    expect(await screen.findByText('No fan-out query matches')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).not.toContain('q='));
  });

  it('shows the error with a retry when the read fails', async () => {
    server.use(http.get(mswPath(`${BASE}/fanout-queries`), ({ request }) => problem(request, 'internal_error')));
    renderQueries();
    expect(await screen.findByText('Could not load the fan-out queries')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(0);
  });

  it('passes axe', async () => {
    const { container } = renderQueries();
    await screen.findByRole('table', { name: TABLE });
    expect(await axe(container)).toHaveNoViolations();
  });
});
