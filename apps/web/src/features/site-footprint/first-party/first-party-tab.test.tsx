import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { mswPath } from '@/mocks/respond';
import { axe } from '@/test/axe';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { server } from '@/test/msw';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const [fynix] = MOCK_PROJECTS;
const FIRST_PARTY = mswPath(
  `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix?.project_id ?? ''}/ai/site-footprint/first-party`,
);

beforeEach(() => signIn('viewer'));

describe('the First-party tab', () => {
  it('shows the connection state of each report with its reason and the date it was checked', async () => {
    renderFootprint('viewer', {}, { tab: 'first-party' });
    // The reports load after the headings: wait for the first state
    await screen.findByText('Not available');
    const search = screen.getByRole('heading', { name: 'Search Console' }).closest('section');
    const bing = screen.getByRole('heading', { name: 'Bing' }).closest('section');
    if (search === null || bing === null) throw new Error('No report card');
    expect(within(search).getByText('Not available')).toBeVisible();
    expect(within(search).getByText(/does not return the AI report yet/)).toBeVisible();
    expect(within(search).getByText('Checked Dec 3, 2026')).toBeVisible();
    expect(within(bing).getByText('Not connected')).toBeVisible();
    expect(within(bing).getByText(/returns none for this report yet/)).toBeVisible();
  });

  it('renders no figure the API did not return', async () => {
    renderFootprint('viewer', {}, { tab: 'first-party' });
    await screen.findByText('Not available');
    // The preview's sample figures (impressions, countries, devices) are not in the app
    expect(screen.queryByText(/impressions/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/United Arab Emirates|Mobile|41,820/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers the connection of Search Console when it is not connected', async () => {
    server.use(
      http.get(FIRST_PARTY, () =>
        HttpResponse.json({
          brand: 'eventussecurity.com',
          state: 'ok',
          search_console: { state: 'not_connected', checked_at: '2026-12-03T09:00:00Z', reason: null },
          bing: { state: 'not_connected', checked_at: '2026-12-03T09:00:00Z', reason: null },
        }),
      ),
    );
    renderFootprint('viewer', {}, { tab: 'first-party' });
    expect(await screen.findByRole('link', { name: 'Open Integrations' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/integrations/google',
    );
    expect(screen.getAllByText(/returns none for this report yet/)).toHaveLength(2);
  });

  it('says it covers the own site only for another brand', async () => {
    renderFootprint('viewer', { searchParams: 'brand=cleanstart.com' }, { tab: 'first-party' });
    expect(await screen.findByText('First-party reports cover your site only')).toBeVisible();
    expect(screen.getByText(/nothing to show for cleanstart\.com/)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Search Console' })).not.toBeInTheDocument();
  });

  it('is not held back by a platform with no data: the reports do not depend on it', async () => {
    renderFootprint('viewer', { searchParams: 'platform=gemini_web' }, { tab: 'first-party' });
    expect(await screen.findByRole('heading', { name: 'Search Console' })).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = renderFootprint('viewer', {}, { tab: 'first-party' });
    await screen.findByText('Not available');
    expect(await axe(container)).toHaveNoViolations();
  });
});
