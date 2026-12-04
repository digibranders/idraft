import { screen, waitFor, within } from '@testing-library/react';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OWN_READ } from '@/mocks/site-footprint-fixture';
import { pageRows } from '@/mocks/site-footprint-model';
import { axe } from '@/test/axe';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const lastQuery = (onUrlUpdate: ReturnType<typeof vi.fn<OnUrlUpdateFunction>>): string | undefined =>
  onUrlUpdate.mock.calls.at(-1)?.[0].queryString;
const GOOGLE = 'platform=google_ai_overview';
const TABLE = 'Your pages the answers cite';

beforeEach(() => {
  signIn('viewer');
  stubWideScreen();
});
afterEach(restoreWideScreen);

describe('the Pages tab', () => {
  it('lists the pages of the own site, most cited first, with the sample footer', async () => {
    renderFootprint('viewer', { searchParams: GOOGLE }, { tab: 'pages' });
    const table = await screen.findByRole('table', { name: TABLE });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(19);
    expect(rows[0]).toHaveTextContent('20');
    expect(await screen.findByText('19 rows')).toBeVisible();
  });

  it('shows the Platform column under All platforms only, and the volume as Not known with its reason', async () => {
    const { unmount } = renderFootprint('viewer', {}, { tab: 'pages' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('columnheader', { name: /Platform/ })).toBeVisible();
    expect(within(table).getAllByText('Not known').length).toBeGreaterThan(0);
    unmount();
    renderFootprint('viewer', { searchParams: GOOGLE }, { tab: 'pages' });
    const single = await screen.findByRole('table', { name: TABLE });
    expect(within(single).queryByRole('columnheader', { name: /Platform/ })).not.toBeInTheDocument();
    expect(within(single).queryByText('Not known')).not.toBeInTheDocument();
  });

  it('writes the toggle to the address and lists the pages of other sites cited with the own site', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: GOOGLE }, { tab: 'pages' });
    await screen.findByRole('table', { name: TABLE });
    await user.click(screen.getByRole('button', { name: /^Cited with you/ }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('owner=cited-with'));
    expect(await screen.findByRole('table', { name: 'Pages of other sites cited in the same answers' })).toBeVisible();
    expect(await screen.findByRole('columnheader', { name: /Site/ })).toBeVisible();
  });

  it('writes the search to the address after typing pauses and narrows the rows', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: GOOGLE }, { tab: 'pages' });
    await screen.findByRole('table', { name: TABLE });
    await user.type(screen.getByRole('searchbox', { name: 'Search this table' }), 'cyber-law');
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('q=cyber-law'));
    await waitFor(() =>
      expect(within(screen.getByRole('table', { name: TABLE })).getAllByRole('row').length).toBeLessThan(20),
    );
    const paths = within(screen.getByRole('table', { name: TABLE })).getAllByRole('button', { name: /^Open / });
    for (const button of paths) expect(button).toHaveAccessibleName(/cyber-law/);
  });

  it('says no page matches, with a button that clears the search', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: `${GOOGLE}&q=zzzz` }, { tab: 'pages' });
    expect(await screen.findByText('No page matches')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).not.toContain('q='));
  });

  it('sets aria-sort on the sorted header and writes a new sort to the address', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: GOOGLE }, { tab: 'pages' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('columnheader', { name: /Answers/ })).toHaveAttribute('aria-sort', 'descending');
    await user.click(within(table).getByRole('button', { name: /Last seen/ }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('sort='));
    await waitFor(() =>
      expect(
        within(screen.getByRole('table', { name: TABLE })).getByRole('columnheader', { name: /Last seen/ }),
      ).toHaveAttribute('aria-sort'),
    );
  });

  it('gives each page its share of the answers that cite the site, next to the answers', async () => {
    renderFootprint('viewer', { searchParams: GOOGLE }, { tab: 'pages' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('columnheader', { name: /Share/ })).toBeVisible();
    // The first page: 20 of the 82 answers of Google AI Overview
    const first = within(table).getAllByRole('row')[1];
    if (first === undefined) throw new Error('The table has no row');
    expect(within(first).getByText('20')).toBeVisible();
    expect(within(first).getByText('24%')).toBeVisible();
  });

  it('counts both lists in the toggle: the strip for your pages, the other total of the API for cited with you', async () => {
    renderFootprint('viewer', {}, { tab: 'pages' });
    // Under All platforms the captured read has 26 pages of the site and 358 pages cited with it
    expect(await screen.findByRole('button', { name: 'Your pages 26' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Cited with you 358' })).toBeVisible();
  });

  it('passes axe', async () => {
    const { container } = renderFootprint('viewer', { searchParams: GOOGLE }, { tab: 'pages' });
    await screen.findByRole('table', { name: TABLE });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the page drawer', () => {
  const first = pageRows(OWN_READ, 'google_ai_overview', true)[0];
  const encoded = encodeURIComponent(`footprint-page:${first?.id ?? ''}`);

  it('opens from a pasted inspect link, with the prompts that cite the page', async () => {
    renderFootprint('viewer', { searchParams: `${GOOGLE}&inspect=${encoded}` }, { tab: 'pages' });
    const drawer = await screen.findByRole('complementary');
    expect(drawer).toHaveTextContent('Page');
    expect(await within(drawer).findByText('Prompts that cite this page')).toBeVisible();
    expect(within(drawer).getAllByRole('button', { name: /^Open prompt / }).length).toBe(20);
  });

  it('shows the details tab with the address of the page', async () => {
    const { user } = renderFootprint('viewer', { searchParams: `${GOOGLE}&inspect=${encoded}` }, { tab: 'pages' });
    const drawer = await screen.findByRole('complementary');
    await user.click(within(drawer).getByRole('tab', { name: 'Details' }));
    expect(await within(drawer).findByText(first?.url ?? '', { exact: false })).toBeVisible();
  });

  it('says a page nothing cites here is not cited, an answer and not an error', async () => {
    renderFootprint(
      'viewer',
      { searchParams: `${GOOGLE}&inspect=${encodeURIComponent('footprint-page:https://nowhere.test/x')}` },
      { tab: 'pages' },
    );
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText('Not cited here')).toBeVisible();
  });

  it('opens from a row, marks it, steps to the next page on J, and Escape closes it', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: GOOGLE }, { tab: 'pages' });
    const table = await screen.findByRole('table', { name: TABLE });
    const [row] = within(table).getAllByRole('button', { name: /^Open / });
    if (row === undefined) throw new Error('No row');
    await user.click(row);
    const drawer = await screen.findByRole('complementary');
    expect(row.closest('tr')).toHaveAttribute('data-active');
    expect(await within(drawer).findByText(/^1 of 19$/)).toBeVisible();
    await waitFor(() => expect(drawer).toContainElement(document.activeElement as HTMLElement));
    const opened = lastQuery(onUrlUpdate);
    await user.keyboard('j');
    await waitFor(() => expect(lastQuery(onUrlUpdate)).not.toBe(opened));
    expect(await within(screen.getByRole('complementary')).findByText(/^2 of 19$/)).toBeVisible();
    await user.unhover(row);
    await waitFor(() => expect(document.querySelector('[data-slot="tooltip"]:not([data-ending-style])')).toBeNull());
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    await user.keyboard('{Escape}');
    expect(back).toHaveBeenCalledOnce();
  });
});
