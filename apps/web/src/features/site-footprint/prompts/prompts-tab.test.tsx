import { screen, waitFor, within } from '@testing-library/react';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EXCERPT_CUT } from '../drawers/prompt-drawer';
import { OWN_READ } from '@/mocks/site-footprint-fixture';
import { axe } from '@/test/axe';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const lastQuery = (onUrlUpdate: ReturnType<typeof vi.fn<OnUrlUpdateFunction>>): string | undefined =>
  onUrlUpdate.mock.calls.at(-1)?.[0].queryString;
const GOOGLE = 'platform=google_ai_overview';
const CHATGPT = 'platform=chatgpt_web';
const TABLE = 'Prompts whose answers cite your site';

beforeEach(() => {
  signIn('viewer');
  stubWideScreen();
});
afterEach(restoreWideScreen);

describe('the Prompts tab', () => {
  it('lists the prompts of Google AI Overview with their volume and no fan-out column', async () => {
    renderFootprint('viewer', { searchParams: GOOGLE }, { tab: 'prompts' });
    const table = await screen.findByRole('table', { name: TABLE });
    // The first page of the list: the next 32 come when the scroll reaches the end
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(50);
    expect(await screen.findByText('82 rows')).toBeVisible();
    expect(within(table).getByRole('columnheader', { name: /AI search volume/ })).toBeVisible();
    expect(within(table).queryByRole('columnheader', { name: /Fan-out queries/ })).not.toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /Platform/ })).not.toBeInTheDocument();
  });

  it('has the fan-out column for ChatGPT only', async () => {
    renderFootprint('viewer', { searchParams: CHATGPT }, { tab: 'prompts' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('columnheader', { name: /Fan-out queries/ })).toBeVisible();
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(12);
  });

  it("shows the Platform column and each prompt's own volume under All platforms, and no fan-out column", async () => {
    renderFootprint('viewer', {}, { tab: 'prompts' });
    const table = await screen.findByRole('table', { name: TABLE });
    expect(within(table).getByRole('columnheader', { name: /Platform/ })).toBeVisible();
    expect(within(table).queryByRole('columnheader', { name: /Fan-out queries/ })).not.toBeInTheDocument();
    expect(within(table).queryByText('Not known')).not.toBeInTheDocument();
    expect(within(table).getByText('33,100')).toBeVisible();
  });

  it('writes the search to the address and narrows the rows', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: GOOGLE }, { tab: 'prompts' });
    await screen.findByRole('table', { name: TABLE });
    await user.type(screen.getByRole('searchbox', { name: 'Search this table' }), 'cyber act');
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toContain('q=cyber+act'));
    await waitFor(() =>
      expect(within(screen.getByRole('table', { name: TABLE })).getAllByRole('row').length).toBeLessThan(83),
    );
  });

  it('passes axe', async () => {
    const { container } = renderFootprint('viewer', { searchParams: CHATGPT }, { tab: 'prompts' });
    await screen.findByRole('table', { name: TABLE });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the prompt drawer', () => {
  const chat = OWN_READ.prompts.filter((answer) => answer.p === 'chat_gpt');
  const long = chat.find((answer) => answer.a.length > EXCERPT_CUT && (answer.fo ?? []).length > 1);
  const short = chat.find((answer) => answer.a.length <= EXCERPT_CUT);
  const link = (id: string | undefined): string =>
    `${CHATGPT}&inspect=${encodeURIComponent(`footprint-prompt:${id ?? ''}`)}`;

  it('opens from a pasted link with the answer and the searches ChatGPT ran', async () => {
    renderFootprint('viewer', { searchParams: link(long?.id) }, { tab: 'prompts' });
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText(long?.q ?? '')).toBeVisible();
    expect(await within(drawer).findByText('Fan-out queries')).toBeVisible();
    for (const query of long?.fo ?? []) expect(within(drawer).getByText(query)).toBeVisible();
  });

  it("shows the prompt's own volume in the header under All platforms", async () => {
    const top = OWN_READ.prompts.find((answer) => answer.v === 33_100);
    renderFootprint(
      'viewer',
      { searchParams: `inspect=${encodeURIComponent(`footprint-prompt:${top?.id ?? ''}`)}` },
      { tab: 'prompts' },
    );
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText('33,100 AI search volume')).toBeVisible();
  });

  it('truncates a long excerpt and opens it with a button the keyboard reaches', async () => {
    const { user } = renderFootprint('viewer', { searchParams: link(long?.id) }, { tab: 'prompts' });
    const drawer = await screen.findByRole('complementary');
    const button = await within(drawer).findByRole('button', { name: 'Show full excerpt' });
    expect(within(drawer).queryByText(long?.a ?? '', { exact: false })).not.toBeInTheDocument();
    button.focus();
    await user.keyboard('{Enter}');
    expect(await within(drawer).findByText(long?.a ?? '', { exact: false })).toBeVisible();
    expect(within(drawer).getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('offers no button for a short excerpt', async () => {
    renderFootprint('viewer', { searchParams: link(short?.id) }, { tab: 'prompts' });
    const drawer = await screen.findByRole('complementary');
    await within(drawer).findByText(short?.q ?? '');
    expect(within(drawer).queryByRole('button', { name: 'Show full excerpt' })).not.toBeInTheDocument();
  });

  it('marks the pages of the brand in the sites cited', async () => {
    const withOwn = chat.find((answer) => answer.s.some(([url]) => url.includes('eventussecurity.com')));
    const { user } = renderFootprint('viewer', { searchParams: link(withOwn?.id) }, { tab: 'prompts' });
    const drawer = await screen.findByRole('complementary');
    await user.click(await within(drawer).findByRole('tab', { name: 'Sites cited' }));
    const table = await within(drawer).findByRole('table', { name: 'Links in the answer' });
    const owned = withOwn?.s.filter(([url]) => url.includes('eventussecurity.com')).length ?? 0;
    const marked = within(table)
      .getAllByRole('row')
      .slice(1)
      .filter((row) => within(row).queryAllByText('Yours').length > 0);
    expect(marked).toHaveLength(owned);
    expect(within(table).getAllByRole('row').length - 1).toBe(withOwn?.s.length);
  });

  it('says there is no such answer for an unknown id', async () => {
    renderFootprint('viewer', { searchParams: link('nope') }, { tab: 'prompts' });
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText('No such answer')).toBeVisible();
  });

  it('opens from a row and steps through the prompts on J', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { onUrlUpdate, searchParams: CHATGPT }, { tab: 'prompts' });
    const table = await screen.findByRole('table', { name: TABLE });
    const [row] = within(table).getAllByRole('button', { name: /^Open / });
    if (row === undefined) throw new Error('No row');
    await user.click(row);
    const drawer = await screen.findByRole('complementary');
    expect(await within(drawer).findByText(/^1 of 12$/)).toBeVisible();
    await waitFor(() => expect(drawer).toContainElement(document.activeElement as HTMLElement));
    const opened = lastQuery(onUrlUpdate);
    await user.keyboard('j');
    await waitFor(() => expect(lastQuery(onUrlUpdate)).not.toBe(opened));
    expect(await within(screen.getByRole('complementary')).findByText(/^2 of 12$/)).toBeVisible();
  });

  it('opens from a prompt listed in the page drawer', async () => {
    const own = chat.find((answer) => answer.s.some(([url]) => url.includes('eventussecurity.com')));
    const ownPage = own?.s.find(([url]) => url.includes('eventussecurity.com'))?.[0];
    const { user } = renderFootprint(
      'viewer',
      { searchParams: `${CHATGPT}&inspect=${encodeURIComponent(`footprint-page:${ownPage ?? ''}`)}` },
      { tab: 'pages' },
    );
    const drawer = await screen.findByRole('complementary');
    await user.click(await within(drawer).findByRole('button', { name: `Open prompt ${own?.q ?? ''}` }));
    await waitFor(() => expect(screen.getByRole('complementary')).toHaveTextContent('Prompt'));
    expect(await screen.findByRole('tab', { name: 'Answer' })).toBeVisible();
  });
});
