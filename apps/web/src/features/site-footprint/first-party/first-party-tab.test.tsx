import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { mswPath } from '@/mocks/respond';
import { SEARCH_CONSOLE_SAMPLE } from '@/mocks/site-footprint-fixture';
import { axe } from '@/test/axe';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { server } from '@/test/msw';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const [fynix] = MOCK_PROJECTS;
const FIRST_PARTY = mswPath(
  `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix?.project_id ?? ''}/ai/site-footprint/first-party`,
);
const CHECKED = '2026-12-03T09:00:00Z';
const BING_REPORT = {
  sample: false,
  citations: 310,
  previous: 250,
  queries: [
    { query: 'what is zero trust', citations: 41 },
    { query: 'cyber act 2000 summary', citations: 19 },
  ],
  pages: [{ url: 'https://www.eventussecurity.com/cybersecurity/cyber-law/', citations: 88 }],
};

/** The answer of the first-party route, with what a test needs different from the fixture. */
function answer(parts: Record<string, unknown>) {
  server.use(http.get(FIRST_PARTY, () => HttpResponse.json({ brand: 'eventussecurity.com', state: 'ok', ...parts })));
}
const connection = (state: string, report: unknown = null, reason: string | null = null) => ({
  state,
  checked_at: CHECKED,
  reason,
  report,
});

beforeEach(() => signIn('viewer'));

describe('the First-party tab', () => {
  it('draws Search Console as the preview does: impressions, countries and devices, labelled as sample data', async () => {
    renderFootprint('viewer', {}, { tab: 'first-party' });
    const card = (await screen.findByRole('heading', { name: 'Search Console' })).closest('section');
    if (card === null) throw new Error('No card');
    expect(await within(card).findByText('41,820')).toBeVisible();
    expect(within(card).getByText('36,410')).toBeVisible();
    expect(within(card).getByText('+14.9% on the 28 days before')).toBeVisible();
    expect(within(card).getByRole('heading', { name: 'Countries' })).toBeVisible();
    expect(within(card).getByRole('list', { name: 'Countries' })).toHaveTextContent('India');
    expect(within(card).getByRole('list', { name: 'Devices' })).toHaveTextContent('Mobile');
    expect(within(card).getByText('Sample data')).toBeVisible();
    expect(within(card).getByText('These figures are examples, not read from your reports.')).toBeVisible();
    expect(within(card).getByText(/Data starts May 18, 2026/)).toBeVisible();
  });

  it('never labels figures as sample once the API says they are real', async () => {
    answer({
      search_console: connection('connected', { ...SEARCH_CONSOLE_SAMPLE, sample: false }),
      bing: connection('not_connected'),
    });
    renderFootprint('viewer', {}, { tab: 'first-party' });
    const card = (await screen.findByRole('heading', { name: 'Search Console' })).closest('section');
    if (card === null) throw new Error('No card');
    expect(await within(card).findByText('41,820')).toBeVisible();
    expect(within(card).queryByText('Sample data')).not.toBeInTheDocument();
    expect(within(card).getByText('Connected')).toBeVisible();
  });

  it('shows Bing as not connected, with what it would show, and no figure', async () => {
    renderFootprint('viewer', {}, { tab: 'first-party' });
    await screen.findByText('41,820');
    const bing = screen.getByRole('heading', { name: 'Bing' }).closest('section');
    if (bing === null) throw new Error('No card');
    expect(within(bing).getByText('Not connected')).toBeVisible();
    expect(within(bing).getByText(/Bing Webmaster Tools is not connected/)).toBeVisible();
    expect(within(bing).queryByRole('table')).not.toBeInTheDocument();
  });

  it('draws Bing citations with sample queries and the pages cited when the API returns them', async () => {
    answer({ search_console: connection('not_connected'), bing: connection('connected', BING_REPORT) });
    renderFootprint('viewer', {}, { tab: 'first-party' });
    const bing = (await screen.findByRole('heading', { name: 'Bing' })).closest('section');
    if (bing === null) throw new Error('No card');
    expect(await within(bing).findByText('310')).toBeVisible();
    expect(within(bing).getByText('+24.0% on the 28 days before')).toBeVisible();
    const queries = within(bing).getByRole('table', {
      name: 'A sample of the queries the AI used, with the citations each led to',
    });
    expect(within(queries).getByText('what is zero trust')).toBeVisible();
    const pages = within(bing).getByRole('table', {
      name: 'The pages of your site cited most in Copilot and Bing AI answers',
    });
    expect(within(pages).getByText(/cyber-law/)).toBeVisible();
    expect(within(bing).queryByText('Sample data')).not.toBeInTheDocument();
  });

  it('shows a source the API cannot read as a composed state with its reason and the date checked, and no figure', async () => {
    answer({
      search_console: connection('not_available', null, 'The Search Console API does not return the AI report yet.'),
      bing: connection('not_connected'),
    });
    renderFootprint('viewer', {}, { tab: 'first-party' });
    await screen.findByText('Not available');
    const search = screen.getByRole('heading', { name: 'Search Console' }).closest('section');
    if (search === null) throw new Error('No card');
    expect(within(search).getByText(/does not return the AI report yet/)).toBeVisible();
    expect(within(search).getByText(/Checked Dec 3, 2026/)).toBeVisible();
    expect(within(search).queryByText('Impressions')).not.toBeInTheDocument();
  });

  it('draws no figure for a connected source whose report is not there yet', async () => {
    answer({ search_console: connection('connected'), bing: connection('connected') });
    renderFootprint('viewer', {}, { tab: 'first-party' });
    expect(await screen.findAllByText(/returns none for this report yet/)).toHaveLength(2);
    expect(screen.queryByText('Impressions')).not.toBeInTheDocument();
  });

  it('offers the connection of Search Console when it is not connected', async () => {
    answer({ search_console: connection('not_connected'), bing: connection('not_connected') });
    renderFootprint('viewer', {}, { tab: 'first-party' });
    expect(await screen.findByRole('link', { name: 'Open Integrations' })).toHaveAttribute(
      'href',
      '/digibranders/fynix/integrations/google',
    );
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
    await screen.findByText('41,820');
    expect(await axe(container)).toHaveNoViolations();
  });
});
