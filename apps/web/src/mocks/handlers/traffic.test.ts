import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { MOCK_PROJECTS, MOCK_WORKSPACE } from '../fixtures';
import type { Schemas } from '@/lib/api/types';
import { mockBrowser, type MockBrowser } from '@/test/mock-api';

/**
 * The route `fp/traffic` of the mock (GA4 all traffic). The answer is read through a strict shape declared against
 * the generated type, so a member the mock leaves out or adds that the schema does not have fails the parse.
 */
const COUNTS = z.strictObject({
  sessions: z.number(),
  engaged_sessions: z.number(),
  key_events: z.string(),
  revenue: z.string(),
});
const VALUE = COUNTS.extend({ previous: COUNTS.nullable() });
const WINDOW = z.strictObject({ from: z.string(), to: z.string(), timezone: z.string() });
const RESPONSE: z.ZodType<Schemas['TrafficResponse']> = z.strictObject({
  data: z.strictObject({
    totals: VALUE.nullable(),
    series: z.array(
      z.strictObject({ day: z.string(), channel_group: z.string(), sessions: z.number(), partial: z.boolean() }),
    ),
    rows: z.array(
      VALUE.extend({
        key: z.string(),
        channel_group: z.string().nullable(),
        source: z.string().nullable(),
        medium: z.string().nullable(),
        url_id: z.number().nullable(),
        url: z.string().nullable(),
      }),
    ),
  }),
  meta: z.strictObject({
    connected: z.boolean(),
    last_success_at: z.string().nullable(),
    data_through: z.string().nullable(),
    traffic_since: z.string().nullable(),
    landing_pages_through: z.string().nullable(),
    partial_date: z.string().nullable(),
    window: WINDOW,
    totals_window: WINDOW.nullable(),
    compare_window: WINDOW.nullable(),
    window_collected: z.boolean(),
    groups_total: z.number(),
    time_zone: z.string().nullable(),
    notes: z.array(z.string()),
  }),
});

/** Thursday 12 November 2026, noon UTC: Berlin's day is the 12th, so the last final day is the 11th. */
const NOW = Date.parse('2026-11-12T12:00:00Z');
const fynix = MOCK_PROJECTS.find((project) => project.slug === 'fynix');
if (fynix === undefined) throw new Error('The fixture project Fynix is missing');
const PROJECT = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${fynix.project_id}`;
const PERIOD = 'from=2026-10-16&to=2026-11-12';

async function read(browser: MockBrowser, query: string): Promise<Schemas['TrafficResponse']> {
  const answer = await browser.call('GET', `${PROJECT}/fp/traffic?${query}`);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return RESPONSE.parse(answer.body);
}

/** The owner links a GA4 property of Fynix, through the same routes the integrations page uses. */
async function linkGa4(browser: MockBrowser): Promise<void> {
  const started = await browser.call('POST', `${PROJECT}/integrations/google/authorize`, {});
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const data = z.object({ authorization_url: z.string() }).parse(started.body.data);
  const connectionId = new URL(data.authorization_url).searchParams.get('connection_id');
  const linked = await browser.call('POST', `${PROJECT}/integrations`, {
    connection_id: connectionId,
    kind: 'ga4',
    external_property: 'properties/398844007',
  });
  expect(linked.status, JSON.stringify(linked.body)).toBe(201);
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the traffic route of the mock', () => {
  it('says the project is not connected, with nothing in it, until GA4 is linked', async () => {
    const answer = await read(mockBrowser('owner'), PERIOD);
    expect(answer.data).toEqual({ totals: null, series: [], rows: [] });
    expect(answer.meta).toMatchObject({ connected: false, data_through: null, traffic_since: null });
  });

  it('answers the totals of final days with the previous period, and the series with today partial', async () => {
    const browser = mockBrowser('owner');
    await linkGa4(browser);
    const answer = await read(browser, PERIOD);
    expect(answer.meta).toMatchObject({
      connected: true,
      data_through: '2026-11-11',
      partial_date: '2026-11-12',
      totals_window: { from: '2026-10-16', to: '2026-11-11' },
      compare_window: { from: '2026-09-19', to: '2026-10-15' },
      window_collected: true,
    });
    expect(answer.data.totals?.previous).not.toBeNull();
    const partial = answer.data.series.filter((point) => point.partial);
    expect(partial.length).toBeGreaterThan(0);
    expect(new Set(partial.map((point) => point.day))).toEqual(new Set(['2026-11-12']));
    const finalSessions = answer.data.series.filter((point) => !point.partial).reduce((sum, p) => sum + p.sessions, 0);
    expect(answer.data.totals?.sessions).toBe(finalSessions);
  });

  it('groups by channel, by source and by landing page, largest first, and cuts at the limit', async () => {
    const browser = mockBrowser('owner');
    await linkGa4(browser);
    const channels = await read(browser, `${PERIOD}&group_by=channel`);
    expect(channels.data.rows[0]?.channel_group).toBe('Organic Search');
    const visits = channels.data.rows.map((row) => row.sessions);
    expect(visits).toEqual([...visits].sort((a, b) => b - a));
    expect(channels.data.rows.reduce((sum, row) => sum + row.sessions, 0)).toBe(channels.data.totals?.sessions);

    const sources = await read(browser, `${PERIOD}&group_by=source&limit=3`);
    expect(sources.data.rows).toHaveLength(3);
    expect(sources.meta.groups_total).toBeGreaterThan(3);
    expect(sources.data.rows[0]?.medium).not.toBeNull();

    const pages = await read(browser, `${PERIOD}&group_by=landing_page`);
    expect(pages.data.rows[0]?.url).toMatch(/^https:\/\//);
    expect(pages.data.rows[0]?.url_id).toEqual(expect.any(Number));
    expect(pages.meta.landing_pages_through).toBe('2026-11-11');
  });

  it('has no previous when the compared period starts before the first collected day', async () => {
    const browser = mockBrowser('owner');
    await linkGa4(browser);
    const answer = await read(browser, 'from=2026-08-20&to=2026-11-11');
    expect(answer.data.totals?.previous).toBeNull();
    expect(answer.meta.compare_window).toBeNull();
  });

  it('refuses a bad window, group or limit the way the route does', async () => {
    const browser = mockBrowser('owner');
    const reversed = await browser.call('GET', `${PROJECT}/fp/traffic?from=2026-11-10&to=2026-11-01`);
    const tooLarge = await browser.call('GET', `${PROJECT}/fp/traffic?from=2026-01-01&to=2026-11-01`);
    const group = await browser.call('GET', `${PROJECT}/fp/traffic?group_by=assistant`);
    const limit = await browser.call('GET', `${PROJECT}/fp/traffic?limit=101`);
    expect([reversed.status, tooLarge.status, group.status, limit.status]).toEqual([422, 422, 422, 422]);
    expect(tooLarge.code).toBe('window_too_large');
  });
});
