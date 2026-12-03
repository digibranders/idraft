import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  addBrandMutation,
  brandsQuery,
  competitionQuery,
  firstPartyQuery,
  footprintKey,
  overviewQuery,
  pageQuery,
  pagesQuery,
  promptQuery,
  promptsQuery,
  refreshEstimateQuery,
  refreshMutation,
  removeBrandMutation,
} from './queries';
import { resetFootprintMock } from '@/mocks/handlers/site-footprint';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { SESSION_COOKIE } from '@/mocks/session';
import { makeQueryClient } from '@/lib/api/query-client';

const [fynix] = MOCK_PROJECTS;
if (fynix === undefined) throw new Error('The fixture projects are missing');
const project = { workspaceId: MOCK_WORKSPACE.workspace_id, projectId: fynix.project_id };
const PREFIX = ['ws', project.workspaceId, 'p', project.projectId, 'ai', 'site-footprint'];

let client: QueryClient;
beforeEach(() => {
  resetFootprintMock();
  client = makeQueryClient({ retry: false });
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser('owner').user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
});

/** The query values of a key: its last element. */
const queryOf = (key: readonly unknown[]): unknown => key.at(-1);

describe('the keys', () => {
  it('start with the project and the footprint path, and leave out the defaults the URL leaves out', () => {
    expect(overviewQuery(project, {}).queryKey).toEqual([...PREFIX, {}]);
    expect(overviewQuery(project, { platform: 'all' }).queryKey).toEqual([...PREFIX, {}]);
    expect(footprintKey(project)).toEqual(PREFIX);
  });

  it('carry the brand and the platform, so a brand change is another cache entry', () => {
    const own = overviewQuery(project, { platform: 'chatgpt_web' }).queryKey;
    const added = overviewQuery(project, { brand: 'cleanstart.com', platform: 'chatgpt_web' }).queryKey;
    expect(queryOf(added)).toEqual({ brand: 'cleanstart.com', platform: 'chatgpt_web' });
    expect(added).not.toEqual(own);
    for (const query of [
      competitionQuery(project, { brand: 'cleanstart.com' }),
      pagesQuery(project, { brand: 'cleanstart.com', scope: 'own', q: '', sort: '-answers' }),
      promptsQuery(project, { brand: 'cleanstart.com', q: '', sort: '-volume' }),
      pageQuery(project, { brand: 'cleanstart.com' }, 'p'),
      promptQuery(project, { brand: 'cleanstart.com' }, 'a'),
      firstPartyQuery(project, 'cleanstart.com'),
      refreshEstimateQuery(project, 'cleanstart.com'),
    ]) {
      expect(queryOf(query.queryKey)).toMatchObject({ brand: 'cleanstart.com' });
    }
  });

  it('put the list parameters of Pages and Prompts in the key', () => {
    expect(
      queryOf(pagesQuery(project, { scope: 'cited-with', q: 'law', sort: '-volume', offset: 50 }).queryKey),
    ).toEqual({
      limit: 50,
      offset: 50,
      q: 'law',
      scope: 'cited-with',
      sort: '-volume',
    });
    expect(queryOf(pagesQuery(project, { scope: 'own', q: '', sort: '-answers' }).queryKey)).toEqual({
      limit: 50,
      sort: '-answers',
    });
    expect(queryOf(promptsQuery(project, { q: '', sort: '-volume', offset: 0 }).queryKey)).toEqual({
      limit: 50,
      sort: '-volume',
    });
  });

  it('name the page and the answer in the path of the key', () => {
    expect(pageQuery(project, {}, 'https://x.test/a').queryKey).toContain('https://x.test/a');
    expect(promptQuery(project, {}, 'g1').queryKey).toContain('g1');
  });
});

describe('the reads', () => {
  it('fetch the overview for the scope', async () => {
    const overview = await client.fetchQuery(overviewQuery(project, { platform: 'chatgpt_web' }));
    expect(overview).toMatchObject({ brand: 'eventussecurity.com', platform: 'chatgpt_web', strip: { answers: 12 } });
  });

  it('fetch the pages with their parameters', async () => {
    const list = await client.fetchQuery(
      pagesQuery(project, { platform: 'google_ai_overview', scope: 'own', q: 'cyber-law', sort: '-answers' }),
    );
    expect(list.data.length).toBeGreaterThan(0);
    expect(list.data.every((row) => row.path.includes('cyber-law'))).toBe(true);
  });

  it('fetch the prompts, a page, a prompt, the competition, the first-party state and the brands', async () => {
    const prompts = await client.fetchQuery(promptsQuery(project, { platform: 'chatgpt_web', q: '', sort: '-volume' }));
    expect(prompts.page.total).toBe(12);
    const [prompt] = prompts.data;
    const detail = await client.fetchQuery(promptQuery(project, { platform: 'chatgpt_web' }, prompt?.id ?? ''));
    expect(detail.excerpt).not.toBe('');
    const pages = await client.fetchQuery(
      pagesQuery(project, { platform: 'chatgpt_web', scope: 'own', q: '', sort: '-answers' }),
    );
    const page = await client.fetchQuery(pageQuery(project, { platform: 'chatgpt_web' }, pages.data[0]?.id ?? ''));
    expect(page.prompts.length).toBeGreaterThan(0);
    expect((await client.fetchQuery(competitionQuery(project, {}))).competitors).toHaveLength(4);
    expect((await client.fetchQuery(firstPartyQuery(project, undefined))).state).toBe('ok');
    expect((await client.fetchQuery(brandsQuery(project))).added).toBe(1);
  });

  it('read the estimate afresh each time', async () => {
    expect(refreshEstimateQuery(project, undefined)).toMatchObject({ staleTime: 0, gcTime: 0 });
    expect((await client.fetchQuery(refreshEstimateQuery(project, 'cleanstart.com'))).estimate_usd).toBe(1.9);
  });
});

describe('the writes', () => {
  it('add and remove a brand and invalidate the list of brands', async () => {
    await client.fetchQuery(brandsQuery(project));
    await client.fetchQuery(overviewQuery(project, {}));
    await client.getMutationCache().build(client, addBrandMutation(project, client)).execute({ domain: 'example.org' });
    expect(client.getQueryState(brandsQuery(project).queryKey)?.isInvalidated).toBe(true);
    // The numbers of a brand are not thrown away by a change of the list
    expect(client.getQueryState(overviewQuery(project, {}).queryKey)?.isInvalidated).toBe(false);
    await client.getMutationCache().build(client, removeBrandMutation(project, client)).execute('example.org');
    expect((await client.fetchQuery({ ...brandsQuery(project), staleTime: 0 })).added).toBe(1);
  });

  it('send the confirmed amount and brand of a read, and invalidate the page', async () => {
    await client.fetchQuery(overviewQuery(project, {}));
    const queued = await client
      .getMutationCache()
      .build(client, refreshMutation(project, client))
      .execute({ brand: 'cleanstart.com', confirm_estimate_usd: 1.9 });
    // The mock reads the brand and the amount from the body, and names the read after the brand it queued
    expect(queued).toEqual({ created: true, read_id: 'read-cleanstart.com' });
    expect(client.getQueryState(overviewQuery(project, {}).queryKey)?.isInvalidated).toBe(true);
  });

  it('reject a stale amount with the problem of the API', async () => {
    await expect(
      client
        .getMutationCache()
        .build(client, refreshMutation(project, client))
        .execute({ brand: 'cleanstart.com', confirm_estimate_usd: 0.1 }),
    ).rejects.toMatchObject({ status: 409, code: 'estimate_changed' });
  });
});
