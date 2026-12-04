import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { renderFootprint, signIn } from '@/test/footprint-harness';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

beforeEach(() => signIn('viewer'));

describe('the Competition tab', () => {
  it('lists the tracked competitors next to the own site, with the counts of the API', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' }, { tab: 'competition' });
    const table = await screen.findByRole('table', {
      name: 'Competitors the project tracks, with the answers that cite each',
    });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    ['eventussecurity.com', 'cybernx.com', 'netnxt.com', 'nxgsecure.com'].forEach((domain, index) =>
      expect(rows[index]).toHaveTextContent(domain),
    );
    expect(rows[0]).toHaveTextContent('Your site');
    expect(rows[0]).toHaveTextContent('82');
    expect(rows[1]).toHaveTextContent('43');
    expect(rows[1]).toHaveTextContent('23,230');
  });

  it('lists the sites cited in the same answers, the own site left out', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' }, { tab: 'competition' });
    const table = await screen.findByRole('table', {
      name: 'Sites the answers cite besides your site, by the answers they are in',
    });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(25);
    expect(rows[0]).toHaveTextContent('geeksforgeeks.org');
    expect(within(table).queryByText('eventussecurity.com')).not.toBeInTheDocument();
    expect(await screen.findByText('25 of 199 sites')).toBeVisible();
  });

  it('gives each site its share of the answers that cite yours, and calls a site that is not tracked Third-party', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' }, { tab: 'competition' });
    const table = await screen.findByRole('table', {
      name: 'Sites the answers cite besides your site, by the answers they are in',
    });
    expect(within(table).getByRole('columnheader', { name: 'Share' })).toBeVisible();
    const cells = Array.from(within(table).getAllByRole('row')[1]?.children ?? []);
    const answers = Number(cells[2]?.textContent);
    // 82 answers cite the own site on Google AI Overview
    expect(cells[1]).toHaveTextContent('Third-party');
    expect(cells[3]).toHaveTextContent(`${String(Math.round((answers / 82) * 100))}%`);
  });

  it('shows the volume as No volume under All platforms', async () => {
    renderFootprint('viewer', {}, { tab: 'competition' });
    const table = await screen.findByRole('table', { name: /^Sites the answers cite/ });
    expect(within(table).getAllByText('No volume').length).toBe(25);
  });

  it('says why a platform without Google has no competitor counts, and invents none', async () => {
    renderFootprint('viewer', { searchParams: 'platform=chatgpt_web' }, { tab: 'competition' });
    expect(await screen.findByText('No competitor counts')).toBeVisible();
    expect(screen.getByText(/read for Google AI Overview only/)).toBeVisible();
    expect(screen.queryByText('cybernx.com')).not.toBeInTheDocument();
  });

  it('says a brand that was added has no tracked competitors', async () => {
    renderFootprint(
      'viewer',
      { searchParams: 'brand=cleanstart.com&platform=google_ai_overview' },
      { tab: 'competition' },
    );
    expect(await screen.findByText(/Competitors are tracked for your site only/)).toBeVisible();
  });

  it('shows "No data for this platform" for Gemini', async () => {
    renderFootprint('viewer', { searchParams: 'platform=gemini_web' }, { tab: 'competition' });
    expect(await screen.findByText('No data for this platform')).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = renderFootprint(
      'viewer',
      { searchParams: 'platform=google_ai_overview' },
      { tab: 'competition' },
    );
    await screen.findByRole('table', { name: /^Sites the answers cite/ });
    expect(await axe(container)).toHaveNoViolations();
  });
});
