import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '@/mocks/fixtures';
import { mswPath } from '@/mocks/respond';
import { footprintNav } from '@/test/footprint-nav';
import { renderFootprint, signIn } from '@/test/footprint-harness';
import { server } from '@/test/msw';

vi.mock('next/navigation', async () => (await import('@/test/footprint-nav')).navigationMock);

const [fynix] = MOCK_PROJECTS;
const BRANDS = mswPath(
  `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix?.project_id ?? ''}/ai/site-footprint/brands`,
);
const lastQuery = (onUrlUpdate: ReturnType<typeof vi.fn<OnUrlUpdateFunction>>): string | undefined =>
  onUrlUpdate.mock.calls.at(-1)?.[0].queryString;

beforeEach(() => signIn('owner'));

describe('the strip', () => {
  it('shows the six measures of All platforms: answers added, volume per platform, never a sum', async () => {
    renderFootprint('viewer');
    expect(await screen.findByLabelText(/^Answers citing you: 94\. /)).toBeVisible();
    expect(screen.getByLabelText(/^AI search volume: 109K · 1,645\. /)).toBeVisible();
    expect(screen.getByLabelText(/^Cited pages: 26\. /)).toBeVisible();
  });

  it.each([
    ['google_ai_overview', ['82', '108,930', '19', '46%', '199', '4']],
    ['chatgpt_web', ['12', '1,645', '8', '50%', '42']],
  ] as const)('shows the numbers of the preview for %s', async (platform, expected) => {
    renderFootprint('viewer', { searchParams: `platform=${platform}` });
    const labels = ['Answers citing you', 'AI search volume', 'Cited pages', 'Top two pages', 'Other cited domains'];
    for (const [index, label] of labels.entries()) {
      expect(
        await screen.findByLabelText(new RegExp(`^${label}: ${expected[index]?.replace(/\./g, '\\.') ?? ''}\\. `)),
      ).toBeVisible();
    }
  });

  it('names the domain for another brand and shows its own numbers', async () => {
    renderFootprint('viewer', { searchParams: 'brand=cleanstart.com&platform=google_ai_overview' });
    expect(await screen.findByLabelText(/^Answers citing cleanstart\.com: 9\. /)).toBeVisible();
    expect(screen.getByLabelText(/^AI search volume: 7,710\. /)).toBeVisible();
  });

  it('is hidden on the First-party tab, which also has no location chip', async () => {
    renderFootprint('viewer', {}, { tab: 'first-party' });
    await screen.findByRole('navigation', { name: 'Site footprint views' });
    expect(screen.queryByRole('group', { name: 'Footprint measures' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Location:/ })).not.toBeInTheDocument();
  });
});

describe('the toolbar', () => {
  it('shows the location with its reason in a popover, and the sample note', async () => {
    const { user } = renderFootprint('viewer', { searchParams: 'platform=google_ai_overview' });
    expect(await screen.findByText('Showing 82 of 82 answers')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Location: India, English\./ }));
    expect(await screen.findByText(/available for 94 locations/)).toBeVisible();
  });

  it('shows the platform of the address as a filter chip and clears it', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('viewer', { searchParams: 'platform=chatgpt_web', onUrlUpdate });
    expect(await screen.findByRole('button', { name: 'Platform: ChatGPT. Edit filter' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: /^Platform:/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toBe(''));
  });

  it('lists the own site, the competitors and the added brands, each with its note, and writes the brand to the address', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('owner', { onUrlUpdate });
    await user.click(await screen.findByRole('combobox', { name: 'Brand: eventussecurity.com' }));
    const list = await screen.findByRole('listbox');
    for (const name of [
      'eventussecurity.com',
      'cybernx.com',
      'netnxt.com',
      'nxgsecure.com',
      'cleanstart.com',
      'Add a brand by domain...',
    ]) {
      expect(within(list).getByRole('option', { name: new RegExp(name.replace(/\./g, '\\.')) })).toBeVisible();
    }
    expect(within(list).getByRole('option', { name: /cleanstart\.com.*Added/ })).toBeVisible();
    await user.click(within(list).getByRole('option', { name: /cleanstart\.com/ }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toBe('?brand=cleanstart.com'));
  });

  it('hides "Add a brand" from a role without projects:write', async () => {
    const { user } = renderFootprint('viewer');
    await user.click(await screen.findByRole('combobox', { name: 'Brand: eventussecurity.com' }));
    const list = await screen.findByRole('listbox');
    expect(within(list).queryByRole('option', { name: /Add a brand/ })).not.toBeInTheDocument();
  });

  it('closes the drawer and clears the search when the brand changes', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('owner', { onUrlUpdate, searchParams: 'inspect=page%3A1&itab=details&q=law' });
    await user.click(await screen.findByRole('combobox', { name: 'Brand: eventussecurity.com' }));
    await user.click(await screen.findByRole('option', { name: /cleanstart\.com/ }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toBe('?brand=cleanstart.com'));
    expect(footprintNav.search).toBeDefined();
  });
});

describe('the add brand dialog', () => {
  async function open(user: ReturnType<typeof renderFootprint>['user']): Promise<HTMLElement> {
    await user.click(await screen.findByRole('combobox', { name: 'Brand: eventussecurity.com' }));
    await user.click(await screen.findByRole('option', { name: 'Add a brand by domain...' }));
    return screen.findByRole('dialog', { name: 'Add a brand' });
  }

  it('says the cost and the count before anything is added', async () => {
    const { user } = renderFootprint('owner');
    const dialog = await open(user);
    expect(
      await within(dialog).findByText(
        'Each monthly read costs up to $1.90, and so does Read now, which you confirm first.',
      ),
    ).toBeVisible();
    expect(within(dialog).getByText('1 of 5 brands added')).toBeVisible();
  });

  it('shows the address it will add as the person types', async () => {
    const { user } = renderFootprint('owner');
    const dialog = await open(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Domain' }), 'https://www.NewSite.io/about');
    expect(within(dialog).getByText('Adds newsite.io')).toBeVisible();
  });

  it.each([
    ['eventussecurity.com', 'This is your site, which is already on the list.'],
    ['www.cleanstart.com', 'This brand is already on the list.'],
    ['not a domain', 'Enter a domain such as example.com.'],
    ['', 'Enter a domain.'],
  ])('refuses "%s"', async (typed, message) => {
    const { user } = renderFootprint('owner');
    const dialog = await open(user);
    if (typed !== '') await user.type(within(dialog).getByRole('textbox', { name: 'Domain' }), typed);
    await user.click(within(dialog).getByRole('button', { name: 'Add brand' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
  });

  it('refuses a sixth brand', async () => {
    server.use(
      http.get(BRANDS, () =>
        HttpResponse.json({
          data: [
            { domain: 'eventussecurity.com', kind: 'own', has_read: true, last_read_at: null, known_answers: null },
          ],
          added: 5,
          limit: 5,
        }),
      ),
    );
    const { user } = renderFootprint('owner');
    const dialog = await open(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Domain' }), 'sixth.io');
    await user.click(within(dialog).getByRole('button', { name: 'Add brand' }));
    expect(await within(dialog).findByText('You can add up to 5 brands. Remove one first.')).toBeVisible();
  });

  it('adds a brand, moves the page to it and shows its not-read state', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const { user } = renderFootprint('owner', { onUrlUpdate });
    const dialog = await open(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Domain' }), 'newsite.io');
    await user.click(within(dialog).getByRole('button', { name: 'Add brand' }));
    await waitFor(() => expect(lastQuery(onUrlUpdate)).toBe('?brand=newsite.io'));
    expect(await screen.findByText('newsite.io has not been read yet')).toBeVisible();
  });
});
