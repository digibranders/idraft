import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FanoutScreen, type FanoutScreenProps } from '../screen';
import { setAiSeeded } from '@/mocks/ai-seed';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { mswPath, problem } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { renderWithProviders, type ProvidedRenderOptions } from '@/test/render';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/eventus-security/ai/fanout/pages',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const eventus = MOCK_PROJECTS.find((project) => project.slug === 'eventus-security');
if (eventus === undefined) throw new Error('The Eventus fixture project is missing');
const RETRIEVAL = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${eventus.project_id}/ai/retrieval-results`;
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
  tab: 'pages',
};

function render(options: ProvidedRenderOptions = {}) {
  nav.search = options.searchParams ?? '';
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('editor').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return renderWithProviders(
    <PermissionProvider membership={membershipFactory('editor')}>
      <FanoutScreen {...PROPS} />
    </PermissionProvider>,
    options,
  );
}

beforeEach(() => {
  nav.search = '';
  setAiSeeded(true);
});
afterEach(() => setAiSeeded(false));

describe('the Pages tab', () => {
  it('lists retrieved domains by default, with the numbers of the read', async () => {
    render();
    const table = await screen.findByRole('table', { name: 'Retrieved domains' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.querySelector('.type-table-header')?.textContent);
    expect(headers).toEqual(['Domain', 'Domain type', 'Retrieved', 'Cited', 'Then cited', 'Pages', 'Fan-out queries']);
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(1);
    expect(within(table).getByRole('columnheader', { name: 'Retrieved' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('lists pages at the page level, without the Pages column', async () => {
    render({ searchParams: 'level=page' });
    const table = await screen.findByRole('table', { name: 'Retrieved pages' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.querySelector('.type-table-header')?.textContent);
    expect(headers).toEqual(['Page', 'Domain type', 'Retrieved', 'Cited', 'Then cited', 'Fan-out queries']);
  });

  it('writes the level and shows the values only, with no "Show" prefix', async () => {
    const urls: string[] = [];
    const { user } = render({ onUrlUpdate: ({ queryString }) => urls.push(queryString) });
    await screen.findByRole('table', { name: 'Retrieved domains' });
    const select = screen.getByRole('combobox', { name: 'Domain type' });
    expect(select).toHaveTextContent('All domain types');
    expect(select.textContent).not.toMatch(/show/i);
    expect(screen.queryByText(/^Show:?$/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Pages' }));
    await waitFor(() => expect(urls.at(-1)).toContain('level=page'));
  });

  it('sends the never-cited choice as filter[cited]=never and writes it to the address', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('retrieval-results')) asked.push(new URL(request.url).search);
    });
    const urls: string[] = [];
    const { user } = render({ onUrlUpdate: ({ queryString }) => urls.push(queryString) });
    await screen.findByRole('table', { name: 'Retrieved domains' });
    await user.click(screen.getByRole('combobox', { name: 'Domain type' }));
    await user.click(await screen.findByRole('option', { name: 'Retrieved, never cited' }));
    await waitFor(() => expect(urls.at(-1)).toContain('role=never-cited'));
    await waitFor(() =>
      expect(asked.some((search) => decodeURIComponent(search).includes('filter[cited]=never'))).toBe(true),
    );
    server.events.removeAllListeners();
  });

  it('sorts by a header and writes the sort', async () => {
    const urls: string[] = [];
    const { user } = render({ onUrlUpdate: ({ queryString }) => urls.push(queryString) });
    const table = await screen.findByRole('table', { name: 'Retrieved domains' });
    await user.click(within(table).getByRole('button', { name: 'Cited' }));
    await waitFor(() => expect(urls.at(-1)).toContain('sort=-cited'));
  });

  it('says so when a search fits nothing, and clears it', async () => {
    const { user } = render({ searchParams: 'q=zzzznothing' });
    expect(await screen.findByText('No domain fits')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('table', { name: 'Retrieved domains' })).toBeVisible();
  });

  it('says nothing was retrieved when the period has no page', async () => {
    server.use(
      http.get(mswPath(RETRIEVAL), () =>
        HttpResponse.json({
          data: [],
          meta: {
            answers: 0,
            answers_not_stored: 0,
            answers_with_fanout: 0,
            answers_with_retrieval: 0,
            engine_codes: [],
            engines_without_fanout: [],
            level: 'domain',
            window: {},
          },
          page: { limit: 200, offset: 0, total: 0 },
        }),
      ),
    );
    render();
    expect(await screen.findByText('Nothing retrieved')).toBeVisible();
  });

  it('shows the error with a retry when the read fails', async () => {
    server.use(http.get(mswPath(RETRIEVAL), ({ request }) => problem(request, 'internal_error')));
    render();
    expect(await screen.findByText('Could not load the retrieved pages')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = render();
    await screen.findByRole('table', { name: 'Retrieved domains' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
