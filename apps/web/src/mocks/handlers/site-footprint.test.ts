import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { resetFootprintMock } from './site-footprint';
import { MOCK_PROJECTS, MOCK_WORKSPACE } from '../fixtures';
import { ESTIMATE_USD } from '../site-footprint-fixture';
import { mockBrowser } from '@/test/mock-api';

const [project] = MOCK_PROJECTS;
if (project === undefined) throw new Error('The fixture projects are missing');
const P = `/api/v1/workspaces/${MOCK_WORKSPACE.workspace_id}/projects/${project.project_id}/ai/site-footprint`;

const STRIP = z.object({
  strip: z.object({
    answers: z.number(),
    volume: z.number().nullable(),
    pages: z.number(),
    other_domains: z.number(),
    seen_30d: z.number(),
  }),
});
const BRANDS = z.object({
  data: z.array(z.object({ domain: z.string(), kind: z.string(), known_answers: z.number().nullable() })),
  added: z.number(),
  limit: z.number(),
});

beforeEach(resetFootprintMock);

describe('the Site footprint routes', () => {
  it('answers the overview of each platform with the preview numbers', async () => {
    const viewer = mockBrowser('viewer');
    const google = STRIP.parse((await viewer.call('GET', `${P}?platform=google_ai_overview`)).body);
    expect(google.strip).toMatchObject({ answers: 82, volume: 108_930, pages: 19, other_domains: 199, seen_30d: 4 });
    const chat = STRIP.parse((await viewer.call('GET', `${P}?platform=chatgpt_web`)).body);
    expect(chat.strip).toMatchObject({ answers: 12, volume: 1645, pages: 8, other_domains: 42 });
    const all = STRIP.parse((await viewer.call('GET', P)).body);
    expect(all.strip).toMatchObject({ answers: 94, volume: null });
  });

  it('keeps the card fields in the overview', async () => {
    const { body } = await mockBrowser('viewer').call('GET', `${P}?platform=google_ai_overview`);
    expect(body).toMatchObject({ brand: 'eventussecurity.com', state: 'ready', sample: { stored: 82, total: 82 } });
    for (const field of ['source_mix', 'sections', 'demand_bands', 'last_seen_months', 'trend'])
      expect(body[field]).toBeTruthy();
  });

  it('keys every route by brand: the second read has its own numbers', async () => {
    const viewer = mockBrowser('viewer');
    const google = STRIP.parse(
      (await viewer.call('GET', `${P}?brand=cleanstart.com&platform=google_ai_overview`)).body,
    );
    expect(google.strip).toMatchObject({ answers: 9, volume: 7710 });
    const chat = STRIP.parse((await viewer.call('GET', `${P}?brand=cleanstart.com&platform=chatgpt_web`)).body);
    expect(chat.strip).toMatchObject({ answers: 4, volume: 17 });
  });

  it('answers no_read with the known count for a tracked competitor, and nothing invented', async () => {
    const { body } = await mockBrowser('viewer').call('GET', `${P}?brand=cybernx.com`);
    expect(body).toMatchObject({ state: 'no_read', strip: null, known_answers: 43 });
  });

  it('refuses a brand that is not on the list', async () => {
    const answer = await mockBrowser('viewer').call('GET', `${P}?brand=example.org`);
    expect(answer.status).toBe(422);
  });

  it('forces the four page states with mock_state', async () => {
    const viewer = mockBrowser('viewer');
    for (const state of ['disabled', 'market_unavailable', 'no_read', 'failed']) {
      const { body } = await viewer.call('GET', `${P}?mock_state=${state}`);
      expect(body).toMatchObject({ state, strip: null });
      expect(typeof body.state_reason).toBe('string');
    }
  });

  it('pages, sorts and searches the pages of the brand', async () => {
    const viewer = mockBrowser('viewer');
    const rows = z.object({
      data: z.array(z.object({ path: z.string(), answers: z.number() })),
      page: z.object({ total: z.number() }),
    });
    const first = rows.parse((await viewer.call('GET', `${P}/pages?platform=google_ai_overview&limit=5`)).body);
    expect(first.page.total).toBe(19);
    expect(first.data).toHaveLength(5);
    expect(first.data[0]?.answers).toBe(20);
    const ascending = rows.parse(
      (await viewer.call('GET', `${P}/pages?platform=google_ai_overview&sort=answers`)).body,
    );
    expect(ascending.data[0]?.answers).toBeLessThanOrEqual(ascending.data[1]?.answers ?? 0);
    const found = rows.parse((await viewer.call('GET', `${P}/pages?platform=google_ai_overview&q=cyber-law`)).body);
    expect(found.data.length).toBeGreaterThan(0);
    expect(found.data.every((row) => row.path.includes('cyber-law'))).toBe(true);
    const others = rows.parse(
      (await viewer.call('GET', `${P}/pages?platform=google_ai_overview&scope=cited-with&limit=1`)).body,
    );
    expect(others.page.total).toBeGreaterThan(19);
    expect((await viewer.call('GET', `${P}/pages?sort=bogus`)).status).toBe(422);
  });

  it('lists prompts with fan-out for ChatGPT only, each with its own volume under all', async () => {
    const viewer = mockBrowser('viewer');
    const rows = z.object({
      data: z.array(z.object({ platform: z.string(), volume: z.number(), fanout: z.array(z.string()).nullable() })),
    });
    const chat = rows.parse((await viewer.call('GET', `${P}/prompts?platform=chatgpt_web`)).body);
    expect(chat.data.every((row) => row.fanout !== null)).toBe(true);
    const google = rows.parse((await viewer.call('GET', `${P}/prompts?platform=google_ai_overview&limit=3`)).body);
    expect(google.data.every((row) => row.fanout === null)).toBe(true);
    const all = rows.parse((await viewer.call('GET', `${P}/prompts?limit=200`)).body);
    // A prompt belongs to one platform, so its volume is its own under All platforms too
    expect(Math.max(...all.data.map((row) => row.volume))).toBe(33_100);
  });

  it('opens a page and a prompt by id, and 404s for an unknown one', async () => {
    const viewer = mockBrowser('viewer');
    const pages = z.object({ data: z.array(z.object({ id: z.string() })) });
    const [page] = pages.parse((await viewer.call('GET', `${P}/pages?platform=google_ai_overview&limit=1`)).body).data;
    const detail = await viewer.call(
      'GET',
      `${P}/pages/${encodeURIComponent(page?.id ?? '')}?platform=google_ai_overview`,
    );
    expect(detail.status).toBe(200);
    expect(detail.body.prompts).toBeTruthy();
    const prompts = z.object({ data: z.array(z.object({ id: z.string() })) });
    const [prompt] = prompts.parse(
      (await viewer.call('GET', `${P}/prompts?platform=google_ai_overview&limit=1`)).body,
    ).data;
    const answer = await viewer.call('GET', `${P}/prompts/${prompt?.id ?? ''}?platform=google_ai_overview`);
    expect(answer.body).toMatchObject({ excerpt: expect.any(String) });
    expect((await viewer.call('GET', `${P}/prompts/nope`)).status).toBe(404);
  });

  it('answers the competition with the tracked competitors next to the own site', async () => {
    const { body } = await mockBrowser('viewer').call('GET', `${P}/competition?platform=google_ai_overview`);
    const competitors = z.array(z.object({ domain: z.string(), answers: z.number() })).parse(body.competitors);
    expect(competitors.map((row) => row.domain)).toEqual([
      'eventussecurity.com',
      'cybernx.com',
      'netnxt.com',
      'nxgsecure.com',
    ]);
    expect(competitors[0]?.answers).toBe(82);
  });

  it('says the first-party report covers the own site only for another brand', async () => {
    const viewer = mockBrowser('viewer');
    expect((await viewer.call('GET', `${P}/first-party`)).body).toMatchObject({ state: 'ok' });
    expect((await viewer.call('GET', `${P}/first-party?brand=cleanstart.com`)).body).toMatchObject({
      state: 'own_site_only',
    });
  });

  it('adds and removes a brand, refusing the own site, a duplicate, a bad domain and a sixth', async () => {
    const owner = mockBrowser('owner');
    const before = BRANDS.parse((await owner.call('GET', `${P}/brands`)).body);
    expect(before.data.map((row) => row.kind)).toEqual(['own', 'competitor', 'competitor', 'competitor', 'added']);
    expect((await owner.call('POST', `${P}/brands`, { domain: 'eventussecurity.com' })).status).toBe(409);
    expect((await owner.call('POST', `${P}/brands`, { domain: 'cleanstart.com' })).status).toBe(409);
    expect((await owner.call('POST', `${P}/brands`, { domain: 'not a domain' })).status).toBe(422);
    const added = await owner.call('POST', `${P}/brands`, { domain: 'https://www.Example.org/path' });
    expect(added.status).toBe(201);
    expect(added.body.domain).toBe('example.org');
    for (const host of ['a.io', 'b.io', 'c.io'])
      expect((await owner.call('POST', `${P}/brands`, { domain: host })).status).toBe(201);
    const sixth = await owner.call('POST', `${P}/brands`, { domain: 'd.io' });
    expect(sixth.status).toBe(422);
    expect(sixth.code).toBe('brand_limit');
    expect((await owner.call('DELETE', `${P}/brands?domain=example.org`)).status).toBe(204);
    expect(BRANDS.parse((await owner.call('GET', `${P}/brands`)).body).added).toBe(4);
    expect((await owner.call('DELETE', `${P}/brands?domain=eventussecurity.com`)).status).toBe(404);
  });

  it('hides the writes from a role without the permission', async () => {
    const viewer = mockBrowser('viewer');
    expect((await viewer.call('POST', `${P}/brands`, { domain: 'x.io' })).status).toBe(403);
    expect((await viewer.call('GET', `${P}/refresh-estimate`)).status).toBe(403);
  });

  it('confirms the estimate before a read, 409 for a stale amount, one read at a time', async () => {
    const owner = mockBrowser('owner');
    const estimate = await owner.call('GET', `${P}/refresh-estimate?brand=cleanstart.com`);
    expect(estimate.body).toMatchObject({ estimate_usd: ESTIMATE_USD, active: false });
    const stale = await owner.call('POST', `${P}/refresh`, { brand: 'cleanstart.com', confirm_estimate_usd: 0.5 });
    expect(stale.status).toBe(409);
    expect(stale.code).toBe('estimate_changed');
    expect(stale.body.estimate_usd).toBe(ESTIMATE_USD);
    expect(
      (await owner.call('POST', `${P}/refresh`, { brand: 'cleanstart.com', confirm_estimate_usd: ESTIMATE_USD }))
        .status,
    ).toBe(202);
    expect((await owner.call('GET', `${P}/refresh-estimate?brand=cleanstart.com`)).body).toMatchObject({
      active: true,
    });
    expect(
      (await owner.call('POST', `${P}/refresh`, { brand: 'cleanstart.com', confirm_estimate_usd: ESTIMATE_USD }))
        .status,
    ).toBe(409);
    expect(
      (await owner.call('POST', `${P}/refresh`, { brand: 'example.org', confirm_estimate_usd: ESTIMATE_USD })).status,
    ).toBe(404);
  });
});
