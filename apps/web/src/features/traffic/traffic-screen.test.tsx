import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrafficScreen } from './traffic-screen';
import type { Integration } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { integrationFactory } from '@/mocks/factories/integrations';
import { trafficAnswer } from '@/mocks/ga4-traffic';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders } from '@/test/render';

// jsdom has no canvas: the chart frame draws a stand-in
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => <div data-testid="echart-canvas" /> }));

type Role = Parameters<typeof membershipFactory>[0];

const TRAFFIC = '*/api/v1/workspaces/:w/projects/:p/fp/traffic';
const INTEGRATIONS = '*/api/v1/workspaces/:w/projects/:p/integrations';
const PROJECT = { id: 'p1', slug: 'eventus', name: 'Eventus', timeZone: 'Europe/Berlin', host: 'eventussecurity.com' };
/** Thursday 12 November 2026, noon UTC: Berlin's day is the 12th. */
const NOW = new Date('2026-11-12T12:00:00Z');
const GA4 = integrationFactory({ kind: 'ga4', external_property: 'properties/398844007' });

/** The page has its tiles and range once the route has answered: the range of the totals is on the page only then. */
const ready = (): Promise<HTMLElement> => screen.findByText('Oct 14 to Nov 11, 2026');
/** The tiles are one group of the page; table headers and the chart use some of the same words. */
const tiles = (): HTMLElement => screen.getByRole('group', { name: 'Traffic of the period' });

const serveIntegrations = (rows: Integration[]): void =>
  server.use(
    http.get(INTEGRATIONS, () =>
      HttpResponse.json({ data: rows, page: { offset: 0, limit: 100, total: rows.length } }),
    ),
  );

/** The route answers as the mock does for a connected project; the asked urls are kept. */
function serveTraffic(
  patch: (answer: ReturnType<typeof trafficAnswer>) => JsonBodyType = (answer) => answer,
  /** Holds the answer of an ask until the promise settles, to look at the page while it waits. */
  hold?: (url: URL) => Promise<void> | undefined,
): URL[] {
  const seen: URL[] = [];
  server.use(
    http.get(TRAFFIC, async ({ request }) => {
      const url = new URL(request.url);
      seen.push(url);
      await hold?.(url);
      const answer = trafficAnswer({
        from: url.searchParams.get('from') ?? '',
        to: url.searchParams.get('to') ?? '',
        groupBy: (url.searchParams.get('group_by') ?? 'channel') as 'channel' | 'source' | 'landing_page',
        limit: Number(url.searchParams.get('limit') ?? '25'),
        timezone: 'Europe/Berlin',
        connected: true,
        today: '2026-11-12',
        now: NOW.getTime(),
      });
      return HttpResponse.json(patch(answer));
    }),
  );
  return seen;
}

function renderScreen({ role = 'owner', searchParams }: { role?: Role; searchParams?: string } = {}): ReturnType<
  typeof renderWithProviders
> {
  const ui: ReactElement = (
    <PermissionProvider membership={membershipFactory(role)}>
      <TrafficScreen workspaceId="w1" workspaceSlug="acme" project={PROJECT} />
    </PermissionProvider>
  );
  return renderWithProviders(ui, searchParams === undefined ? {} : { searchParams });
}

beforeEach(() => {
  stubWideScreen();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  serveIntegrations([GA4]);
});
afterEach(() => {
  vi.useRealTimers();
  restoreWideScreen();
});

describe('TrafficScreen', () => {
  it('says Google Analytics is not connected, with the way to connect it, when no property is linked', async () => {
    serveIntegrations([]);
    renderScreen();
    expect(await screen.findByText('Google Analytics is not connected')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Integrations' })).toHaveAttribute(
      'href',
      '/acme/eventus/integrations/google',
    );
  });

  it('ignores a switched off property: it is history, not state', async () => {
    serveIntegrations([{ ...GA4, status: 'disabled' }]);
    renderScreen();
    expect(await screen.findByText('Google Analytics is not connected')).toBeInTheDocument();
  });

  it('says the traffic is not collected yet when a property is linked and no day is stored', async () => {
    serveTraffic((answer) => ({
      data: { totals: null, series: [], rows: [] },
      meta: { ...answer.meta, traffic_since: null, data_through: null },
    }));
    renderScreen();
    expect(await screen.findByText('Traffic is not collected yet')).toBeInTheDocument();
  });

  it('shows the five tiles and the range of the totals once the route answers', async () => {
    serveTraffic();
    renderScreen();
    // 30 days ending 12 November, summed to the last final day, the 11th
    await ready();
    for (const label of ['Visits', 'Engaged visits', 'Engagement rate', 'Key events', 'Revenue']) {
      expect(within(tiles()).getByText(label)).toBeInTheDocument();
    }
  });

  it('asks the route for the 30 days that end on the project day, and for 90 when that is chosen', async () => {
    const seen = serveTraffic();
    const { user } = renderScreen();
    await ready();
    expect(seen[0]?.searchParams.get('from')).toBe('2026-10-14');
    expect(seen[0]?.searchParams.get('to')).toBe('2026-11-12');
    await user.click(screen.getByRole('button', { name: /^Period: Last 30 days|^Date range: Last 30 days/ }));
    await user.click(screen.getByRole('button', { name: /^Last 90 days/ }));
    await waitFor(() => expect(seen.some((url) => url.searchParams.get('from') === '2026-08-15')).toBe(true));
  });

  it('offers this month, last month, 30 and 90 days in the shared picker, 30 days chosen', async () => {
    serveTraffic();
    const { user } = renderScreen();
    await ready();
    await user.click(screen.getByRole('button', { name: /^Date range: Last 30 days/ }));
    expect(screen.getByRole('button', { name: /^This month/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^Last month/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^Last 30 days/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Last 90 days/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('reads the period from the address', async () => {
    const seen = serveTraffic();
    renderScreen({ searchParams: 'win=this_month' });
    await screen.findByText('Nov 1 to Nov 11, 2026');
    expect(seen[0]?.searchParams.get('from')).toBe('2026-11-01');
    expect(screen.getByRole('button', { name: /^Date range: This month/ })).toBeInTheDocument();
  });

  it('opens an old link: days=7 and days=28 as Last 30 days, days=90 as Last 90 days', async () => {
    for (const [query, from] of [
      ['days=7', '2026-10-14'],
      ['days=28', '2026-10-14'],
      ['days=90', '2026-08-15'],
    ] as const) {
      const seen = serveTraffic();
      const { unmount } = renderScreen({ searchParams: query });
      await waitFor(() => expect(seen[0]?.searchParams.get('from')).toBe(from));
      unmount();
    }
  });

  it('shows the sync control of GA4 to a member who can run syncs', async () => {
    serveTraffic();
    renderScreen();
    expect(await screen.findByRole('button', { name: /^Sync (Google Analytics )?now$/ })).toBeInTheDocument();
  });

  it('draws the daily chart by channel under the tiles, with today marked', async () => {
    serveTraffic();
    renderScreen();
    expect(await screen.findByText('Today so far, may still change')).toBeInTheDocument();
    expect(screen.getByText('Visits by day and channel')).toBeInTheDocument();
    expect(await screen.findByTestId('echart-canvas')).toBeInTheDocument();
  });

  it('lists the channels under the chart and changes to sources and landing pages', async () => {
    const seen = serveTraffic();
    const { user } = renderScreen();
    expect(await screen.findByRole('table', { name: 'Visits by channel, for the period' })).toBeInTheDocument();
    expect(await screen.findByRole('rowheader', { name: 'Organic Search' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Landing pages' }));
    await waitFor(() => expect(seen.some((url) => url.searchParams.get('group_by') === 'landing_page')).toBe(true));
  });

  it('reads the grouping from the address', async () => {
    const seen = serveTraffic();
    renderScreen({ searchParams: 'by=source' });
    await screen.findByText('Visits by source and medium');
    await waitFor(() => expect(seen[0]?.searchParams.get('group_by')).toBe('source'));
  });

  it('says landing pages are not collected yet when the run stored none', async () => {
    serveTraffic((answer) => ({
      data: { ...answer.data, rows: [] },
      meta: { ...answer.meta, landing_pages_through: null, groups_total: 0 },
    }));
    renderScreen({ searchParams: 'by=landing_page' });
    expect(await screen.findByText('Landing pages are not collected yet')).toBeInTheDocument();
  });

  it('asks for the eight largest groups, so that the table fits under the chart', async () => {
    const seen = serveTraffic();
    renderScreen();
    await ready();
    expect(seen[0]?.searchParams.get('limit')).toBe('8');
  });

  it('does not show the rows of the other grouping under the new heading while the new rows load', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    serveTraffic(undefined, (url) => (url.searchParams.get('group_by') === 'landing_page' ? gate : undefined));
    const { user } = renderScreen();
    expect(await screen.findByRole('rowheader', { name: 'Organic Search' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Landing pages' }));
    expect(await screen.findByRole('heading', { name: 'Visits by landing page' })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: 'Organic Search' })).toBeNull();
    expect(screen.queryByTestId('echart-canvas')).toBeNull();
    release();
    expect(await screen.findByRole('rowheader', { name: '/pricing' })).toBeInTheDocument();
  });

  it('does not show the numbers of the other period while those of the new period load', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    serveTraffic(undefined, (url) => (url.searchParams.get('from') === '2026-11-01' ? gate : undefined));
    const { user } = renderScreen();
    await ready();
    expect(screen.getByRole('rowheader', { name: 'Organic Search' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Date range: Last 30 days/ }));
    await user.click(screen.getByRole('button', { name: /^This month/ }));
    await waitFor(() => expect(screen.queryByRole('rowheader', { name: 'Organic Search' })).toBeNull());
    expect(screen.queryByText('Oct 14 to Nov 11, 2026')).toBeNull();
    expect(screen.queryByTestId('echart-canvas')).toBeNull();
    release();
    expect(await screen.findByText('Nov 1 to Nov 11, 2026')).toBeInTheDocument();
    expect(await screen.findByRole('rowheader', { name: 'Organic Search' })).toBeInTheDocument();
  });

  it('says what the answer says about its numbers only when it applies', async () => {
    serveTraffic();
    renderScreen();
    await ready();
    expect(screen.queryByText(/collected from/)).toBeNull();
    expect(screen.queryByText(/not collected in full/)).toBeNull();
    expect(screen.queryByText(/finished day/)).toBeNull();
  });

  it('says the numbers count only the days collected when the period starts before the first stored day', async () => {
    serveTraffic((answer) => ({
      ...answer,
      meta: { ...answer.meta, window_collected: false, traffic_since: '2026-11-01' },
    }));
    renderScreen();
    expect(
      await screen.findByText(
        'Visits are collected from Nov 1, 2026. The numbers of this period count only the days from then.',
      ),
    ).toBeInTheDocument();
  });

  it('says why no change is shown when the previous period is not collected', async () => {
    serveTraffic((answer) => ({ ...answer, meta: { ...answer.meta, compare_window: null } }));
    renderScreen();
    expect(
      await screen.findByText('No change is shown: the previous period is not collected in full.'),
    ).toBeInTheDocument();
  });

  it('says why the tiles are Not known when the period has no finished day', async () => {
    serveTraffic((answer) => ({
      data: { totals: null, series: answer.data.series.slice(0, 1), rows: [] },
      meta: { ...answer.meta, totals_window: null, compare_window: null },
    }));
    renderScreen();
    expect(
      await screen.findByText('The numbers of the period need one finished day, and there is none yet.'),
    ).toBeInTheDocument();
    expect(within(tiles()).getAllByText('Not known').length).toBeGreaterThan(0);
    expect(screen.queryByText(/not collected in full/)).toBeNull();
  });

  it('says Google Analytics is not connected when the answer says the project is not', async () => {
    serveTraffic((answer) => ({
      data: { totals: null, series: [], rows: [] },
      meta: { ...answer.meta, connected: false, traffic_since: null, data_through: null },
    }));
    renderScreen();
    expect(await screen.findByText('Google Analytics is not connected')).toBeInTheDocument();
    expect(screen.queryByText('Traffic is not collected yet')).toBeNull();
  });

  it('says it could not load, with Try again, when the route fails', async () => {
    server.use(http.get(TRAFFIC, () => HttpResponse.json({ code: 'internal_error' }, { status: 500 })));
    renderScreen();
    expect(await screen.findByText('Traffic did not load')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows no content to a member without data:read', async () => {
    const membership = membershipFactory('owner');
    renderWithProviders(
      <PermissionProvider membership={{ ...membership, permissions: [] }}>
        <TrafficScreen workspaceId="w1" workspaceSlug="acme" project={PROJECT} />
      </PermissionProvider>,
    );
    expect(await screen.findByText('You cannot see traffic')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Traffic of the period' })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    serveTraffic();
    const { container } = renderScreen();
    await ready();
    expect(await axe(container)).toHaveNoViolations();
  });
});
