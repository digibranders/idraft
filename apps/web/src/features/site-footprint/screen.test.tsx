import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { footprintNav } from '@/test/footprint-nav';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { OWN_READ } from '@/mocks/site-footprint-fixture';
import { availabilityOf } from '@/mocks/site-footprint-model';
import { wireOverview } from '@/mocks/site-footprint-wire';
import { mswPath, problem } from '@/mocks/respond';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import type { Schemas } from '@/lib/api/types';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const [fynix] = MOCK_PROJECTS;
const OVERVIEW = mswPath(
  `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix?.project_id ?? ''}/ai/site-footprint`,
);
/** The overview of the own site with its page state forced, as the API answers a project in that state. */
const forcedOverview = (state: Schemas['FootprintOverview']['state']) =>
  http.get(OVERVIEW, () =>
    HttpResponse.json(
      wireOverview({
        brand: { domain: OWN_READ.site, kind: 'own' },
        platform: 'all',
        state,
        reason: state === 'ready' ? null : `The API says ${state}.`,
        knownAnswers: null,
        availability: availabilityOf(),
        read: OWN_READ,
        view: null,
      }),
    ),
  );

beforeEach(() => signIn('editor'));

describe('the Site footprint screen shell', () => {
  it('lists the five tabs as links of the page, the current one marked, and carries the brand and platform over', async () => {
    renderFootprint('editor', {
      searchParams: 'brand=cleanstart.com&platform=chatgpt_web&q=law&inspect=page%3A1&owner=cited-with',
    });
    const tabs = screen.getByRole('navigation', { name: 'Site footprint views' });
    expect(within(tabs).getAllByRole('link')).toHaveLength(5);
    for (const name of ['Overview', 'Pages', 'Prompts', 'Competition', 'First-party reports']) {
      expect(within(tabs).getByRole('link', { name })).toBeVisible();
    }
    expect(within(tabs).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Pages' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/ai/site-footprint/pages?brand=cleanstart.com&platform=chatgpt_web',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Site footprint' })).toBeInTheDocument();
    expect(footprintNav.search).toContain('q=law');
  });

  it('says so when the role cannot read project data', () => {
    renderFootprint('billing');
    expect(screen.getByText('You cannot open this page')).toBeVisible();
  });

  it.each([
    ['disabled', 'Site footprint is off for this project'],
    ['no_market', 'This project has no data location'],
    ['market_unavailable', 'No data for this location'],
    ['no_read', 'Your site has not been read yet'],
    ['reading', 'A read is under way'],
  ] as const)('shows the composed %s state before any table', async (state, title) => {
    server.use(forcedOverview(state));
    renderFootprint('owner');
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('links the feature-off state to the project setting only for a person who can change it', async () => {
    server.use(forcedOverview('disabled'));
    renderFootprint('owner');
    expect(await screen.findByRole('link', { name: 'Open project settings' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/settings',
    );
  });

  it('hides the settings link from a role that cannot change settings', async () => {
    server.use(forcedOverview('disabled'));
    renderFootprint('viewer');
    await screen.findByText('Site footprint is off for this project');
    expect(screen.queryByRole('link', { name: 'Open project settings' })).not.toBeInTheDocument();
  });

  it('names the domain and the known count for a brand with no read', async () => {
    renderFootprint('viewer', { searchParams: 'brand=cybernx.com' });
    expect(await screen.findByText('cybernx.com has not been read yet')).toBeVisible();
    expect(screen.getByText(/cited in 43 answers/)).toBeVisible();
  });

  it('shows "No data for this platform" for Gemini and Google AI Mode', async () => {
    renderFootprint('viewer', { searchParams: 'platform=gemini_web' });
    expect(await screen.findByText('No data for this platform')).toBeVisible();
    expect(screen.getByText(/Gemini is not in it/)).toBeVisible();
  });

  it('shows the error with a retry when the read fails', async () => {
    server.use(http.get(OVERVIEW, ({ request }) => problem(request, 'internal_error')));
    renderFootprint('viewer');
    expect(await screen.findByText('Could not load the site footprint')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = renderFootprint();
    await screen.findByRole('navigation', { name: 'Site footprint views' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
