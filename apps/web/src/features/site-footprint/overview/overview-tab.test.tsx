import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OWN_READ } from '@/mocks/site-footprint-fixture';
import { lastSeenMonths, trend } from '@/mocks/site-footprint-model';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { axe } from '@/test/axe';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

beforeEach(() => {
  signIn('viewer');
});

/** The card with this title: the frame (a section) around its heading. */
async function card(title: string | RegExp): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: title });
  const frame = heading.closest('section');
  if (frame === null) throw new Error(`No card around ${String(title)}`);
  return frame;
}

describe('the Overview tab', () => {
  it('draws the cards of the own site on Google AI Overview', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    for (const title of [
      'Answers citing you by month',
      'AI search volume by month, Google AI Overview',
      'Whose pages these answers cite',
      'Parts of your site that AI cites',
      'Answers by AI search volume',
      'When the sample last saw these answers',
      'Your pages AI cites most',
      'Cited in the same answers',
      'Prompts with the most AI search volume that cite your site',
      'What each data set covers',
    ]) {
      expect(await card(title)).toBeVisible();
    }
    // Answers by platform exists only where answers add up
    expect(screen.queryByRole('heading', { name: 'Answers by platform' })).not.toBeInTheDocument();
  });

  it('under All platforms adds Answers by platform and draws both volume charts in one card, each on its own scale', async () => {
    renderFootprint('viewer');
    expect(await card('Answers by platform')).toBeVisible();
    const frame = await card('AI search volume by month');
    expect(within(frame).getByRole('img', { name: 'Google AI Overview' })).toBeVisible();
    expect(within(frame).getByRole('img', { name: 'ChatGPT' })).toBeVisible();
    // One card for both platforms, never a second one
    expect(screen.queryByRole('heading', { name: /AI search volume by month, / })).not.toBeInTheDocument();
  });

  it('places the eleven cards in the order of the design preview, Answers by platform only under All platforms', async () => {
    renderFootprint('viewer');
    await card('What each data set covers');
    const titles = within(screen.getByRole('region', { name: 'Overview cards' }))
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual([
      'Answers citing you by month',
      'Your pages AI cites most',
      'AI search volume by month',
      'Whose pages these answers cite',
      'Cited in the same answers',
      'Parts of your site that AI cites',
      'Answers by AI search volume',
      'When the sample last saw these answers',
      'Prompts with the most AI search volume that cite your site',
      'Answers by platform',
      'What each data set covers',
    ]);
  });

  it('under All platforms draws Whose pages these answers cite as one ring per platform, each with its own share', async () => {
    renderFootprint('viewer');
    const frame = await card('Whose pages these answers cite');
    const table = within(frame).getAllByRole('table')[0] as HTMLElement;
    expect(within(table).getByRole('columnheader', { name: /Google AI Overview/ })).toBeVisible();
    expect(within(table).getByRole('columnheader', { name: /ChatGPT/ })).toBeVisible();
    // The captured read: 12% of the Google AI Overview links and 20% of the ChatGPT links are the site's own
    const yours = within(table)
      .getAllByRole('row')
      .find((row) => /Your pages/.test(row.textContent ?? ''));
    expect(yours).toHaveTextContent('12%');
    expect(yours).toHaveTextContent('20%');
  });

  it('under one platform keeps the single ring with the share of that platform', async () => {
    renderFootprint('viewer', { searchParams: 'platform=chatgpt_web' });
    const frame = await card('Whose pages these answers cite');
    expect(within(frame).getAllByText('20% yours').length).toBeGreaterThan(0);
    expect(within(frame).queryByRole('columnheader', { name: /Google AI Overview/ })).not.toBeInTheDocument();
  });

  it('gives the volume card a table with both platforms, a platform by column and never a sum', async () => {
    const { user } = renderFootprint('viewer');
    const frame = await card('AI search volume by month');
    await user.click(within(frame).getByRole('button', { name: 'Table' }));
    const table = await within(frame).findByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'Google AI Overview', 'ChatGPT']);
    const first = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(first).toHaveTextContent('Aug 2025');
  });

  it('gives every chart a table version that equals its series', async () => {
    const { user } = renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('Answers citing you by month');
    await user.click(within(frame).getByRole('button', { name: 'Table' }));
    const table = await within(frame).findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    const months = trend(OWN_READ, 'google_ai_overview');
    expect(rows).toHaveLength(months.length);
    expect(rows[0]).toHaveTextContent(`Aug 2025`);
    expect(rows[0]).toHaveTextContent(String(months[0]?.answers));
    expect(rows.at(-1)).toHaveTextContent(String(months.at(-1)?.answers));
  });

  it('draws the last-seen months from the first to the last month with one, empty months as 0', async () => {
    const { user } = renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('When the sample last saw these answers');
    await user.click(within(frame).getByRole('button', { name: 'Table' }));
    const rows = within(await within(frame).findByRole('table'))
      .getAllByRole('row')
      .slice(1);
    const expected = lastSeenMonths(OWN_READ, 'google_ai_overview');
    expect(rows).toHaveLength(expected.length);
    const total = rows.reduce((sum, row) => sum + Number(within(row).getAllByRole('cell').at(-1)?.textContent ?? 0), 0);
    expect(total).toBe(82);
  });

  it('shows the exact shares of the ring in a table under it', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('Whose pages these answers cite');
    const table = within(frame).getByRole('table', { name: 'Links in the sampled answers by whose page they lead to' });
    for (const name of ['Your pages', "A competitor's pages", "Other sites' pages"]) {
      expect(within(table).getByRole('rowheader', { name })).toBeVisible();
    }
  });

  it('says in words which data set covers which platform, leaving no blank cell', async () => {
    renderFootprint('viewer');
    const frame = await card('What each data set covers');
    const table = within(frame).getByRole('table', { name: 'Which data set covers which platform' });
    expect(within(table).getAllByRole('row')).toHaveLength(7);
    expect(within(table).getAllByText('Not covered').length).toBeGreaterThan(5);
    for (const cell of within(table).getAllByRole('cell')) expect(cell.textContent?.trim()).not.toBe('');
    expect(within(table).getByText('United States, English only')).toBeVisible();
  });

  it('lists the prompts with their own volume, also under All platforms', async () => {
    renderFootprint('viewer');
    const frame = await card('Prompts with the most AI search volume that cite your site');
    const table = within(frame).getByRole('table');
    expect(within(table).queryByText('Not known')).not.toBeInTheDocument();
    expect(within(table).getByText('33,100')).toBeVisible();
  });

  it('lists the pages of the own site most cited first', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('Your pages AI cites most');
    const rows = within(frame).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent(/cited in 20 answers, 24% of the answers that cite your site/);
  });

  it('puts each count of the pages card beside its share of the answers, and links to all the pages', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('Your pages AI cites most');
    expect(within(frame).getAllByText('20 \u00b7 24%').length).toBeGreaterThan(0);
    const link = within(frame).getByRole('link', { name: 'All 19 pages' });
    expect(link.getAttribute('href')).toMatch(/\/ai\/site-footprint\/pages\?.*platform=google_ai_overview/);
  });

  it('puts each count of the domains card beside its share, and links to all the other domains', async () => {
    renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    const frame = await card('Cited in the same answers');
    expect(within(frame).getAllByRole('listitem')[0]).toHaveTextContent(/\d+ \u00b7 \d+%/);
    expect(within(frame).getAllByRole('listitem')).toHaveLength(8);
    const link = within(frame).getByRole('link', { name: 'All 199 domains' });
    expect(link.getAttribute('href')).toMatch(/\/ai\/site-footprint\/competition\?.*platform=google_ai_overview/);
  });

  it('names the domain on every card for another brand', async () => {
    renderFootprint('viewer', { searchParams: 'brand=cleanstart.com&platform=google_ai_overview' });
    expect(await card('Answers citing cleanstart.com by month')).toBeVisible();
    expect(await card('Pages of cleanstart.com that AI cites most')).toBeVisible();
    expect(await card('Parts of cleanstart.com that AI cites')).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    await card('What each data set covers');
    expect(await axe(container)).toHaveNoViolations();
  });
});
