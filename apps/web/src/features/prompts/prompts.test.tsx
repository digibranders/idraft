import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Suspense, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearJustAdded, markJustAdded } from './add/just-added-store';
import { enginesKey } from './prompt-queries';
import { PromptsScreen, type PromptsProject } from './prompts-screen';
import { TopBarSlotProvider, TopBarSlotTarget } from '@/components/app/shell/top-bar-slot';
import type { Prompt, Role, TermNode } from '@/lib/api/types';
import { PermissionProvider } from '@/lib/permissions';
import { membershipFactory } from '@/mocks/factories/identity';
import { MOCK_PROJECTS, MOCK_WORKSPACE, mockUser } from '@/mocks/fixtures';
import { mswPath } from '@/mocks/respond';
import { SESSION_COOKIE } from '@/mocks/session';
import { MOCK_TERM_IDS } from '@/mocks/entity-fixtures';
import { FIXTURE_PROMPTS } from '@/mocks/prompt-fixtures';
import { NO_COUNTS, promptCells, topicCells, type Counts } from '@/mocks/prompt-summary';
import { axe } from '@/test/axe';
import { server } from '@/test/msw';
import { restoreWideScreen, stubWideScreen } from '@/test/rankings-harness';
import { renderWithProviders, type ProvidedRender, type ProvidedRenderOptions } from '@/test/render';
// A topic drawer reads the entities and the tracked keywords: the harness answers both with none
import '@/test/topic-drawer-harness';

// jsdom has no canvas: a topic drawer's charts are drawn as an empty box
vi.mock('@/components/app/chart/echart', () => ({ EChart: () => <div data-testid="echart-canvas" /> }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/digibranders/fynix/ai/prompts',
  useSearchParams: () => new URLSearchParams(''),
}));

/** Thursday 12 November 2026, noon UTC: the 02:00 run has answered. */
const NOW = new Date('2026-11-12T12:00:00Z');
const P = '/api/v1/workspaces/{workspace_id}/projects/{project_id}';

const [fynix, cleanstart] = MOCK_PROJECTS;
if (fynix === undefined || cleanstart === undefined) throw new Error('The fixture projects are missing');
const asProject = (project: (typeof MOCK_PROJECTS)[number], country: string): PromptsProject => ({
  id: project.project_id,
  slug: project.slug,
  name: project.name,
  timeZone: project.timezone,
  defaultLanguage: 'en',
  defaultCountryIso: country,
});

beforeEach(() => {
  vi.setSystemTime(NOW);
  stubWideScreen();
});
afterEach(() => {
  vi.useRealTimers();
  restoreWideScreen();
});

const fynixProject = asProject(fynix, 'DE');

function promptsAs(role: Role, project: PromptsProject = fynixProject): ReactElement {
  document.cookie = `${SESSION_COOKIE}=mock.active.${mockUser(role).user_id}.${String(Date.now() + 600_000)}; Path=/; Secure`;
  return (
    <PermissionProvider membership={membershipFactory(role)}>
      <Suspense fallback={null}>
        <PromptsScreen
          workspaceId={MOCK_WORKSPACE.workspace_id}
          workspaceSlug={MOCK_WORKSPACE.slug}
          project={project}
        />
      </Suspense>
    </PermissionProvider>
  );
}

const grid = (): Promise<HTMLElement> => screen.findByRole('grid', { name: 'Prompts' });

/** The platform columns wait in the column chooser: a link shows them, with the rates beside them. */
const PLATFORM_COLUMNS = 'cols=prompt,topic,country,mention,citation,chatgpt_web_rate,gemini_web_rate';

/** Renders on the Prompts tab, as a link to it does: the page opens on Topics, which has its own tests below. */
function renderOnPrompts(
  ui: ReactElement,
  { searchParams = '', ...options }: ProvidedRenderOptions = {},
): ProvidedRender {
  const query = new URLSearchParams({ tab: 'prompts' });
  for (const [key, value] of new URLSearchParams(searchParams)) if (key !== 'tab') query.append(key, value);
  return renderWithProviders(ui, { ...options, searchParams: `?${query.toString()}` });
}

describe('Prompts', () => {
  it('lists the active prompts with their group and location, under a heading that is read and not drawn', async () => {
    const { container } = renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    const table = await grid();
    expect(
      await within(table).findByText('Which SEO agency is best for a SaaS startup in Germany?'),
    ).toBeInTheDocument();
    expect(within(table).getAllByText('Technical SEO').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('Germany').length).toBeGreaterThan(0);
    const heading = screen.getByRole('heading', { level: 1, name: 'Prompts' });
    expect(heading).toHaveClass('sr-only');
    // The dates of the window are not a caption: they are in the tooltip of the window and of the Updated text
    expect(screen.queryByText(/^Answers from /)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the group of a prompt as a badge, with where it sits in the tree in a tooltip the keyboard reaches', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    const table = await grid();
    const badge = (await within(table).findAllByText('Technical SEO'))[0] as HTMLElement;
    expect(badge).toHaveAttribute('data-slot', 'badge');
    const cell = badge.closest<HTMLElement>('[role="gridcell"]') as HTMLElement;
    expect(cell).toHaveAccessibleDescription('SEO / Technical SEO');
    // The table puts the tooltip on the cell, which is what takes the keyboard focus, and opens it from there
    expect(cell).toHaveAttribute('data-cell');
    // A topic at the top of the tree sits nowhere else: its name is all there is to say, and the badge may cut it
    const top = within(table).getAllByText('SEO')[0] as HTMLElement;
    expect(top).toHaveAttribute('data-slot', 'badge');
    expect(top.closest('[role="gridcell"]')).toHaveAccessibleDescription('SEO');
  });

  it('says no platform is on, and where to turn one on, for a project without one', async () => {
    renderOnPrompts(promptsAs('editor', asProject(cleanstart, 'US')));
    expect(await screen.findByRole('heading', { name: 'No AI platform is on' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the Platforms settings' })).toHaveAttribute(
      'href',
      '/digibranders/cleanstart/settings/engines',
    );
  });

  it('says when the first answers arrive while no prompt has one, so an empty table is not read as a failure', async () => {
    server.use(
      http.get(mswPath(`${P}/ai/prompts-summary`), () =>
        HttpResponse.json({
          data: {
            window: { from: '2026-10-16', to: '2026-11-12', timezone: 'Europe/Berlin' },
            include_branded: false,
            engine_codes: ['chatgpt_web'],
            entities: [],
            prompts: [],
            topics: [],
          },
        }),
      ),
    );
    renderOnPrompts(promptsAs('viewer'));
    expect(
      await screen.findByText(
        'No data yet. Each prompt is asked four times a week, on Sunday, Monday, Wednesday and Friday, and its first answers arrive after the next run.',
      ),
    ).toBeInTheDocument();
  });

  it('offers a retry when the prompts do not load', async () => {
    server.use(http.get(mswPath(`${P}/prompts`), () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    expect(await screen.findByText('The prompts could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says so to a member who cannot read the data', async () => {
    renderOnPrompts(promptsAs('billing'));
    expect(
      await screen.findByRole('heading', { name: 'You cannot see the prompts of this project' }),
    ).toBeInTheDocument();
  });

  it('gives an editor Add prompts, which opens the dialog', async () => {
    const { user } = renderOnPrompts(promptsAs('editor'), { searchParams: '?tab=prompts' });
    await grid();
    await user.click(await screen.findByRole('button', { name: 'Add prompts' }));
    expect(await screen.findByRole('dialog', { name: 'Add prompts' })).toBeInTheDocument();
  });

  it('gives an editor Add prompts in the empty state of a project without a prompt', async () => {
    server.use(
      http.get(mswPath(`${P}/prompts`), () =>
        HttpResponse.json({ data: [], page: { has_more: false, next_cursor: null } }),
      ),
    );
    const { user } = renderOnPrompts(promptsAs('editor'));
    expect(await screen.findByRole('heading', { name: 'No prompts yet' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add prompts' }));
    expect(await screen.findByRole('dialog', { name: 'Add prompts' })).toBeInTheDocument();
  });

  it('does not offer Add prompts to a viewer', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    await grid();
    expect(screen.queryByRole('button', { name: 'Add prompts' })).toBeNull();
  });

  it('draws the prompts an add just created on the accent tint, until the add lets them go', async () => {
    const text = 'Which SEO agency is best for a SaaS startup in Germany?';
    const promptId = FIXTURE_PROMPTS.get(fynix.project_id)?.find((prompt) => prompt.text === text)?.prompt_id;
    if (promptId === undefined) throw new Error('The fixture prompt is missing');
    renderOnPrompts(promptsAs('editor'), { searchParams: '?tab=prompts' });
    const table = await grid();
    const rowOf = async (): Promise<HTMLElement> =>
      (await within(table).findByText(text)).closest<HTMLElement>('[role="row"]') as HTMLElement;
    expect(await rowOf()).not.toHaveAttribute('data-tone');
    act(() => markJustAdded([promptId]));
    expect(await rowOf()).toHaveAttribute('data-tone', 'own');
    // Only the rows of the add: the next prompt keeps its own colour
    const others = within(table)
      .getAllByRole('row')
      .filter((row) => row.getAttribute('data-tone') === 'own');
    expect(others).toHaveLength(1);
    act(() => clearJustAdded());
    expect(await rowOf()).not.toHaveAttribute('data-tone');
  });
});

const NO_ANSWERS_TEXT =
  'No data yet. Each prompt is asked four times a week, on Sunday, Monday, Wednesday and Friday, and its first answers arrive after the next run.';
const NO_MATCH_TITLE = 'No prompts match';
const NO_PROMPTS_TITLE = 'No prompts yet';
const SUMMARY_PATH = mswPath(`${P}/ai/prompts-summary`);
const LIST_PATH = mswPath(`${P}/prompts`);
const ENGINES_PATH = mswPath(`${P}/engines`);
const TOPICS_STALE = 'The group counts could not be refreshed. The last counts loaded are shown.';
const W = '/api/v1/workspaces/{workspace_id}';
const VOCABULARIES_PATH = mswPath(`${W}/vocabularies`);
const TERMS_PATH = mswPath(`${W}/vocabularies/{vocabulary_id}/terms`);
const treeNode = (term_id: string, name: string, parent_id: string | null, children: TermNode[]): TermNode =>
  ({ term_id, name, parent_id, children }) as TermNode;
/** One topic vocabulary with this tree, in place of the fixture's. */
const serveVocabulary = (nodes: TermNode[]): void =>
  server.use(
    http.get(VOCABULARIES_PATH, () =>
      HttpResponse.json({
        data: [
          {
            vocabulary_id: idOf(4, 1),
            kind: 'topic',
            name: 'Groups',
            is_hierarchical: true,
            is_single_valued: false,
            project_id: null,
            term_count: nodes.length,
          },
        ],
        page: { has_more: false, next_cursor: null },
      }),
    ),
    http.get(TERMS_PATH, () => HttpResponse.json({ data: nodes })),
  );
const EMPTY_SUMMARY = {
  data: {
    window: { from: '2026-10-16', to: '2026-11-12', timezone: 'Europe/Berlin' },
    include_branded: false,
    engine_codes: ['chatgpt_web'],
    entities: [],
    prompts: [],
    topics: [],
  },
};

/** A summary whose topic rows are these (term id, name, prompts): the groups the filter offers come from them. */
const summaryOf = (...rows: [string, string, number][]): object => ({
  data: {
    ...EMPTY_SUMMARY.data,
    topics: rows.map(([term_id, name, prompt_count]) => ({
      term_id,
      name,
      prompt_count,
      last_observed_at: null,
      last_valid_at: null,
      engines: [],
    })),
  },
});

const idOf = (kind: number, index: number): string =>
  `${String(kind).repeat(8)}-0000-4000-8000-${String(index).padStart(12, '0')}`;
const promptOf = (index: number, branded = false): Prompt => ({
  prompt_id: idOf(1, index),
  country_iso: 'DE',
  created_at: NOW.toISOString(),
  created_by: null,
  creation_method: 'human',
  current_version: {
    change_kind: 'initial',
    created_at: NOW.toISOString(),
    prompt_version_id: idOf(2, index),
    text: `Question number ${String(index)}?`,
    text_hash: 'a'.repeat(64),
    version_no: 1,
  },
  funnel_stage: 'unknown',
  importance: 3,
  intent: 'unknown',
  is_active: true,
  is_branded: branded,
  is_branded_source: 'computed',
  language_code: 'en',
  prompt_type: 'question',
  prompt_type_source: 'rule',
  source: 'manual',
  terms: [],
  updated_at: NOW.toISOString(),
});
const pageOf = (data: Prompt[], next: string | null): { data: Prompt[]; page: object } => ({
  data,
  page: { has_more: next !== null, next_cursor: next },
});

/** A promise a test settles itself, to hold an answer back. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));

const withTopBar = (ui: ReactElement): ReactElement => (
  <TopBarSlotProvider>
    <TopBarSlotTarget />
    {ui}
  </TopBarSlotProvider>
);

/** The date range picker of the top bar: a button whose name starts with this. */
const RANGE_NAME = 'Date range:';
const rangeTrigger = (): Promise<HTMLElement> => screen.findByRole('button', { name: /^Date range: / });

describe('Prompts: what the list and the counts do while they load or fail', () => {
  it('leaves a branded prompt out of the table', async () => {
    renderOnPrompts(promptsAs('viewer'));
    const table = await grid();
    await within(table).findByText('Which SEO agency is best for a SaaS startup in Germany?');
    expect(within(table).queryByText('Is Fynix a good SEO agency for software companies?')).toBeNull();
  });

  it('says the counts did not load, keeps the list, and reads them again on Try again', async () => {
    let calls = 0;
    server.use(
      http.get(SUMMARY_PATH, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({ code: 'boom' }, { status: 500 }) : HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    const { user } = renderOnPrompts(promptsAs('viewer'));
    expect(
      await screen.findByText('The answer counts could not be loaded. The prompts are listed without them.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(NO_ANSWERS_TEXT)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(NO_ANSWERS_TEXT)).toBeInTheDocument();
    expect(
      screen.queryByText('The answer counts could not be loaded. The prompts are listed without them.'),
    ).toBeNull();
  });

  it('offers a retry when the platforms do not load', async () => {
    server.use(http.get(ENGINES_PATH, () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
    renderOnPrompts(promptsAs('viewer'));
    expect(await screen.findByText('The platforms of this project could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('keeps the page when a later read of the platforms fails', async () => {
    const { queryClient } = renderOnPrompts(promptsAs('viewer'));
    await grid();
    server.use(http.get(ENGINES_PATH, () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
    await queryClient.refetchQueries({
      queryKey: enginesKey({ workspaceId: MOCK_WORKSPACE.workspace_id, projectId: fynixProject.id }),
    });
    expect(screen.queryByText('The platforms of this project could not be loaded.')).toBeNull();
    expect(await grid()).toBeInTheDocument();
  });

  it('says no prompt matches a search that finds none', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?q=zzzznothing' });
    expect(await screen.findByRole('heading', { name: NO_MATCH_TITLE })).toBeInTheDocument();
  });

  it('says there are no prompts yet when every prompt of the project is branded', async () => {
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([promptOf(1, true), promptOf(2, true)], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderOnPrompts(promptsAs('editor'));
    expect(await screen.findByRole('heading', { name: NO_PROMPTS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
    expect(screen.queryByText(NO_ANSWERS_TEXT)).toBeNull();
  });

  it('asks the summary for the window in the address', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    // The legacy key of the address: a link made before the date range picker keeps its 7 days
    renderOnPrompts(withTopBar(promptsAs('viewer')), { searchParams: '?window=7' });
    expect(await rangeTrigger()).toHaveAccessibleName(`${RANGE_NAME} Last 7 days (7d), Nov 6 to Nov 12, 2026`);
    await grid();
    expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
      '2026-11-06',
      '2026-11-12',
    ]);
  });

  it('shows the date range picker first in the top bar, on the 28 days of a page opened without a range', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    renderOnPrompts(withTopBar(promptsAs('viewer')));
    const trigger = await rangeTrigger();
    expect(trigger).toHaveAccessibleName(`${RANGE_NAME} Last 28 days (28d), Oct 16 to Nov 12, 2026`);
    const country = await screen.findByRole('combobox', { name: /^Location:/ });
    expect(trigger.compareDocumentPosition(country) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await grid();
    expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
      '2026-10-16',
      '2026-11-12',
    ]);
  });

  it('writes win to the address when a preset is chosen, and asks the summary for its days', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    const writes: string[] = [];
    const { user } = renderOnPrompts(withTopBar(promptsAs('viewer')), {
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await grid();
    await user.click(await rangeTrigger());
    await user.click(await screen.findByRole('button', { name: 'Last 90 days' }));
    await vi.waitFor(() => expect(new URLSearchParams(writes.at(-1)).get('win')).toBe('90d'));
    await vi.waitFor(() =>
      expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
        '2026-08-15',
        '2026-11-12',
      ]),
    );
  });

  it('writes from and to, and drops the legacy window, when a custom range is applied', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    const writes: string[] = [];
    const { user } = renderOnPrompts(withTopBar(promptsAs('viewer')), {
      searchParams: '?window=7',
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await grid();
    await user.click(await rangeTrigger());
    await user.click(await screen.findByRole('button', { name: 'Custom range' }));
    const start = await screen.findByRole('textbox', { name: 'Start date' });
    await user.clear(start);
    await user.type(start, '2026-09-01');
    const end = screen.getByRole('textbox', { name: 'End date' });
    await user.clear(end);
    await user.type(end, '2026-10-31');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await vi.waitFor(() => {
      const written = new URLSearchParams(writes.at(-1));
      expect([written.get('from'), written.get('to'), written.has('window'), written.has('win')]).toEqual([
        '2026-09-01',
        '2026-10-31',
        false,
        false,
      ]);
    });
    await vi.waitFor(() =>
      expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
        '2026-09-01',
        '2026-10-31',
      ]),
    );
    expect(await rangeTrigger()).toHaveAccessibleName(`${RANGE_NAME} Sep 1 to Oct 31, 2026 (61d)`);
  });

  it('reads a custom range of the address, and asks the summary for those dates', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    renderOnPrompts(withTopBar(promptsAs('viewer')), { searchParams: '?from=2026-09-01&to=2026-10-31' });
    expect(await rangeTrigger()).toHaveAccessibleName(`${RANGE_NAME} Sep 1 to Oct 31, 2026 (61d)`);
    await grid();
    expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
      '2026-09-01',
      '2026-10-31',
    ]);
    expect(screen.queryByText(/^The link asked for/)).toBeNull();
  });

  it('shows the 28 days and says why when the link asks for a range that is too long', async () => {
    const asked: URL[] = [];
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        asked.push(new URL(request.url));
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    renderOnPrompts(withTopBar(promptsAs('viewer')), { searchParams: '?from=2026-06-01&to=2026-10-31' });
    expect(
      await screen.findByText('The link asked for more than 91 days, so the last 28 days are shown.'),
    ).toBeInTheDocument();
    expect(await rangeTrigger()).toHaveAccessibleName(`${RANGE_NAME} Last 28 days (28d), Oct 16 to Nov 12, 2026`);
    await grid();
    expect(asked.map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toContainEqual([
      '2026-10-16',
      '2026-11-12',
    ]);
  });

  it('says why when the link has dates that cannot be read, or in the future, and not when it has none', async () => {
    const first = renderOnPrompts(withTopBar(promptsAs('viewer')), { searchParams: '?from=abc&to=2026-10-31' });
    expect(
      await screen.findByText('The dates in the link could not be read, so the last 28 days are shown.'),
    ).toBeInTheDocument();
    first.unmount();
    const second = renderOnPrompts(withTopBar(promptsAs('viewer')), { searchParams: '?from=2026-11-01&to=2026-11-30' });
    expect(
      await screen.findByText('The link asked for dates after today, so the last 28 days are shown.'),
    ).toBeInTheDocument();
    second.unmount();
    renderOnPrompts(withTopBar(promptsAs('viewer')));
    await rangeTrigger();
    expect(screen.queryByText(/^The link /)).toBeNull();
  });

  it('refuses a custom range of 92 days in the picker: the answers route takes no more than 91', async () => {
    const { user } = renderOnPrompts(withTopBar(promptsAs('viewer')));
    await grid();
    await user.click(await rangeTrigger());
    await user.click(await screen.findByRole('button', { name: 'Custom range' }));
    const start = await screen.findByRole('textbox', { name: 'Start date' });
    await user.clear(start);
    await user.type(start, '2026-08-13');
    const end = screen.getByRole('textbox', { name: 'End date' });
    await user.clear(end);
    await user.type(end, '2026-11-12');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getAllByText(/^92 days is longer than the 91 day limit/).length).toBeGreaterThan(0);
  });

  it('keeps the table on screen while a new window is read', async () => {
    const second = gate();
    let calls = 0;
    server.use(
      http.get(SUMMARY_PATH, async () => {
        calls += 1;
        if (calls > 1) await second.opened;
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    const { user } = renderOnPrompts(withTopBar(promptsAs('viewer')));
    const table = await grid();
    await within(table).findByText('Which SEO agency is best for a SaaS startup in Germany?');
    await user.click(await rangeTrigger());
    await user.click(await screen.findByRole('button', { name: 'Last 7 days' }));
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: /^Date range: / })).toHaveAccessibleName(
        `${RANGE_NAME} Last 7 days (7d), Nov 6 to Nov 12, 2026`,
      ),
    );
    await settle();
    expect(calls).toBe(2);
    expect(
      within(await grid()).getByText('Which SEO agency is best for a SaaS startup in Germany?'),
    ).toBeInTheDocument();
    second.open();
  });

  it('does not say there are no prompts, nor offer Add prompts, before the platforms have answered', async () => {
    const engines = gate();
    server.use(
      http.get(ENGINES_PATH, async () => {
        await engines.opened;
        return HttpResponse.json({ code: 'boom' }, { status: 500 });
      }),
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([], null))),
    );
    renderOnPrompts(promptsAs('editor'));
    await settle();
    expect(screen.queryByRole('heading', { name: NO_PROMPTS_TITLE })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add prompts' })).toBeNull();
    engines.open();
  });

  it('does not offer Add prompts over a list before the platforms have answered', async () => {
    const engines = gate();
    server.use(
      http.get(ENGINES_PATH, async () => {
        await engines.opened;
        return HttpResponse.json({ data: [] });
      }),
    );
    renderOnPrompts(promptsAs('editor'));
    await settle();
    expect(screen.queryByRole('button', { name: 'Add prompts' })).toBeNull();
    engines.open();
  });

  it('reads every page of a long list', async () => {
    const cursors: (string | null)[] = [];
    server.use(
      http.get(LIST_PATH, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        return HttpResponse.json(
          cursor === null
            ? pageOf([promptOf(1), promptOf(2), promptOf(3)], 'page-2')
            : pageOf([promptOf(4), promptOf(5)], null),
        );
      }),
    );
    renderOnPrompts(promptsAs('viewer'));
    const table = await grid();
    expect(await within(table).findByText('Question number 5?')).toBeInTheDocument();
    expect(within(table).getByText('Question number 1?')).toBeInTheDocument();
    expect(cursors).toEqual([null, 'page-2']);
  });

  it('says the list may be incomplete when a later page fails, and reads it again on Try again', async () => {
    let failing = true;
    server.use(
      http.get(LIST_PATH, ({ request }) => {
        if (new URL(request.url).searchParams.get('cursor') === null) {
          return HttpResponse.json(pageOf([promptOf(1), promptOf(2)], 'page-2'));
        }
        return failing
          ? HttpResponse.json({ code: 'boom' }, { status: 500 })
          : HttpResponse.json(pageOf([promptOf(3)], null));
      }),
    );
    const { user } = renderOnPrompts(promptsAs('viewer'));
    expect(
      await screen.findByText('Some prompts could not be loaded, so the list may be incomplete.'),
    ).toBeInTheDocument();
    expect(within(await grid()).getByText('Question number 1?')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await within(await grid()).findByText('Question number 3?')).toBeInTheDocument();
    expect(screen.queryByText('Some prompts could not be loaded, so the list may be incomplete.')).toBeNull();
  });
});

const BRANDED_TEXT = 'Is Fynix a good SEO agency for software companies?';
const FIRST_TEXT = 'Which SEO agency is best for a SaaS startup in Germany?';

describe('Prompts: Mentioned and Cited per platform, filters and sort', () => {
  it('shows the Mention of each enabled platform as a percent with its count of valid answers, and only for enabled platforms', async () => {
    // Without a comparison, as the page opens: the change beside the Mention rate has its own tests (rate-columns.test.tsx)
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?tab=prompts&${PLATFORM_COLUMNS}` });
    const table = await grid();
    expect(await within(table).findByRole('columnheader', { name: /^ChatGPT mention/ })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: /^Gemini mention/ })).toBeInTheDocument();
    // The counts of Mentioned and Cited are columns of the chooser, off until chosen
    expect(within(table).queryByRole('columnheader', { name: /^ChatGPT cited/ })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: /^Google AI Mode/ })).toBeNull();
    // Eight runs in the 28 days (Monday and Thursday, 16 October to 12 November); an answer that failed, was
    // refused or was empty leaves the denominator, so a count reads "n of 5" to "n of 8"
    const counts = (await within(table).findAllByText(/^\d of \d+$/)).map((node) => node.textContent ?? '');
    expect(counts.length).toBeGreaterThan(20);
    const parts = counts.map((text) => text.split(' of ').map(Number));
    expect(Math.max(...parts.map(([, valid]) => valid ?? 0))).toBe(8);
    expect(parts.every(([hits, valid]) => hits !== undefined && valid !== undefined && hits <= valid)).toBe(true);
    expect(parts.every(([, valid]) => (valid ?? 0) >= 5)).toBe(true);
    // The mock's answers are made from the prompt, the engine and the day, so these are the same every run
    const rowOf = (text: string): (string | null)[] =>
      within(within(table).getByText(text).closest('[role="row"]') as HTMLElement)
        .getAllByRole('gridcell')
        // The first cell holds the row's checkbox, the last its menu
        .slice(1, -1)
        .map((cell) => cell.textContent);
    // The rates are the percent alone: the platforms an average is over are in the cell's tooltip
    expect(rowOf(FIRST_TEXT)).toEqual(['SEO', 'Germany', '63%', '33%', '50% 3 of 6', '75% 6 of 8']);
    expect(rowOf('How do I run a technical SEO audit on a large site?')).toEqual([
      'Technical SEO',
      'Germany',
      '79%',
      '25%',
      '83% 5 of 6',
      '75% 6 of 8',
    ]);
  });

  it('leaves branded prompts out until the Branded filter includes them, and asks the summary the same', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/ai/prompts-summary')) asked.push(url.searchParams.get('include_branded') ?? '');
    });
    const first = renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    await within(await grid()).findByText(FIRST_TEXT);
    expect(within(await grid()).queryByText(BRANDED_TEXT)).toBeNull();
    first.unmount();
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts&branded=include' });
    const table = await grid();
    expect(await within(table).findByText(BRANDED_TEXT)).toBeInTheDocument();
    expect(within(table).getByText('Branded')).toBeInTheDocument();
    expect(asked).toContain('false');
    expect(asked).toContain('true');
    server.events.removeAllListeners();
  });

  it('keeps the branded prompts alone for branded=only, and asks the summary for branded_only', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/ai/prompts-summary')) asked.push(url.searchParams.get('branded_only') ?? '');
    });
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts&branded=only' });
    const table = await grid();
    expect(await within(table).findByText(BRANDED_TEXT)).toBeInTheDocument();
    // An unbranded prompt is not one of them
    expect(within(table).queryByText(FIRST_TEXT)).toBeNull();
    expect(asked).toContain('true');
    server.events.removeAllListeners();
  });

  it('puts the type of a prompt in its Prompt cell, shown only from the cell width of the preview (24 rem)', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    const table = await grid();
    await within(table).findByText(FIRST_TEXT);
    const badge = within(table).getAllByText(/^(Question|Comparison|Recommendation|How to|Definition|Local)$/)[0];
    if (badge === undefined) throw new Error('No prompt shows its type');
    expect(badge).toHaveClass('hidden', '@sm:inline-flex');
    expect(badge.closest('.\\@container')).not.toBeNull();
  });

  it('offers Included and Only in the Branded filter', async () => {
    const { user } = renderOnPrompts(promptsAs('viewer'), { searchParams: '?tab=prompts' });
    await within(await grid()).findByText(FIRST_TEXT);
    await user.click(screen.getByRole('button', { name: 'Add a filter' }));
    const field = (await screen.findAllByRole('button', { name: 'Branded prompts' })).find(
      (button) => button.closest('[role="treegrid"]') === null,
    );
    if (field === undefined) throw new Error('The menu has no Branded prompts field');
    await user.click(field);
    expect(await screen.findByRole('radio', { name: 'Included' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Only' })).toBeInTheDocument();
  });

  it('filters by group and location from the URL, and sorts by a platform column', async () => {
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?tab=prompts&topic=${encodeURIComponent(MOCK_TERM_IDS.technicalSeo)}&country=DE&${PLATFORM_COLUMNS}`,
    });
    const table = await grid();
    expect(await within(table).findByText('How do I run a technical SEO audit on a large site?')).toBeInTheDocument();
    expect(within(table).queryByText('Which tools track local rankings by city?')).toBeNull();
    expect(within(table).queryByText(FIRST_TEXT)).toBeNull();
    await user.click(within(table).getByRole('button', { name: 'ChatGPT mention' }));
    // A rate sorts high to low on the first click
    expect(within(table).getByRole('columnheader', { name: /^ChatGPT mention/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('matches a group by its own prompts: a prompt given only the parent above it, or a sibling, is not in it', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${MOCK_TERM_IDS.technicalSeo}` });
    const table = await grid();
    expect(await within(table).findByText('How do I run a technical SEO audit on a large site?')).toBeInTheDocument();
    expect(within(table).queryByText('Which tools track local rankings by city?')).toBeNull();
    expect(within(table).queryByText(FIRST_TEXT)).toBeNull();
  });

  it('keeps a filter of a link that names a parent a prompt carries, though the parent is no group of the list', async () => {
    const writes: string[] = [];
    renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.seo}`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    const table = await grid();
    // The prompt given SEO itself and those given a group below it
    expect(await within(table).findByText(FIRST_TEXT)).toBeInTheDocument();
    expect(within(table).getByText('How do I run a technical SEO audit on a large site?')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Group: SEO. Edit filter' })).toBeInTheDocument();
    expect(screen.queryByText('A filter from the link was left out')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('matches any of several groups', async () => {
    renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.localSeo},${MOCK_TERM_IDS.paidSearch}`,
    });
    const table = await grid();
    expect(await within(table).findByText('Which tools track local rankings by city?')).toBeInTheDocument();
    expect(
      within(table).getByText('What is the best way to manage paid search on a small budget?'),
    ).toBeInTheDocument();
    expect(within(table).queryByText('How do I run a technical SEO audit on a large site?')).toBeNull();
    expect(within(table).queryByText(FIRST_TEXT)).toBeNull();
  });

  describe('with a group tree the test sets', () => {
    const ids = { seo: idOf(3, 1), technical: idOf(3, 2), paid: idOf(3, 3), toolsA: idOf(3, 4), toolsB: idOf(3, 5) };
    const termOf = (term_id: string, name: string, path: string): Prompt['terms'][number] => ({
      term_id,
      name,
      path,
      vocabulary_kind: 'topic',
    });
    const withTerms = (index: number, ...terms: Prompt['terms']): Prompt => ({ ...promptOf(index), terms });
    const serveList = (prompts: Prompt[], summary: object = EMPTY_SUMMARY): void =>
      server.use(
        http.get(LIST_PATH, () => HttpResponse.json(pageOf(prompts, null))),
        http.get(SUMMARY_PATH, () => HttpResponse.json(summary)),
      );

    it('finds a prompt given a term below the chosen group, by the tree, and not one whose name only starts alike', async () => {
      serveVocabulary([
        treeNode(ids.seo, 'SEO', null, [
          treeNode(ids.technical, 'Technical SEO', ids.seo, [treeNode(ids.toolsB, 'Crawling', ids.technical, [])]),
        ]),
        treeNode(ids.paid, 'Technical SEO tools', null, []),
        treeNode(ids.toolsA, 'Paid search', null, []),
      ]);
      serveList(
        [
          withTerms(1, termOf(ids.seo, 'SEO', 'seo')),
          withTerms(2, termOf(ids.toolsB, 'Crawling', 'seo/technical-seo/crawling')),
          withTerms(3, termOf(ids.paid, 'Technical SEO tools', 'technical-seo-tools')),
          withTerms(4, termOf(ids.toolsA, 'Paid search', 'paid-search')),
        ],
        summaryOf(
          [ids.seo, 'SEO', 2],
          [ids.technical, 'Technical SEO', 1],
          [ids.toolsB, 'Crawling', 1],
          [ids.paid, 'Technical SEO tools', 1],
          [ids.toolsA, 'Paid search', 1],
        ),
      );
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${ids.technical}` });
      const table = await grid();
      expect(await within(table).findByText('Question number 2?')).toBeInTheDocument();
      expect(within(table).queryByText('Question number 1?')).toBeNull();
      expect(within(table).queryByText('Question number 3?')).toBeNull();
      expect(within(table).queryByText('Question number 4?')).toBeNull();
    });

    it('names two groups that share a name by their paths, and the others by their name alone', async () => {
      serveVocabulary([
        treeNode(ids.seo, 'Audits', null, [treeNode(ids.toolsA, 'Tools', ids.seo, [])]),
        treeNode(ids.technical, 'Software', null, [treeNode(ids.toolsB, 'Tools', ids.technical, [])]),
        treeNode(ids.paid, 'Paid search', null, []),
      ]);
      serveList(
        [
          withTerms(1, termOf(ids.toolsA, 'Tools', 'audits/tools')),
          withTerms(2, termOf(ids.toolsB, 'Tools', 'software/tools')),
          withTerms(3, termOf(ids.paid, 'Paid search', 'paid-search')),
        ],
        summaryOf(
          [ids.seo, 'Audits', 1],
          [ids.toolsA, 'Tools', 1],
          [ids.technical, 'Software', 1],
          [ids.toolsB, 'Tools', 1],
          [ids.paid, 'Paid search', 1],
        ),
      );
      const { user } = renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${ids.toolsA}` });
      await grid();
      await user.click(await screen.findByRole('button', { name: 'Group: Audits / Tools. Edit filter' }));
      expect(await screen.findByRole('checkbox', { name: 'Audits / Tools' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Software / Tools' })).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Paid search' })).toBeInTheDocument();
    });

    it('offers the groups only, as one flat list with their prompt counts and no parent or vocabulary name', async () => {
      serveVocabulary([
        treeNode(ids.seo, 'SEO', null, [treeNode(ids.technical, 'Technical SEO', ids.seo, [])]),
        treeNode(ids.paid, 'Paid search', null, []),
        treeNode(ids.toolsA, 'Unused group', null, []),
      ]);
      serveList(
        [withTerms(1, termOf(ids.technical, 'Technical SEO', 'seo/technical-seo'))],
        summaryOf([ids.seo, 'SEO', 1], [ids.technical, 'Technical SEO', 1], [ids.paid, 'Paid search', 2]),
      );
      const { user } = renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${ids.technical}` });
      await grid();
      await user.click(await screen.findByRole('button', { name: 'Group: Technical SEO. Edit filter' }));
      expect(await screen.findByRole('checkbox', { name: 'Technical SEO' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Paid search' })).toBeInTheDocument();
      // The parent that has a group below it and the term no prompt is in are no groups
      expect(screen.queryByRole('checkbox', { name: 'SEO' })).toBeNull();
      expect(screen.queryByRole('checkbox', { name: 'Unused group' })).toBeNull();
      expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('keeps a group from the link while a later page of the list is on its way, and filters once it is in', async () => {
      const second = gate();
      const writes: string[] = [];
      server.use(
        http.get(LIST_PATH, async ({ request }) => {
          if (new URL(request.url).searchParams.get('cursor') === null) {
            return HttpResponse.json(pageOf([promptOf(1)], 'page-2'));
          }
          await second.opened;
          return HttpResponse.json(pageOf([withTerms(2, termOf(ids.seo, 'SEO', 'seo'))], null));
        }),
        http.get(SUMMARY_PATH, () => HttpResponse.json(summaryOf([ids.seo, 'SEO', 1]))),
      );
      renderOnPrompts(promptsAs('viewer'), {
        searchParams: `?topic=${ids.seo}`,
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      await settle();
      // Page 1 has no such topic: the link is not judged yet, and nothing says there is no match
      expect(screen.queryByText('A filter from the link was left out')).toBeNull();
      expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
      expect(writes).toEqual([]);
      second.open();
      const table = await grid();
      expect(await within(table).findByText('Question number 2?')).toBeInTheDocument();
      expect(within(table).queryByText('Question number 1?')).toBeNull();
      expect(screen.queryByText('A filter from the link was left out')).toBeNull();
      expect(writes).toEqual([]);
    });

    it('keeps a group of the filter when a location leaves it with no prompt, and says no more than its name', async () => {
      const writes: string[] = [];
      serveList(
        [
          withTerms(1, termOf(ids.seo, 'SEO', 'seo')),
          { ...withTerms(2, termOf(ids.paid, 'Paid search', 'paid-search')), country_iso: 'AT' },
        ],
        // The summary of Austria: only the group of its prompt
        summaryOf([ids.paid, 'Paid search', 1]),
      );
      renderOnPrompts(promptsAs('viewer'), {
        searchParams: `?topic=${ids.seo}&country=AT`,
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      expect(await screen.findByRole('button', { name: 'Group: SEO. Edit filter' })).toBeInTheDocument();
      await settle();
      expect(screen.queryByText('A filter from the link was left out')).toBeNull();
      expect(writes).toEqual([]);
    });

    it('shows what is filtered on in the empty state, and passes the accessibility checks there', async () => {
      serveList(
        [
          withTerms(1, termOf(ids.seo, 'SEO', 'seo')),
          { ...withTerms(2, termOf(ids.paid, 'Paid search', 'paid-search')), country_iso: 'AT' },
        ],
        summaryOf([ids.seo, 'SEO', 1], [ids.paid, 'Paid search', 1]),
      );
      const { container } = renderOnPrompts(promptsAs('viewer'), {
        searchParams: `?topic=${ids.seo}&country=AT`,
      });
      const heading = await screen.findByRole('heading', { name: NO_MATCH_TITLE });
      const empty = heading.parentElement as HTMLElement;
      expect(within(empty).getByText('Group: SEO')).toBeInTheDocument();
      // The fixture's country list has no Austria: the code stands for it
      expect(within(empty).getByText('Location: AT')).toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  it('tells which filters of a link were left out when the project has nothing for them', async () => {
    const writes: string[] = [];
    renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?topic=${idOf(3, 9)}&branded=nope`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    // The Branded filter's one option is known at once; the topics are judged when the vocabularies are read too,
    // so each is told when it is judged (a toast gives way to the next). The country is no filter: it is the top bar's
    expect(await screen.findByText(/^Branded prompts:/)).toBeInTheDocument();
    await vi.waitFor(() => expect(writes.at(-1)).toBe('?tab=prompts'));
    expect(writes.join(' ')).toMatch(/topic=/);
    const table = await grid();
    expect(await within(table).findByText(FIRST_TEXT)).toBeInTheDocument();
    expect(within(table).queryByText(BRANDED_TEXT)).toBeNull();
  });

  it('keeps a platform filter of a link while the platforms fail to load, and applies it when they do', async () => {
    let failing = true;
    const writes: string[] = [];
    // Answering nothing passes the request on to the mock
    server.use(
      http.get(ENGINES_PATH, () => (failing ? HttpResponse.json({ code: 'boom' }, { status: 500 }) : undefined)),
    );
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?engine=gemini_web&${PLATFORM_COLUMNS}`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    expect(await screen.findByText('The platforms of this project could not be loaded.')).toBeInTheDocument();
    await settle();
    expect(writes).toEqual([]);
    expect(screen.queryByText('A filter from the link was left out')).toBeNull();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const table = await grid();
    expect(await within(table).findByRole('columnheader', { name: /^Gemini mention/ })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /^ChatGPT mention/ })).toBeNull();
    expect(writes).toEqual([]);
    expect(screen.queryByText('A filter from the link was left out')).toBeNull();
  });

  it('says there are no prompts yet, not that none match, when only the Platform or Branded filter is set', async () => {
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([promptOf(1, true), promptOf(2, true)], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    const first = renderOnPrompts(promptsAs('editor'), { searchParams: '?engine=gemini_web' });
    expect(await screen.findByRole('heading', { name: NO_PROMPTS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
    first.unmount();
    server.use(http.get(LIST_PATH, () => HttpResponse.json(pageOf([], null))));
    renderOnPrompts(promptsAs('editor'), { searchParams: '?branded=include' });
    expect(await screen.findByRole('heading', { name: NO_PROMPTS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
  });

  it('shows only the platforms the Platform filter names', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?tab=prompts&engine=gemini_web&${PLATFORM_COLUMNS}` });
    const table = await grid();
    expect(await within(table).findByRole('columnheader', { name: /^Gemini mention/ })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /^ChatGPT mention/ })).toBeNull();
  });

  it('says no prompt matches the filters together, and Clear filters brings the list back', async () => {
    const termOf = (name: string, termId: string): Prompt['terms'][number] => ({
      name,
      path: name,
      term_id: termId,
      vocabulary_kind: 'topic',
    });
    const german = { ...promptOf(1), terms: [termOf('Pricing', idOf(3, 1))] };
    const austrian = { ...promptOf(2), country_iso: 'AT', terms: [termOf('Tools', idOf(3, 2))] };
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([german, austrian], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(summaryOf([idOf(3, 1), 'Pricing', 1], [idOf(3, 2), 'Tools', 1]))),
    );
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?topic=${idOf(3, 1)}&country=AT`,
    });
    expect(await screen.findByRole('heading', { name: NO_MATCH_TITLE })).toBeInTheDocument();
    // The filter bar has its own button, Reset filters, above the empty state's Clear filters
    expect(screen.getAllByRole('button', { name: 'Reset filters' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    const table = await grid();
    expect(await within(table).findByText('Question number 1?')).toBeInTheDocument();
    expect(within(table).getByText('Question number 2?')).toBeInTheDocument();
  });

  it('tells a person a filter from the link was left out when this project has nothing for it', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?engine=google_ai_mode&${PLATFORM_COLUMNS}` });
    expect(await screen.findByText('A filter from the link was left out')).toBeInTheDocument();
    expect(await within(await grid()).findByRole('columnheader', { name: /^ChatGPT mention/ })).toBeInTheDocument();
  });

  describe('with counts the test sets', () => {
    const ENGINES = ['chatgpt_web', 'gemini_web'] as const;
    const counted = (valid: number, mentioned: number, observations = valid): Counts => ({
      ...NO_COUNTS,
      n_valid: valid,
      n_observations: observations,
      mentioned,
    });
    /**
     * Prompt 1 ChatGPT 1 of 4, prompt 2 2 of 4, prompt 3 1 of 10, prompt 4 no answer, prompt 5 two answers, none
     * valid, prompt 6 2 of 5 valid of 7 answers.
     */
    const CHATGPT: readonly Counts[] = [
      counted(4, 1),
      counted(4, 2),
      counted(10, 1),
      NO_COUNTS,
      counted(0, 0, 2),
      counted(5, 2, 7),
    ];
    /** The summary of these counts, for the prompts numbered from 1 and the ones in `skip` left without a row. */
    const summaryOf = (counts: readonly Counts[], skip: readonly number[] = []): object => ({
      data: {
        ...EMPTY_SUMMARY.data,
        engine_codes: [...ENGINES],
        prompts: counts.flatMap((one, index) =>
          skip.includes(index + 1)
            ? []
            : [
                {
                  prompt_id: idOf(1, index + 1),
                  text: `Question number ${String(index + 1)}?`,
                  is_branded: false,
                  topic_term_ids: [],
                  engines: [promptCells('chatgpt_web', one), promptCells('gemini_web', NO_COUNTS)],
                },
              ],
        ),
      },
    });
    const serve = (counts: readonly Counts[] = CHATGPT, summary: object = summaryOf(counts)): void =>
      server.use(
        http.get(LIST_PATH, () =>
          HttpResponse.json(
            pageOf(
              counts.map((_, index) => promptOf(index + 1)),
              null,
            ),
          ),
        ),
        http.get(SUMMARY_PATH, () => HttpResponse.json(summary)),
      );
    /** The cell with this text, in the row of this prompt. */
    const cellOf = (table: HTMLElement, question: number, text: string): HTMLElement => {
      const row = within(table)
        .getByText(`Question number ${String(question)}?`)
        .closest('[role="row"]');
      return within(row as HTMLElement)
        .getAllByText(text)[0]
        ?.closest('[role="gridcell"]') as HTMLElement;
    };
    const order = async (): Promise<string[]> => {
      const table = await grid();
      await within(table).findByText('Question number 1?');
      return within(table)
        .getAllByText(/^Question number \d\?$/)
        .map((node) => node.textContent ?? '');
    };

    it('reads a rate by its value, not its text, with no answers last either way', async () => {
      serve();
      const up = renderOnPrompts(promptsAs('viewer'), { searchParams: `?sort=chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      expect(await order()).toEqual([
        'Question number 3?',
        'Question number 1?',
        'Question number 6?',
        'Question number 2?',
        'Question number 4?',
        'Question number 5?',
      ]);
      up.unmount();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?sort=-chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      expect(await order()).toEqual([
        'Question number 2?',
        'Question number 6?',
        'Question number 1?',
        'Question number 3?',
        'Question number 4?',
        'Question number 5?',
      ]);
    });

    it('drops a sort on a column that is not shown from the link and applies the default order; the column in view keeps its sort', async () => {
      serve();
      const writes: string[] = [];
      const hidden = renderOnPrompts(promptsAs('viewer'), {
        searchParams: '?sort=chatgpt_web_rate',
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      // The default order: the highest Mention rate first, not the order of the hidden platform column
      expect((await order())[0]).toBe('Question number 2?');
      // The address says what the table does: the stale sort is gone
      await waitFor(() => expect(writes.at(-1)).not.toContain('sort='));
      hidden.unmount();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?sort=chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      expect((await order())[0]).toBe('Question number 3?');
    });

    it('keeps ordering by Mention rate, highest first, while that column is hidden: no header is marked and the address has no sort', async () => {
      serve();
      const writes: string[] = [];
      renderOnPrompts(promptsAs('viewer'), {
        searchParams: '?cols=prompt,citation&sort=topic',
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      expect((await order())[0]).toBe('Question number 2?');
      const table = await grid();
      expect(within(table).queryByRole('columnheader', { name: /^Mention rate/ })).toBeNull();
      expect(
        within(table)
          .getAllByRole('columnheader')
          .filter((header) => header.getAttribute('aria-sort') !== null && header.getAttribute('aria-sort') !== 'none'),
      ).toEqual([]);
      await waitFor(() => expect(writes.at(-1)).not.toContain('sort='));
    });

    it('sorts rates a text order would get wrong: 5, 10, 25, 50 and 100 percent', async () => {
      // 2 of 40, 2 of 20, 2 of 8, 4 of 8, 4 of 4: each has the four answers a rate needs
      serve([counted(40, 2), counted(20, 2), counted(8, 2), counted(8, 4), counted(4, 4)]);
      const up = renderOnPrompts(promptsAs('viewer'), { searchParams: `?sort=chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      expect(await order()).toEqual([1, 2, 3, 4, 5].map((n) => `Question number ${String(n)}?`));
      up.unmount();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?sort=-chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      expect(await order()).toEqual([5, 4, 3, 2, 1].map((n) => `Question number ${String(n)}?`));
    });

    it('keeps a sort on a hidden platform in the link: the default sort applies, and the sort returns with the platform', async () => {
      serve();
      const writes: string[] = [];
      const { user } = renderOnPrompts(promptsAs('viewer'), {
        searchParams: `?sort=-chatgpt_web_rate&engine=gemini_web&${PLATFORM_COLUMNS}`,
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      const table = await grid();
      await within(table).findByText('Question number 1?');
      expect(within(table).queryByRole('columnheader', { name: /^ChatGPT mention/ })).toBeNull();
      expect(within(table).getByRole('columnheader', { name: /^Mention rate/ })).toHaveAttribute(
        'aria-sort',
        'descending',
      );
      expect(writes).toEqual([]);
      // One platform has no chip: the Platform select is where it is left
      await user.click(screen.getByRole('combobox', { name: /^Platform: / }));
      await user.click(await screen.findByRole('option', { name: 'All platforms' }));
      expect(await within(table).findByRole('columnheader', { name: /^ChatGPT mention/ })).toHaveAttribute(
        'aria-sort',
        'descending',
      );
      expect(writes.at(-1)).toContain('sort=-chatgpt_web_rate');
    });

    it('has no density menu, no row count and no sort note in the Prompts toolbar, and draws compact rows', async () => {
      serve();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?tab=prompts&sort=-chatgpt_web_rate&${PLATFORM_COLUMNS}` });
      const table = await grid();
      await within(table).findByText('Question number 1?');
      const toolbar = screen.getByRole('toolbar', { name: /Prompts table actions/ });
      expect(within(toolbar).queryByRole('button', { name: 'Density' })).toBeNull();
      expect(within(toolbar).queryByText(/Sorted by|prompts?$/)).toBeNull();
      expect(within(toolbar).getByRole('button', { name: 'Columns' })).toBeInTheDocument();
      expect(within(table).getAllByRole('row')[1]).toHaveClass('h-row-compact');
    });

    it('draws the platform mark before the header of a platform column and beside its name in the chooser', async () => {
      serve();
      const { user } = renderOnPrompts(promptsAs('viewer'), { searchParams: `?tab=prompts&${PLATFORM_COLUMNS}` });
      const table = await grid();
      const header = await within(table).findByRole('columnheader', { name: /^ChatGPT mention/ });
      expect(header.querySelector('img')).not.toBeNull();
      expect(
        within(table)
          .getByRole('columnheader', { name: /^Mention rate/ })
          .querySelector('img'),
      ).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Columns' }));
      const item = await screen.findByRole('checkbox', { name: 'ChatGPT mention' });
      expect(item.closest('label')?.querySelector('img')).not.toBeNull();
    });

    it('shows the count, and says why a cell has none: no answer, or none valid', async () => {
      serve();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?${PLATFORM_COLUMNS}` });
      const table = await grid();
      expect(await within(table).findByText('1 of 4')).toBeInTheDocument();
      expect(within(table).getByText('2 of 4')).toBeInTheDocument();
      expect(within(table).getByText('1 of 10')).toBeInTheDocument();
      expect(within(table).queryByText(/^0 of 0$/)).toBeNull();
      // Prompt 4 has no answer on ChatGPT, nor have any on Gemini; prompt 5's two answers are all invalid
      expect(cellOf(table, 4, 'No answers')).toHaveAccessibleDescription(
        'No answer in this period yet. Each prompt is asked four times a week.',
      );
      expect(cellOf(table, 5, 'Not known')).toHaveAccessibleDescription('2 answers in this period, none of them valid');
    });

    it('says how many of the answers were valid when some were not, and nothing when all were', async () => {
      serve();
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?${PLATFORM_COLUMNS}` });
      const table = await grid();
      await within(table).findByText('2 of 5');
      expect(cellOf(table, 6, '2 of 5')).toHaveAccessibleDescription('5 valid of 7 answers');
      expect(cellOf(table, 1, '1 of 4')).not.toHaveAccessibleDescription();
    });

    it('says the counts are not loaded when they failed, and no answers when the counts have no row for a prompt', async () => {
      serve();
      server.use(http.get(SUMMARY_PATH, () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
      const failed = renderOnPrompts(promptsAs('viewer'), { searchParams: `?${PLATFORM_COLUMNS}` });
      const table = await grid();
      await within(table).findAllByText('Not known');
      expect(cellOf(table, 1, 'Not known')).toHaveAccessibleDescription('The counts are not loaded yet.');
      expect(within(table).queryByText('No answers')).toBeNull();
      failed.unmount();
      // The counts of another time have no row for prompt 2: it has no answers, which is a fact
      serve(CHATGPT, summaryOf(CHATGPT, [2]));
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?${PLATFORM_COLUMNS}` });
      const loaded = await grid();
      await within(loaded).findByText('1 of 4');
      expect(cellOf(loaded, 2, 'No answers')).toHaveAccessibleDescription(
        'No answer in this period yet. Each prompt is asked four times a week.',
      );
    });
  });
});

describe('Prompts: the Groups tab', () => {
  const treegrid = (): Promise<HTMLElement> => screen.findByRole('treegrid', { name: 'Groups' });
  /** The group and prompt names in the table, in order. */
  const names = async (): Promise<string[]> =>
    (await within(await treegrid()).findAllByRole('rowheader')).map(
      (cell) => cell.getAttribute('aria-label') ?? cell.textContent ?? '',
    );
  const sorted = (list: readonly string[]): string[] => [...list].sort((a, b) => a.localeCompare(b));
  const rowOf = (tree: HTMLElement, name: string): HTMLElement =>
    within(tree).getByText(name).closest('[role="row"]') as HTMLElement;
  const levelOf = (tree: HTMLElement, level: 1 | 2): string[] =>
    [...tree.querySelectorAll(`[role="row"][aria-level="${String(level)}"] [role="rowheader"]`)].map(
      (cell) => cell.getAttribute('aria-label') ?? cell.textContent ?? '',
    );
  const ROLLUP_NOTE = 'A parent row counts every prompt under it, so rows do not add up to the parent.';
  /** What the footer puts between its counts. */
  const MIDDLE_DOT = String.fromCodePoint(0xb7);
  /** The Fynix groups: the topics that hold a prompt and have none below them. SEO and Content Marketing are parents. */
  const FYNIX_GROUPS = ['Blog Strategy', 'Local SEO', 'Paid Search', 'Technical SEO'];

  it('opens on Groups: one flat row per group, no parent row, each opening onto its prompts', async () => {
    const { container, user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    await vi.waitFor(async () => expect(sorted(await names())).toEqual(FYNIX_GROUPS));
    // Two levels only: the parents (SEO, Content Marketing) are no rows, and neither is "No group"
    expect(within(tree).queryByText('SEO')).toBeNull();
    expect(within(tree).queryByText('Content Marketing')).toBeNull();
    expect(within(tree).queryByText('No group')).toBeNull();
    // The counts of a group are the numbers of the Prompts tab computed per group, not a column of their own
    expect(within(tree).getByRole('columnheader', { name: /^Mention rate/ })).toBeInTheDocument();
    expect(within(tree).queryByRole('columnheader', { name: /^Prompts/ })).toBeNull();
    expect(within(tree).getByRole('button', { name: 'Expand Technical SEO, 4 prompts' })).toBeInTheDocument();
    expect(within(tree).getByRole('button', { name: 'Expand Paid Search, 2 prompts' })).toBeInTheDocument();
    expect(levelOf(tree, 1).sort()).toEqual(FYNIX_GROUPS);
    expect(levelOf(tree, 2)).toEqual([]);
    expect(await axe(container)).toHaveNoViolations();
    // A group opens in place onto all of its prompts, one level in: no limit and no "Show all" row
    await user.click(within(tree).getByRole('button', { name: 'Expand Technical SEO, 4 prompts' }));
    await vi.waitFor(() => expect(levelOf(tree, 2)).toHaveLength(4));
    expect(rowOf(tree, 'Technical SEO')).toHaveAttribute('aria-expanded', 'true');
    expect(within(tree).queryByRole('button', { name: /^Show all/ })).toBeNull();
    expect(within(tree).getByText('How do I run a technical SEO audit on a large site?')).toBeInTheDocument();
  });

  it('opens a group onto all of its prompts', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    await user.click(await within(tree).findByRole('button', { name: 'Expand Paid Search, 2 prompts' }));
    expect(
      await within(tree).findByText('What is the best way to manage paid search on a small budget?'),
    ).toBeInTheDocument();
    expect(levelOf(tree, 2)).toHaveLength(2);
    expect(within(tree).queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('says in a note under the table that groups overlap and that some prompts are in no group row, never that a parent row counts them', async () => {
    renderWithProviders(promptsAs('viewer'));
    await treegrid();
    // The prompts given only a parent (SEO, Content Marketing) and those without a topic are in no group row
    expect(await screen.findByText(/prompts are in no group listed here\./)).toBeInTheDocument();
    expect(screen.queryByText(ROLLUP_NOTE)).toBeNull();
  });

  it('reads a group as Rankings reads a group: a folder, its name and a badge with the count of the prompts it opens onto', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    await within(tree).findByText('Paid Search');
    const count = within(rowOf(tree, 'Technical SEO')).getByLabelText('4 prompts');
    expect(count).toHaveTextContent('4');
    // The badge shows the number; the tooltip and the label say it in words
    await user.hover(count);
    expect(await screen.findByText('4 prompts', { selector: '[data-slot="tooltip"] span' })).toBeInTheDocument();
    await user.unhover(count);
    expect(count).toHaveClass('rounded-full', 'shrink-0');
    expect(
      within(rowOf(tree, 'Technical SEO')).getByRole('button', { name: 'Open the group Technical SEO' }),
    ).toHaveClass('shrink-0');
    expect(within(rowOf(tree, 'Paid Search')).getByLabelText('2 prompts')).toBeInTheDocument();
  });

  it('draws the name of a group in the text color of a group name, and a prompt under it as text that a click on the row opens', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    await user.click(await within(tree).findByRole('button', { name: 'Expand Technical SEO, 4 prompts' }));
    const name = within(tree).getByRole('button', { name: 'Open the group Technical SEO' });
    expect(name).toHaveClass('text-foreground');
    expect(name).not.toHaveClass('text-link');
    // The row's height and type are the table's: no class of the group rows sets them
    expect(rowOf(tree, 'Technical SEO').className).not.toMatch(/\bh-(9|11)\b/);
    // A click on the group row anywhere but its controls opens its drawer; a prompt row opens the prompt
    await user.click(within(tree).getByText('How do I run a technical SEO audit on a large site?'));
    expect(
      await screen.findByRole('complementary', { name: 'How do I run a technical SEO audit on a large site?' }),
    ).toBeInTheDocument();
  });

  it('counts the groups and the prompts in the footer, the prompts of the groups shown each once', async () => {
    const first = renderWithProviders(promptsAs('viewer'));
    await treegrid();
    // Four groups; 4 + 3 + 3 + 2 prompts, the branded one out
    expect(await screen.findByText(`4 groups ${MIDDLE_DOT} 12 prompts`)).toBeInTheDocument();
    // The strip counts the groups the tab lists, not the parents above them
    const strip = await screen.findByRole('group', { name: 'Summary of the prompts in view' });
    await vi.waitFor(() =>
      expect(within(strip).getAllByRole('definition')[0]).toHaveAccessibleDescription('Across 4 groups'),
    );
    first.unmount();
    renderWithProviders(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.technicalSeo},${MOCK_TERM_IDS.localSeo}`,
    });
    expect(await screen.findByText(`2 groups ${MIDDLE_DOT} 7 prompts`)).toBeInTheDocument();
  });

  it('opens every group from Expand all and closes them from Collapse all, by the keyboard too', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    const expandAll = await screen.findByRole('button', { name: 'Expand all' });
    await user.click(expandAll);
    await vi.waitFor(() => expect(levelOf(tree, 2)).toHaveLength(12));
    for (const row of tree.querySelectorAll('[data-group-row]')) expect(row).toHaveAttribute('aria-expanded', 'true');
    const collapseAll = screen.getByRole('button', { name: 'Collapse all' });
    collapseAll.focus();
    await user.keyboard('{Enter}');
    await vi.waitFor(() => expect(levelOf(tree, 2)).toEqual([]));
    for (const row of tree.querySelectorAll('[data-group-row]')) expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Expand all' })).toHaveFocus();
    // One group opened by hand makes the button offer to open the rest
    await user.click(within(tree).getByRole('button', { name: 'Expand Technical SEO, 4 prompts' }));
    expect(screen.getByRole('button', { name: 'Expand all' })).toBeInTheDocument();
  });

  it('opens every group while the search finds prompts, whatever the chevrons were, and offers no Collapse all then', async () => {
    renderWithProviders(promptsAs('viewer'), { searchParams: '?q=crawl' });
    const tree = await treegrid();
    await vi.waitFor(async () =>
      expect(await names()).toEqual(['Technical SEO', 'How do I fix crawl errors that Google reports?']),
    );
    expect(rowOf(tree, 'Technical SEO')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Collapse all' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('opens a group from the keyboard and keeps the focus on its button', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    const open = await within(tree).findByRole('button', { name: 'Expand Technical SEO, 4 prompts' });
    open.focus();
    await user.keyboard('{Enter}');
    expect(await within(tree).findByRole('button', { name: 'Collapse Technical SEO, 4 prompts' })).toHaveFocus();
    expect(rowOf(tree, 'Technical SEO')).toHaveAttribute('aria-expanded', 'true');
    expect(levelOf(tree, 2)).toHaveLength(4);
  });

  it('sorts the groups by the Group header, A to Z first, and the prompts under a group keep their order', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    await user.click(within(tree).getByRole('button', { name: 'Group' }));
    expect(await names()).toEqual(FYNIX_GROUPS);
    await user.click(within(tree).getByRole('button', { name: 'Group' }));
    expect(await names()).toEqual([...FYNIX_GROUPS].reverse());
  });

  it('opens and closes a group from the keyboard and keeps the focus on its button', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    const open = await within(tree).findByRole('button', { name: 'Expand Paid Search, 2 prompts' });
    open.focus();
    await user.keyboard('{Enter}');
    const close = await within(tree).findByRole('button', { name: 'Collapse Paid Search, 2 prompts' });
    expect(close).toHaveFocus();
    expect(rowOf(tree, 'Paid Search')).toHaveAttribute('aria-expanded', 'true');
    expect(within(tree).getByText('What is the best way to manage paid search on a small budget?')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(await within(tree).findByRole('button', { name: 'Expand Paid Search, 2 prompts' })).toHaveFocus();
    expect(within(tree).queryByText('What is the best way to manage paid search on a small budget?')).toBeNull();
  });

  it('keeps the groups chosen, as the Prompts tab does', async () => {
    renderWithProviders(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.technicalSeo},${MOCK_TERM_IDS.localSeo}`,
    });
    await vi.waitFor(async () => expect(sorted(await names())).toEqual(['Local SEO', 'Technical SEO']));
  });

  it('shows a child group alone when the filter names it and not its parent', async () => {
    renderWithProviders(promptsAs('viewer'), { searchParams: `?topic=${MOCK_TERM_IDS.localSeo}` });
    await vi.waitFor(async () => expect(await names()).toEqual(['Local SEO']));
    expect(screen.queryByText(ROLLUP_NOTE)).toBeNull();
  });

  it('keeps only a leaf group when that is the one chosen, and any of several', async () => {
    renderWithProviders(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.technicalSeo},${MOCK_TERM_IDS.paidSearch}`,
    });
    await vi.waitFor(async () => expect(sorted(await names())).toEqual(['Paid Search', 'Technical SEO']));
  });

  it('switches to the Prompts tab and back, keeping the filters and the window in the address', async () => {
    const writes: string[] = [];
    const { user } = renderWithProviders(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.technicalSeo}&window=7`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await vi.waitFor(async () => expect(await names()).toEqual(['Technical SEO']));
    await user.click(screen.getByRole('radio', { name: 'Prompts' }));
    const table = await grid();
    expect(await within(table).findByText('How do I run a technical SEO audit on a large site?')).toBeInTheDocument();
    expect(within(table).queryByText('Which tools track local rankings by city?')).toBeNull();
    const onPrompts = new URLSearchParams(writes.at(-1));
    expect(onPrompts.get('tab')).toBe('prompts');
    expect(onPrompts.get('topic')).toBe(MOCK_TERM_IDS.technicalSeo);
    expect(onPrompts.get('window')).toBe('7');
    await user.click(screen.getByRole('radio', { name: 'Groups' }));
    expect(await names()).toEqual(['Technical SEO']);
    const back = new URLSearchParams(writes.at(-1));
    expect(back.has('tab')).toBe(false);
    expect(back.get('topic')).toBe(MOCK_TERM_IDS.technicalSeo);
    expect(back.get('window')).toBe('7');
  });

  it('keeps a location of the address on both tabs, and narrows the groups to it too', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'), { searchParams: '?tab=prompts&country=IN' });
    const table = await grid();
    await vi.waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    await user.click(screen.getByRole('radio', { name: 'Groups' }));
    // The Hindi prompt is the only one in India, and it is given SEO: the summary has no row below it, so SEO is the group
    await vi.waitFor(async () => expect(await names()).toEqual(['SEO']));
    await user.click(screen.getByRole('radio', { name: 'Prompts' }));
    await vi.waitFor(async () => expect(within(await grid()).getAllByRole('row')).toHaveLength(2));
  });

  it('says no prompt matches a search that finds no group, and no prompts yet when every prompt is branded', async () => {
    const first = renderWithProviders(promptsAs('viewer'), { searchParams: '?q=zzzznothing' });
    expect(await screen.findByRole('heading', { name: NO_MATCH_TITLE })).toBeInTheDocument();
    first.unmount();
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([promptOf(1, true), promptOf(2, true)], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderWithProviders(promptsAs('editor'));
    expect(await screen.findByRole('heading', { name: NO_PROMPTS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
  });

  describe('searching a parent and its child group', () => {
    const PARENT = idOf(3, 1);
    const CHILD = idOf(3, 2);
    const serveParentAndChild = (): void => {
      serveVocabulary([treeNode(PARENT, 'Alpha', null, [treeNode(CHILD, 'Zebra', PARENT, [])])]);
      const cells = [topicCells('chatgpt_web', [])];
      server.use(
        http.get(LIST_PATH, () =>
          HttpResponse.json(
            pageOf(
              [
                {
                  ...promptOf(1),
                  terms: [{ term_id: CHILD, name: 'Zebra', path: 'alpha/zebra', vocabulary_kind: 'topic' }],
                },
              ],
              null,
            ),
          ),
        ),
        http.get(SUMMARY_PATH, () =>
          HttpResponse.json({
            data: {
              ...EMPTY_SUMMARY.data,
              prompts: [
                {
                  prompt_id: idOf(1, 1),
                  text: 'Question number 1?',
                  is_branded: false,
                  topic_term_ids: [CHILD],
                  last_observed_at: null,
                  last_valid_at: null,
                  engines: [promptCells('chatgpt_web', NO_COUNTS)],
                },
              ],
              topics: [
                { term_id: PARENT, name: 'Alpha', prompt_count: 1, engines: cells },
                { term_id: CHILD, name: 'Zebra', prompt_count: 1, engines: cells },
              ],
            },
          }),
        ),
      );
    };

    it('lists only the child group, found by its own name, and opens onto its prompt', async () => {
      serveParentAndChild();
      renderWithProviders(promptsAs('viewer'), { searchParams: '?q=zebra' });
      const tree = await treegrid();
      // The name matches: the group keeps all its prompts, and while the search is set every group is open
      await vi.waitFor(async () => expect(await names()).toEqual(['Zebra', 'Question number 1?']));
      expect(within(tree).queryByText('Alpha')).toBeNull();
    });

    it('has no row for a parent whose own name is searched, and finds the group by the text of a prompt', async () => {
      serveParentAndChild();
      const first = renderWithProviders(promptsAs('viewer'), { searchParams: '?q=alpha' });
      expect(await screen.findByRole('heading', { name: NO_MATCH_TITLE })).toBeInTheDocument();
      first.unmount();
      serveParentAndChild();
      renderWithProviders(promptsAs('viewer'), { searchParams: '?q=question' });
      await vi.waitFor(async () => expect(await names()).toEqual(['Zebra', 'Question number 1?']));
    });
  });

  it('finds a group by the text of one of its prompts, which stays with only the prompts that match', async () => {
    renderWithProviders(promptsAs('viewer'), { searchParams: '?q=crawl' });
    await vi.waitFor(async () =>
      expect(await names()).toEqual(['Technical SEO', 'How do I fix crawl errors that Google reports?']),
    );
  });

  it('offers a retry when the groups do not load, while the Prompts tab still lists the prompts', async () => {
    let calls = 0;
    server.use(
      http.get(SUMMARY_PATH, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({ code: 'boom' }, { status: 500 }) : HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    const { user } = renderWithProviders(promptsAs('viewer'));
    expect(await screen.findByText('The groups could not be loaded.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Prompts' }));
    expect(
      await within(await grid()).findByText('Which SEO agency is best for a SaaS startup in Germany?'),
    ).toBeInTheDocument();
  });

  it('keeps the groups on screen while a new window is read', async () => {
    const second = gate();
    let calls = 0;
    server.use(
      http.get(SUMMARY_PATH, async ({ request }) => {
        // The brand counts of the Share of voice column are their own read: only the page's read is counted
        if (new URL(request.url).searchParams.get('rows') === 'topics') return undefined;
        calls += 1;
        if (calls > 1) await second.opened;
        return HttpResponse.json({
          data: {
            ...EMPTY_SUMMARY.data,
            topics: [
              {
                term_id: MOCK_TERM_IDS.paidSearch,
                name: 'Paid Search',
                prompt_count: 1,
                engines: [topicCells('chatgpt_web', [])],
              },
            ],
          },
        });
      }),
    );
    const { user } = renderWithProviders(withTopBar(promptsAs('viewer')));
    await within(await treegrid()).findByText('Paid Search');
    await user.click(await rangeTrigger());
    await user.click(await screen.findByRole('button', { name: 'Last 7 days' }));
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: /^Date range: / })).toHaveAccessibleName(
        `${RANGE_NAME} Last 7 days (7d), Nov 6 to Nov 12, 2026`,
      ),
    );
    await settle();
    expect(calls).toBe(2);
    expect(within(await treegrid()).getByText('Paid Search')).toBeInTheDocument();
    second.open();
  });

  it('gives an editor Add prompts on the Groups tab too, and a viewer none', async () => {
    const editor = renderWithProviders(promptsAs('editor'));
    await names();
    expect(await screen.findByRole('button', { name: 'Add prompts' })).toBeInTheDocument();
    editor.unmount();
    renderWithProviders(promptsAs('viewer'));
    await names();
    expect(screen.queryByRole('button', { name: 'Add prompts' })).toBeNull();
  });

  it('shows only the platforms the Platform filter names', async () => {
    renderWithProviders(promptsAs('viewer'), { searchParams: '?engine=gemini_web&view=engines' });
    const tree = await treegrid();
    expect(await within(tree).findByRole('columnheader', { name: /^Gemini mention/ })).toBeInTheDocument();
    expect(within(tree).queryByRole('columnheader', { name: /^ChatGPT mention/ })).toBeNull();
  });

  it('gives the Mention rate header of the Groups tab the words of the Prompts tab', async () => {
    const first = renderWithProviders(promptsAs('viewer'));
    const header = await within(await treegrid()).findByRole('columnheader', { name: /^Mention rate/ });
    const groupsTip = header.getAttribute('aria-description') ?? header.textContent ?? '';
    expect(groupsTip).not.toMatch(/Each prompt counts once/);
    first.unmount();
    renderOnPrompts(promptsAs('viewer'));
    const column = await within(await grid()).findByRole('columnheader', { name: /^Mention rate/ });
    expect(column).toBeInTheDocument();
  });

  it('clears the filters from the empty state and brings the groups back', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'), {
      searchParams: `?topic=${MOCK_TERM_IDS.paidSearch}&q=seo`,
    });
    const heading = await screen.findByRole('heading', { name: NO_MATCH_TITLE });
    await user.click(within(heading.parentElement as HTMLElement).getByRole('button', { name: 'Clear filters' }));
    // The search stays, and finds the groups whose name says SEO (open, so their prompts are rows too)
    const tree = await treegrid();
    await vi.waitFor(() => expect(levelOf(tree, 1).sort()).toEqual(['Local SEO', 'Technical SEO']));
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
  });

  it('moves between the two views with the arrow keys, and keeps the focus on the switch when the table is another', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'));
    await treegrid();
    screen.getByRole('radio', { name: 'Groups' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(await grid()).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Prompts' })).toBeChecked();
    // The switch lives in the toolbar of each table, so it is drawn again: the focus follows it
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: 'Prompts' })).toHaveFocus());
    await user.keyboard('{ArrowLeft}');
    expect(await treegrid()).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Groups' })).toBeChecked();
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: 'Groups' })).toHaveFocus());
  });

  it('is a radio group named for the two views, at the end of the toolbar before the density and columns as on Rankings, and the table keeps its own name', async () => {
    renderWithProviders(promptsAs('viewer'));
    const tree = await treegrid();
    const group = screen.getByRole('radiogroup', { name: 'Groups and prompts' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(within(group).getByRole('radio', { name: 'Prompts' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Groups' })).toBeChecked();
    const search = screen.getByRole('searchbox');
    expect(search.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const controls = screen.getByRole('toolbar', { name: /Groups table actions/ });
    expect(group.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(controls).not.toContainElement(group);
    expect(tree).toHaveAccessibleName('Groups');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('makes a history entry of a change of tab, so Back returns to the other one, and none of a search', async () => {
    const writes: { query: string; history: string | undefined }[] = [];
    const { user } = renderWithProviders(promptsAs('viewer'), {
      onUrlUpdate: ({ queryString, options }) => writes.push({ query: queryString, history: options.history }),
    });
    await treegrid();
    await user.click(screen.getByRole('radio', { name: 'Prompts' }));
    expect(writes.at(-1)).toEqual({ query: '?tab=prompts', history: 'push' });
    await user.type(await screen.findByRole('searchbox'), 'seo');
    expect(writes.at(-1)?.history).toBe('replace');
    await user.click(screen.getByRole('radio', { name: 'Groups' }));
    expect(writes.at(-1)).toEqual({ query: '?q=seo', history: 'push' });
  });

  it('says the group counts could not be refreshed, keeps the last ones, and reads them again on Try again', async () => {
    let calls = 0;
    const paid = {
      term_id: MOCK_TERM_IDS.paidSearch,
      name: 'Paid Search',
      prompt_count: 1,
      engines: [topicCells('chatgpt_web', [])],
    };
    server.use(
      http.get(SUMMARY_PATH, ({ request }) => {
        if (new URL(request.url).searchParams.get('rows') === 'topics') return undefined;
        calls += 1;
        return calls === 2
          ? HttpResponse.json({ code: 'boom' }, { status: 500 })
          : HttpResponse.json({ data: { ...EMPTY_SUMMARY.data, topics: [paid] } });
      }),
    );
    const { queryClient, user } = renderWithProviders(promptsAs('viewer'));
    await within(await treegrid()).findByText('Paid Search');
    expect(screen.queryByText(TOPICS_STALE)).toBeNull();
    await queryClient.refetchQueries({
      predicate: (query) => JSON.stringify(query.queryKey).includes('prompts-summary'),
    });
    expect(await screen.findByText(TOPICS_STALE)).toBeInTheDocument();
    expect(within(await treegrid()).getByText('Paid Search')).toBeInTheDocument();
    // The Prompts table says it in its own words
    expect(screen.queryByText('The groups could not be loaded.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(screen.queryByText(TOPICS_STALE)).toBeNull());
    expect(calls).toBe(3);
  });

  describe('with a group tree and counts the test sets', () => {
    const ids = { seo: idOf(3, 1), technical: idOf(3, 2), paid: idOf(3, 3), above: idOf(3, 9) };
    const termOf = (term_id: string, name: string, path: string): Prompt['terms'][number] => ({
      term_id,
      name,
      path,
      vocabulary_kind: 'topic',
    });
    const SEO = termOf(ids.seo, 'SEO', 'seo');
    const TECHNICAL = termOf(ids.technical, 'Technical SEO', 'seo/technical-seo');
    const PAID = termOf(ids.paid, 'Paid search', 'paid-search');
    const carrying = (index: number, ...terms: Prompt['terms']): Prompt => ({ ...promptOf(index), terms });
    const counted = (valid: number, mentioned: number, observations = valid): Counts => ({
      ...NO_COUNTS,
      n_valid: valid,
      n_observations: observations,
      mentioned,
    });
    const promptRow = (index: number, topicIds: string[], one: Counts): object => ({
      prompt_id: idOf(1, index),
      text: `Question number ${String(index)}?`,
      is_branded: false,
      topic_term_ids: topicIds,
      engines: [promptCells('chatgpt_web', one), promptCells('gemini_web', NO_COUNTS)],
    });
    const topicRow = (term_id: string, name: string, members: readonly Counts[]): object => ({
      term_id,
      name,
      prompt_count: members.length,
      engines: [topicCells('chatgpt_web', members), topicCells('gemini_web', [])],
    });
    const serve = (prompts: Prompt[], summaryPrompts: object[], topics: object[]): void =>
      server.use(
        http.get(LIST_PATH, () => HttpResponse.json(pageOf(prompts, null))),
        http.get(SUMMARY_PATH, () =>
          HttpResponse.json({
            data: {
              ...EMPTY_SUMMARY.data,
              engine_codes: ['chatgpt_web', 'gemini_web'],
              prompts: summaryPrompts,
              topics,
            },
          }),
        ),
      );

    it('shows a group cell as the answers behind it, and says why it has none', async () => {
      const first = [counted(4, 1), counted(4, 2)];
      serve(
        [carrying(1, SEO), carrying(2, SEO), carrying(3, PAID), carrying(4, TECHNICAL)],
        [
          promptRow(1, [ids.seo], first[0] ?? NO_COUNTS),
          promptRow(2, [ids.seo], first[1] ?? NO_COUNTS),
          promptRow(3, [ids.paid], counted(0, 0, 2)),
          promptRow(4, [ids.technical], counted(5, 2, 7)),
        ],
        [
          topicRow(ids.seo, 'SEO', [...first, counted(5, 2, 7)]),
          topicRow(ids.paid, 'Paid search', [counted(0, 0, 2)]),
          topicRow(ids.technical, 'Technical SEO', [counted(5, 2, 7)]),
        ],
      );
      renderWithProviders(promptsAs('viewer'));
      const tree = await treegrid();
      await within(tree).findByText('Paid search');
      const headers = within(tree)
        .getAllByRole('columnheader')
        .map((header) => header.textContent ?? '');
      const mentionAt = headers.findIndex((header) => header.startsWith('Mention rate'));
      /** The Mention rate cell of a group row: the cells follow the headers, the select box and the name before them. */
      const mentionOf = (name: string): HTMLElement => {
        const cells = [...rowOf(tree, name).querySelectorAll<HTMLElement>('[role="gridcell"], [role="rowheader"]')];
        return cells[mentionAt] as HTMLElement;
      };
      // Prompt weighted: the rate is the mean of the prompts' rates; the count of each platform is in the tooltip
      expect(mentionOf('Technical SEO')).toHaveTextContent('40%');
      // No valid answer is not a rate of 0
      expect(mentionOf('Paid search')).toHaveTextContent('Not known');
      expect(mentionOf('Paid search')).toHaveAccessibleDescription('2 answers in this period, none of them valid');
      expect(mentionOf('Paid search')).not.toHaveTextContent(/^0%/);
    });

    /** The topic vocabulary as the API sends it: SEO (given to no prompt) above Technical SEO, and Paid search. */
    const serveTree = (): void =>
      serveVocabulary([
        treeNode(ids.above, 'SEO', null, [treeNode(ids.technical, 'Technical SEO', ids.above, [])]),
        treeNode(ids.paid, 'Paid search', null, []),
      ]);
    const serveBoth = (): void =>
      serve(
        [carrying(1, TECHNICAL), carrying(2, TECHNICAL, PAID)],
        [promptRow(1, [ids.technical], counted(4, 1)), promptRow(2, [ids.technical, ids.paid], counted(4, 2))],
        [
          topicRow(ids.above, 'SEO', [counted(4, 1), counted(4, 2)]),
          topicRow(ids.technical, 'Technical SEO', [counted(4, 1), counted(4, 2)]),
          topicRow(ids.paid, 'Paid search', [counted(4, 2)]),
        ],
      );

    it('has no row for a topic that only a group below it is given: the tree tells it is a parent, and the group is the row', async () => {
      serveBoth();
      serveTree();
      const { user } = renderWithProviders(promptsAs('viewer'));
      const tree = await treegrid();
      // No prompt is given SEO itself and the tree tells what is below it: Technical SEO is the row, SEO is none
      await vi.waitFor(async () => expect(sorted(await names())).toEqual(['Paid search', 'Technical SEO']));
      await user.click(await within(tree).findByRole('button', { name: 'Expand Technical SEO, 2 prompts' }));
      expect(within(tree).getAllByText(/^Question number \d\?$/)).toHaveLength(2);
      expect(within(tree).queryByRole('button', { name: /^Show all/ })).toBeNull();
    });

    it('lists a prompt of two groups under each, and marks the row that was clicked, not the first row of the prompt', async () => {
      serveBoth();
      const { user } = renderWithProviders(promptsAs('viewer'));
      const tree = await treegrid();
      await user.click(await within(tree).findByRole('button', { name: 'Expand Technical SEO, 2 prompts' }));
      await user.click(within(tree).getByRole('button', { name: 'Expand Paid search, 1 prompt' }));
      const text = 'Question number 2?';
      const rows = await within(tree).findAllByText(text);
      expect(rows).toHaveLength(2);
      expect(within(tree).getAllByText('Question number 1?')).toHaveLength(1);
      const rowOfText = (node: HTMLElement): HTMLElement => node.closest<HTMLElement>('[role="row"]') ?? node;
      await user.click(rows[1] ?? tree);
      // The prompt is not one the mock holds, so the inspector says so; the table marks the row that was clicked
      await vi.waitFor(() => {
        const [above, below] = within(tree).getAllByText(text).map(rowOfText);
        expect(above).not.toHaveAttribute('aria-current');
        expect(below).toHaveAttribute('aria-current', 'true');
      });
    });

    it('lists every prompt of a group, with no limit, and steps through all of them', async () => {
      const members = Array.from({ length: 10 }, (_, index) => index + 1);
      serve(
        members.map((index) => carrying(index, PAID)),
        members.map((index) => promptRow(index, [ids.paid], counted(4, index % 5))),
        [
          topicRow(
            ids.paid,
            'Paid search',
            members.map((index) => counted(4, index % 5)),
          ),
        ],
      );
      const { user } = renderWithProviders(promptsAs('viewer'));
      const tree = await treegrid();
      await user.click(await within(tree).findByRole('button', { name: 'Expand Paid search, 10 prompts' }));
      await vi.waitFor(() => expect(levelOf(tree, 2)).toHaveLength(10));
      expect(within(tree).queryByRole('button', { name: /^Show all/ })).toBeNull();
      await user.click(within(tree).getAllByText(/^Question number \d+\?$/)[0] ?? tree);
      const inspector = await screen.findByRole('complementary');
      expect(within(inspector).getByText(/^\d+ of 10$/)).toBeInTheDocument();
    });

    it('gives a group below the second level no row: its prompts are in the second level group above it, which is the row', async () => {
      const deep = { top: idOf(3, 21), middle: idOf(3, 22), low: idOf(3, 23) };
      serveVocabulary([
        treeNode(deep.top, 'Compliance', null, [
          treeNode(deep.middle, 'RBI', deep.top, [treeNode(deep.low, 'Cyber', deep.middle, [])]),
        ]),
      ]);
      serve(
        [carrying(1, termOf(deep.low, 'Cyber', 'compliance/rbi/cyber'))],
        [promptRow(1, [deep.low], counted(4, 2))],
        [
          topicRow(deep.top, 'Compliance', [counted(4, 2)]),
          topicRow(deep.middle, 'RBI', [counted(4, 2)]),
          topicRow(deep.low, 'Cyber', [counted(4, 2)]),
        ],
      );
      renderWithProviders(promptsAs('viewer'));
      const tree = await treegrid();
      await vi.waitFor(async () => expect(await names()).toEqual(['RBI']));
      expect(within(tree).queryByText('Cyber')).toBeNull();
      expect(within(tree).queryByText('Compliance')).toBeNull();
      expect(within(rowOf(tree, 'RBI')).getByLabelText('1 prompt')).toBeInTheDocument();
      // One group, one prompt, though three topics hold the prompt
      expect(screen.getByText(`1 group ${MIDDLE_DOT} 1 prompt`)).toBeInTheDocument();
    });

    it('drops a filter of a link on a topic no prompt is given and that has a group below it: it is no group', async () => {
      serveBoth();
      serveTree();
      renderWithProviders(promptsAs('viewer'), { searchParams: `?topic=${ids.above}` });
      await vi.waitFor(async () => expect(sorted(await names())).toEqual(['Paid search', 'Technical SEO']));
      expect(screen.queryByRole('button', { name: /^Group: / })).toBeNull();
    });

    it('filters the Prompts tab by a group of the link, and names it in its chip, with no word for the vocabulary', async () => {
      serveBoth();
      serveTree();
      const writes: string[] = [];
      renderOnPrompts(promptsAs('viewer'), {
        searchParams: `?topic=${ids.technical}`,
        onUrlUpdate: ({ queryString }) => writes.push(queryString),
      });
      const table = await grid();
      expect(await within(table).findByText('Question number 1?')).toBeInTheDocument();
      expect(within(table).getByText('Question number 2?')).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'Group: Technical SEO. Edit filter' })).toBeInTheDocument();
      expect(screen.queryByText('A filter from the link was left out')).toBeNull();
      expect(writes).toEqual([]);
    });

    it('keeps a group of the link, and matches the prompts that carry it, while the groups are not read', async () => {
      serveBoth();
      server.use(http.get(VOCABULARIES_PATH, () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
      renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${ids.paid}` });
      const table = await grid();
      expect(await within(table).findByText('Question number 2?')).toBeInTheDocument();
      expect(within(table).queryByText('Question number 1?')).toBeNull();
      expect(screen.queryByText('A filter from the link was left out')).toBeNull();
    });

    it('keeps a group from the link while a later page of the list is on its way, and keeps its groups once it is in', async () => {
      const second = gate();
      server.use(
        http.get(LIST_PATH, async ({ request }) => {
          if (new URL(request.url).searchParams.get('cursor') === null) {
            return HttpResponse.json(pageOf([carrying(1, PAID)], 'page-2'));
          }
          await second.opened;
          return HttpResponse.json(pageOf([carrying(2, TECHNICAL)], null));
        }),
        http.get(SUMMARY_PATH, () =>
          HttpResponse.json({
            data: {
              ...EMPTY_SUMMARY.data,
              engine_codes: ['chatgpt_web', 'gemini_web'],
              prompts: [],
              topics: [
                topicRow(ids.paid, 'Paid search', [counted(4, 1)]),
                topicRow(ids.technical, 'Technical SEO', [counted(4, 2)]),
              ],
            },
          }),
        ),
      );
      renderWithProviders(promptsAs('viewer'), { searchParams: `?topic=${ids.technical}` });
      await settle();
      // Page 1 has no such topic: the link is not judged yet, and nothing says there is no match
      expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
      second.open();
      await vi.waitFor(async () => expect(await names()).toEqual(['Technical SEO']));
    });
  });
});

describe('Prompts: the metric strip', () => {
  const STRIP = 'Summary of the prompts in view';
  const stripOf = (): Promise<HTMLElement> => screen.findByRole('group', { name: STRIP });
  const counted = (
    valid: number,
    mentioned: number,
    cited: number,
    naming: number,
    share: number,
    observations = valid,
  ): Counts => {
    // The answers that name the brand are those that also cite it as far as they can, so the strip's AI visibility,
    // named or cited, is the larger of the two rates
    const both = Math.min(mentioned, cited);
    return {
      ...NO_COUNTS,
      n_valid: valid,
      n_observations: observations,
      mentioned,
      cited,
      mentioned_and_cited: both,
      mentioned_only: mentioned - both,
      cited_only: cited - both,
      neither: valid - Math.max(mentioned, cited),
      sov_answers: naming,
      sov_share: share,
    };
  };
  /**
   * Prompts 1 and 2 are in Germany, prompt 3 in the US. ChatGPT: 1 of 4, 3 of 4 and 4 of 4 answers mention the
   * brand; Gemini has two answers on prompt 1 and none on the others.
   */
  const CHATGPT = [counted(4, 1, 2, 3, 1.5), counted(4, 3, 0, 1, 0.5), counted(4, 4, 4, 4, 4)];
  const GEMINI = [counted(2, 1, 0, 0, 0), NO_COUNTS, NO_COUNTS];
  /** Prompts 1 and 2 are given SEO and prompt 3 Paid search: two topics, of which one is left under the German filter. */
  const SEO_TERM = { term_id: idOf(3, 1), name: 'SEO', path: 'seo', vocabulary_kind: 'topic' };
  const PAID_TERM = { term_id: idOf(3, 3), name: 'Paid search', path: 'paid-search', vocabulary_kind: 'topic' };
  const TERMS_OF = [[SEO_TERM], [SEO_TERM], [PAID_TERM]];
  const serveStrip = (): void => {
    serveVocabulary([
      treeNode(SEO_TERM.term_id, 'SEO', null, []),
      treeNode(PAID_TERM.term_id, 'Paid search', null, []),
    ]);
    server.use(
      http.get(LIST_PATH, () =>
        HttpResponse.json(
          pageOf(
            CHATGPT.map((_, index) => ({
              ...promptOf(index + 1),
              country_iso: index === 2 ? 'US' : 'DE',
              terms: TERMS_OF[index] ?? [],
            })),
            null,
          ),
        ),
      ),
      http.get(SUMMARY_PATH, () =>
        HttpResponse.json({
          data: {
            ...EMPTY_SUMMARY.data,
            engine_codes: ['chatgpt_web', 'gemini_web'],
            prompts: CHATGPT.map((counts, index) => ({
              prompt_id: idOf(1, index + 1),
              text: `Question number ${String(index + 1)}?`,
              is_branded: false,
              topic_term_ids: (TERMS_OF[index] ?? []).map((term) => term.term_id),
              engines: [promptCells('chatgpt_web', counts), promptCells('gemini_web', GEMINI[index] ?? NO_COUNTS)],
            })),
            topics: [
              {
                term_id: SEO_TERM.term_id,
                name: 'SEO',
                prompt_count: 2,
                engines: [topicCells('chatgpt_web', CHATGPT.slice(0, 2)), topicCells('gemini_web', GEMINI.slice(0, 2))],
              },
              {
                term_id: PAID_TERM.term_id,
                name: 'Paid search',
                prompt_count: 1,
                engines: [topicCells('chatgpt_web', CHATGPT.slice(2)), topicCells('gemini_web', GEMINI.slice(2))],
              },
            ],
          },
        }),
      ),
    );
  };
  /** The strip once its chips have values: a chip is a definition with the label before it. */
  const cards = async (): Promise<HTMLElement[]> => {
    const strip = await stripOf();
    await vi.waitFor(() => expect(strip).not.toHaveAttribute('aria-busy'));
    return within(strip).getAllByRole('definition');
  };

  it('shows the prompts in view and a slot per platform with its AI visibility, in the strip under the controls', async () => {
    serveStrip();
    const { container } = renderWithProviders(promptsAs('viewer'));
    const [prompts, chatgpt, gemini, aiMode, overview] = await cards();
    expect(
      within(await stripOf())
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Prompts', 'ChatGPT', 'Gemini', 'Google AI Mode', 'Google AI Overview']);
    // The mean of 50%, 75% and 100% named or cited: the rest is in the tooltip, not on the slot
    expect(prompts).toHaveTextContent(/^3$/);
    expect(chatgpt).toHaveTextContent(/^75%$/);
    expect(gemini).toHaveTextContent(/^2 answers$/);
    expect(prompts).toHaveAccessibleDescription('Across 2 groups');
    expect(chatgpt).toHaveAccessibleDescription(
      'ChatGPT. AI visibility rate (mentioned or cited): 9 of 12 answers. Mentioned: 8 of 12 answers. Cited: 6 of 12 answers. Over 3 prompts, each counted once. Share of voice: Not collected yet.',
    );
    // The two platforms this project has off keep their place, and say they are not collected, never a number
    expect(aiMode).toHaveTextContent(/^Not known$/);
    expect(overview).toHaveTextContent(/^Not known$/);
    expect(aiMode).toHaveAccessibleDescription('Google AI Mode is not collected for this project yet');
    // The strip is in the page header's toolbar, under the controls, not a panel of its own
    expect(
      screen.getByRole('group', { name: STRIP }).closest('[data-slot="page-toolbar"], [data-slot="page-header"]'),
    ).not.toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('puts the counts in reach of the keyboard: the chip is a tab stop that opens its tooltip', async () => {
    serveStrip();
    const { user } = renderWithProviders(promptsAs('viewer'));
    const chatgpt = (await cards())[1] as HTMLElement;
    expect(chatgpt).toHaveAttribute('tabindex', '0');
    for (let stops = 0; stops < 30 && document.activeElement !== chatgpt; stops += 1) await user.tab();
    expect(chatgpt).toHaveFocus();
    expect(
      await screen.findByText(/^ChatGPT\. AI visibility rate \(mentioned or cited\): 9 of 12 answers\./, {
        selector: '[data-slot="tooltip"] span',
      }),
    ).toBeInTheDocument();
  });

  it('follows the filters: the prompts and the rates of the prompts left', async () => {
    serveStrip();
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?topic=${idOf(3, 1)}` });
    const [prompts, chatgpt] = await cards();
    expect(prompts).toHaveTextContent(/^2$/);
    expect(prompts).toHaveAccessibleDescription('Across 1 group');
    expect(chatgpt).toHaveTextContent(/^63%$/);
  });

  it('follows the location of the address too, on either tab, and asks the summary for it', async () => {
    serveStrip();
    const asked: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/ai/prompts-summary')) asked.push(url.searchParams.get('filter[country_iso]'));
    });
    renderWithProviders(promptsAs('viewer'), { searchParams: '?country=DE' });
    const [prompts, chatgpt] = await cards();
    expect(prompts).toHaveTextContent(/^2$/);
    expect(chatgpt).toHaveTextContent(/^63%$/);
    expect(asked).toContain('DE');
    expect(asked).not.toContain(null);
    server.events.removeAllListeners();
  });

  it('does not say how many groups the prompts span until the group tree is read', async () => {
    serveStrip();
    const held = gate();
    server.use(
      http.get(TERMS_PATH, async () => {
        await held.opened;
        return HttpResponse.json({ data: [] });
      }),
    );
    renderWithProviders(promptsAs('viewer'));
    const prompts = (await cards())[0] as HTMLElement;
    expect(prompts).toHaveTextContent(/^3$/);
    expect(prompts).not.toHaveAttribute('tabindex');
    held.open();
    await vi.waitFor(() => expect(prompts).toHaveAccessibleDescription('Across 2 groups'));
  });

  it('shows the answers there are, hatched, in place of a rate under four valid answers', async () => {
    serveStrip();
    renderWithProviders(promptsAs('viewer'));
    const gemini = (await cards())[2] as HTMLElement;
    expect(gemini).toHaveTextContent(/^2 answers$/);
    expect(within(gemini).getByText('2 answers')).toHaveClass('bg-insufficient');
    expect(gemini).not.toHaveTextContent('%');
    expect(gemini).toHaveAccessibleDescription(
      'Gemini. AI visibility rate (mentioned or cited): 1 of 2 answers, too few for a rate. Mentioned: 1 of 2 answers, too few for a rate. Cited: 0 of 2 answers, too few for a rate. Over 1 prompt, each counted once. Share of voice: Not collected yet.',
    );
  });

  it('keeps the labels and shows no values while the summary loads', async () => {
    const held = gate();
    server.use(
      http.get(SUMMARY_PATH, async () => {
        await held.opened;
        return HttpResponse.json(EMPTY_SUMMARY);
      }),
    );
    renderWithProviders(promptsAs('viewer'));
    const strip = await stripOf();
    expect(strip).toHaveAttribute('aria-busy', 'true');
    const slot = within(strip)
      .getAllByRole('term')
      .find((term) => term.textContent === 'ChatGPT')?.parentElement;
    expect(slot).not.toBeNull();
    // The platform's own value is a skeleton, not a word: the platforms that are off say Not known
    expect(slot).not.toHaveTextContent('Not known');
    held.open();
  });

  it('shows the Prompts count and no figure for any platform when the counts did not load, and leaves the failure to the banner', async () => {
    server.use(http.get(SUMMARY_PATH, () => HttpResponse.json({ code: 'boom' }, { status: 500 })));
    renderOnPrompts(promptsAs('viewer'));
    const strip = await stripOf();
    await vi.waitFor(() =>
      expect(within(strip).getAllByRole('definition')[1]).toHaveAccessibleDescription(/could not be read/),
    );
    const [prompts, ...platforms] = within(strip).getAllByRole('definition');
    expect(prompts).toHaveTextContent(/^\d+$/);
    for (const platform of platforms) expect(platform).toHaveTextContent(/^Not known$/);
    expect(
      await screen.findAllByText('The answer counts could not be loaded. The prompts are listed without them.'),
    ).toHaveLength(1);
  });

  it('is not there when the page shows no prompts or no platform', async () => {
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json({ data: [], page: { has_more: false, next_cursor: null } })),
    );
    const first = renderWithProviders(promptsAs('viewer'));
    expect(await screen.findByRole('heading', { name: NO_PROMPTS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: STRIP })).toBeNull();
    first.unmount();
    renderWithProviders(promptsAs('editor', asProject(cleanstart, 'US')));
    expect(await screen.findByRole('heading', { name: 'No AI platform is on' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: STRIP })).toBeNull();
  });
});

describe('Prompts: rate columns, Top platform, sorting and the metric switcher', () => {
  const counted = (
    valid: number,
    mentioned: number,
    { cited = 0, naming = 0, share = 0 }: Partial<Record<string, number>> = {},
  ): Counts => ({
    ...NO_COUNTS,
    n_valid: valid,
    n_observations: valid,
    mentioned,
    cited,
    sov_answers: naming,
    sov_share: share,
  });
  /**
   * Prompt 1: ChatGPT 6 of 8 (75%), Gemini 2 of 8 (25%). Prompt 2: ChatGPT 3 of 8 (38%), Gemini 3 of 4 (75%).
   * Prompt 3: ChatGPT 1 of 2 answers, which is too few for a rate, and no answer on Gemini.
   */
  const CHATGPT = [
    counted(8, 6, { cited: 4, naming: 6, share: 3 }),
    counted(8, 3, { cited: 0, naming: 3, share: 1 }),
    counted(2, 1),
  ];
  const GEMINI = [counted(8, 2, { cited: 7 }), counted(4, 3, { cited: 2 }), NO_COUNTS];
  const SEO_TERM = { term_id: idOf(3, 1), name: 'SEO', path: 'seo', vocabulary_kind: 'topic' };
  const PAID_TERM = { term_id: idOf(3, 3), name: 'Paid search', path: 'paid-search', vocabulary_kind: 'topic' };
  const TERMS_OF = [[SEO_TERM], [SEO_TERM], [PAID_TERM]];
  const serveRates = (): void => {
    serveVocabulary([
      treeNode(SEO_TERM.term_id, 'SEO', null, []),
      treeNode(PAID_TERM.term_id, 'Paid search', null, []),
    ]);
    server.use(
      http.get(LIST_PATH, () =>
        HttpResponse.json(
          pageOf(
            CHATGPT.map((_, index) => ({ ...promptOf(index + 1), terms: TERMS_OF[index] ?? [] })),
            null,
          ),
        ),
      ),
      http.get(SUMMARY_PATH, () =>
        HttpResponse.json({
          data: {
            ...EMPTY_SUMMARY.data,
            engine_codes: ['chatgpt_web', 'gemini_web'],
            prompts: CHATGPT.map((counts, index) => ({
              prompt_id: idOf(1, index + 1),
              text: `Question number ${String(index + 1)}?`,
              is_branded: false,
              topic_term_ids: (TERMS_OF[index] ?? []).map((term) => term.term_id),
              engines: [promptCells('chatgpt_web', counts), promptCells('gemini_web', GEMINI[index] ?? NO_COUNTS)],
            })),
            topics: [
              {
                term_id: SEO_TERM.term_id,
                name: 'SEO',
                prompt_count: 2,
                engines: [topicCells('chatgpt_web', CHATGPT.slice(0, 2)), topicCells('gemini_web', GEMINI.slice(0, 2))],
              },
              {
                term_id: PAID_TERM.term_id,
                name: 'Paid search',
                prompt_count: 1,
                engines: [topicCells('chatgpt_web', CHATGPT.slice(2)), topicCells('gemini_web', GEMINI.slice(2))],
              },
            ],
          },
        }),
      ),
    );
  };
  const rowOf = (table: HTMLElement, name: string): HTMLElement =>
    within(table).getByText(name).closest('[role="row"]') as HTMLElement;
  /** The text of the cells of a row, after its name. */
  const cellsOf = (table: HTMLElement, name: string): (string | null)[] =>
    within(rowOf(table, name))
      .getAllByRole('gridcell')
      // The first cell holds the row's checkbox, the last its menu
      .slice(1, -1)
      .map((cell) => cell.textContent);
  // A parent's name is its row's label, which its muted count ("2 prompts") follows in the cell
  const order = (table: HTMLElement): string[] =>
    within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.getAttribute('aria-label') ?? cell.textContent ?? '');

  it('shows the Mention rate and Citation rate of the platforms in scope, an insufficient one as its answers, highest Mention rate first', async () => {
    serveRates();
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?${PLATFORM_COLUMNS}` });
    const table = await grid();
    await within(table).findByText('Question number 1?');
    // The default sort has two keys, Mention rate then the prompt, and a header says which key it is by its number
    expect(
      within(table)
        .getAllByRole('columnheader')
        // The first header holds the checkbox that selects every row, the last is the menus' column
        .slice(1, -1)
        .map((header) => header.textContent?.replace(/\d$/, '')),
    ).toEqual(['Prompt', 'Group', 'Location', 'Mention rate', 'Citation rate', 'ChatGPT mention', 'Gemini mention']);
    // The average is over the platforms that have a rate, and its tooltip names them; the count behind each platform stays
    expect(cellsOf(table, 'Question number 1?')).toEqual(['SEO', 'Germany', '50%', '69%', '75% 6 of 8', '25% 2 of 8']);
    expect(cellsOf(table, 'Question number 2?')).toEqual(['SEO', 'Germany', '56%', '25%', '38% 3 of 8', '75% 3 of 4']);
    // Two answers are too few for a rate: "Not enough data", hatched, in place of a percent; the count is in the tooltip
    expect(cellsOf(table, 'Question number 3?')).toEqual([
      'Paid search',
      'Germany',
      'Not enough data',
      'Not enough data',
      'Not enough data',
      'No answers',
    ]);
    const third = rowOf(table, 'Question number 3?');
    expect(within(third).getAllByText('Not enough data')[0]).toHaveClass('bg-insufficient');
    expect(within(third).getAllByRole('gridcell')[3]).toHaveAccessibleDescription(
      '2 answers in scope. A rate needs at least 4 on a platform.',
    );
    // An equal weight percent gets the count of each engine, not a pooled count that would read as another rate
    const [, , , mention] = within(rowOf(table, 'Question number 1?')).getAllByRole('gridcell');
    expect(mention).toHaveAccessibleDescription(
      'ChatGPT 6 of 8 and Gemini 2 of 8 Equal weight average of ChatGPT and Gemini, each platform counting once',
    );
    expect(order(table)).toEqual(['Question number 2?', 'Question number 1?', 'Question number 3?']);
    expect(within(table).getByRole('columnheader', { name: /^Mention rate/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('sorts by a header on click, with the rows without a rate last either way, and keeps the sort in the address', async () => {
    serveRates();
    const writes: string[] = [];
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?${PLATFORM_COLUMNS}`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    const table = await grid();
    await within(table).findByText('Question number 1?');
    await user.click(within(table).getByRole('button', { name: /^Mention rate\d?$/ }));
    expect(order(table)).toEqual(['Question number 1?', 'Question number 2?', 'Question number 3?']);
    expect(new URLSearchParams(writes.at(-1)).get('sort')).toBe('mention');
    await user.click(within(table).getByRole('button', { name: 'ChatGPT mention' }));
    expect(order(table)).toEqual(['Question number 1?', 'Question number 2?', 'Question number 3?']);
    expect(new URLSearchParams(writes.at(-1)).get('sort')).toBe('-chatgpt_web_rate');
    await user.click(within(table).getByRole('button', { name: 'Gemini mention' }));
    expect(order(table)).toEqual(['Question number 2?', 'Question number 1?', 'Question number 3?']);
  });

  it('keeps the platform columns and their counts in the column chooser, off until chosen, with no metric switch', async () => {
    serveRates();
    const { user } = renderOnPrompts(promptsAs('viewer'));
    const table = await grid();
    await within(table).findByText('Question number 1?');
    // The platform columns show the mention rate: the page has no switch for another metric
    expect(screen.queryByRole('combobox', { name: 'Metric of the platform columns' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: /^ChatGPT mention/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(await screen.findByRole('checkbox', { name: 'ChatGPT mention' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'ChatGPT mentioned' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Gemini cited' })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'ChatGPT mention' }));
    expect(within(table).getByRole('columnheader', { name: /^ChatGPT mention/ })).toBeInTheDocument();
    expect(cellsOf(table, 'Question number 1?').at(-1)).toBe('75% 6 of 8');
  });

  it('explains the Location column in its header tooltip', async () => {
    serveRates();
    const { user } = renderOnPrompts(promptsAs('viewer'));
    const table = await grid();
    await within(table).findByText('Question number 1?');
    await user.hover(within(table).getByRole('columnheader', { name: /^Location/ }));
    expect(await screen.findAllByText('The location the prompt is asked for')).not.toHaveLength(0);
  });

  it('words the Location and Search volume headers of the Groups tab for the prompts and keywords of a group', async () => {
    serveRates();
    const { user } = renderWithProviders(promptsAs('viewer'));
    const tree = await screen.findByRole('treegrid', { name: 'Groups' });
    await within(tree).findAllByRole('rowheader');
    await user.hover(within(tree).getByRole('columnheader', { name: /^Location/ }));
    expect(await screen.findAllByText('The location the prompts are asked for')).not.toHaveLength(0);
    await user.hover(within(tree).getByRole('columnheader', { name: /^Search volume/ }));
    expect(
      await screen.findAllByText(
        'Monthly searches of the keywords the prompts are linked to, each keyword counted once',
      ),
    ).not.toHaveLength(0);
  });

  it('keeps the Location choice in the address while the top bar names a location, so it returns with All locations', async () => {
    serveRates();
    const writes: string[] = [];
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: '?country=DE&cols=prompt,topic,country,mention',
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    const table = await grid();
    await within(table).findByText('Question number 1?');
    expect(within(table).queryByRole('columnheader', { name: /^Location/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Citation rate' }));
    await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0));
    const cols = new URLSearchParams(writes.at(-1)).get('cols')?.split(',') ?? [];
    expect(cols).toEqual(expect.arrayContaining(['prompt', 'topic', 'mention', 'citation', 'country']));
  });

  it('keeps a saved link that names the removed Trend column: the other columns it names still show', async () => {
    serveRates();
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?cols=prompt,topic,mention,trend,citation' });
    const table = await grid();
    await within(table).findByText('Question number 1?');
    const headers = within(table)
      .getAllByRole('columnheader')
      .slice(1, -1)
      .map((header) => header.textContent?.replace(/\d$/, ''));
    expect(headers).toEqual(['Prompt', 'Group', 'Mention rate', 'Citation rate']);
  });

  it('has no Location column while the top bar names a location, and no Trend column in either case', async () => {
    serveRates();
    renderOnPrompts(promptsAs('viewer'), { searchParams: '?country=DE' });
    const table = await grid();
    await within(table).findByText('Question number 1?');
    const headers = within(table)
      .getAllByRole('columnheader')
      .slice(1, -1)
      .map((header) => header.textContent?.replace(/\d$/, ''));
    expect(headers).toEqual([
      'Prompt',
      'Group',
      'Intent',
      'Search volume',
      'Mention position',
      'Mention rate',
      'Citation rate',
      'Recommendation rate',
      'Share of voice',
      'Sentiment',
      'Brands',
      'Google AI Overview',
    ]);
  });

  it('shows the columns of the Groups tab in the preview order, and opens on the highest Mention rate', async () => {
    serveRates();
    const writes: string[] = [];
    const { user } = renderWithProviders(promptsAs('viewer'), {
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    const tree = await screen.findByRole('treegrid', { name: 'Groups' });
    await within(tree).findByText('SEO');
    const headers = within(tree)
      .getAllByRole('columnheader')
      // The first header holds the checkbox that selects every row, the last is the menus' column
      .slice(1, -1)
      .map((header) => header.textContent);
    // PR-TOPICS-20: no Prompts, Trend, Intent, Cited links or Screenshot; Top platform and the counts wait in the chooser
    expect(headers).toEqual([
      'Group',
      'Location',
      'Search volume',
      'Mention position',
      'Mention rate',
      'Citation rate',
      'Recommendation rate',
      'Share of voice',
      'Sentiment',
      'Brands',
    ]);
    // Each prompt counts once in a group's rate; the cells follow the headers, the name being the row's header
    const at = (header: string): number => headers.indexOf(header) - 1;
    expect(cellsOf(tree, 'SEO')[at('Mention rate')]).toBe('53%');
    expect(cellsOf(tree, 'SEO')[at('Citation rate')]).toBe('47%');
    expect(cellsOf(tree, 'Paid search')[at('Mention rate')]).toBe('Not enough data');
    expect(order(tree)).toEqual(['SEO', 'Paid search']);
    await user.click(within(tree).getByRole('button', { name: 'Group' }));
    expect(order(tree)).toEqual(['Paid search', 'SEO']);
    expect(new URLSearchParams(writes.at(-1)).get('sort')).toBe('topic');
  });

  describe('on three groups of other rates', () => {
    /** Alpha: ChatGPT 75%, Gemini 50%. Beta: ChatGPT 25%, Gemini 75%. Gamma: too few answers on either engine. */
    const serveTopics = (): void => {
      serveRates();
      const topicOf = (index: number, name: string, chatgpt: Counts, gemini: Counts): object => ({
        term_id: idOf(3, index),
        name,
        prompt_count: 1,
        engines: [topicCells('chatgpt_web', [chatgpt]), topicCells('gemini_web', [gemini])],
      });
      serveVocabulary(['Alpha', 'Beta', 'Gamma'].map((name, index) => treeNode(idOf(3, index + 1), name, null, [])));
      server.use(
        http.get(SUMMARY_PATH, () =>
          HttpResponse.json({
            data: {
              ...EMPTY_SUMMARY.data,
              engine_codes: ['chatgpt_web', 'gemini_web'],
              prompts: [],
              topics: [
                topicOf(1, 'Alpha', counted(8, 6), counted(8, 4)),
                topicOf(2, 'Beta', counted(8, 2), counted(8, 6)),
                topicOf(3, 'Gamma', counted(2, 1), counted(2, 2)),
              ],
            },
          }),
        ),
      );
    };
    const topicNames = (tree: HTMLElement): string[] => order(tree);

    it('puts a group whose rates are too few last on Mention rate in both directions', async () => {
      serveTopics();
      const { user } = renderWithProviders(promptsAs('viewer'));
      const tree = await screen.findByRole('treegrid', { name: 'Groups' });
      await within(tree).findByText('Alpha');
      const mention = (name: string): string | null =>
        within(rowOf(tree, name))
          .getAllByRole('gridcell')
          .find((cell) => /Not enough data$|%$/.test(cell.textContent ?? ''))?.textContent ?? null;
      expect(mention('Gamma')).toBe('Not enough data');
      expect(topicNames(tree)).toEqual(['Alpha', 'Beta', 'Gamma']);
      await user.click(within(tree).getByRole('button', { name: 'Mention rate' }));
      expect(topicNames(tree)).toEqual(['Beta', 'Alpha', 'Gamma']);
    });

    it('ignores a sort id of the Prompts tab, such as the group column, and opens on the Mention rate order', async () => {
      serveTopics();
      renderWithProviders(promptsAs('viewer'), { searchParams: '?sort=-topic' });
      const tree = await screen.findByRole('treegrid', { name: 'Groups' });
      await within(tree).findByText('Alpha');
      // The Group column sorts here: its own id is valid, so the sort names it and descending puts Gamma first
      expect(topicNames(tree)).toEqual(['Gamma', 'Beta', 'Alpha']);
    });

    it('falls back to the Mention rate order when the sort names a column the table does not show', async () => {
      serveTopics();
      renderWithProviders(promptsAs('viewer'), { searchParams: '?sort=-top_engine' });
      const tree = await screen.findByRole('treegrid', { name: 'Groups' });
      await within(tree).findByText('Alpha');
      // Top platform waits in the chooser: its sort falls back to the Mention rate, highest first
      expect(within(tree).getByRole('columnheader', { name: /^Mention rate/ })).toHaveAttribute(
        'aria-sort',
        'descending',
      );
      expect(topicNames(tree)).toEqual(['Alpha', 'Beta', 'Gamma']);
    });
  });
});

describe('Prompts: the compact header and the location in the top bar', () => {
  const treegrid = (): Promise<HTMLElement> => screen.findByRole('treegrid', { name: 'Groups' });
  const topicNames = async (): Promise<string[]> =>
    (await within(await treegrid()).findAllByRole('rowheader')).map(
      (cell) => cell.getAttribute('aria-label') ?? cell.textContent ?? '',
    );
  const countryControl = (name = 'Location: All locations'): Promise<HTMLElement> =>
    screen.findByRole('combobox', { name });
  /** One prompt with an answer read at `observed`, on the ChatGPT engine. */
  const serveObserved = (observed: string | null): void =>
    server.use(
      http.get(SUMMARY_PATH, () =>
        HttpResponse.json({
          data: {
            ...EMPTY_SUMMARY.data,
            prompts: [
              {
                prompt_id: idOf(1, 1),
                text: 'Question number 1?',
                is_branded: false,
                topic_term_ids: [],
                last_observed_at: observed,
                last_valid_at: observed,
                engines: [promptCells('chatgpt_web', NO_COUNTS)],
              },
            ],
          },
        }),
      ),
    );

  it('puts the location in the top bar beside the date range, with all locations and the locations of the prompts', async () => {
    const { user } = renderWithProviders(withTopBar(promptsAs('viewer')));
    await treegrid();
    expect(await countryControl()).toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: /^Location:/ })).toHaveLength(1);
    expect(await rangeTrigger()).toBeInTheDocument();
    await user.click(await countryControl());
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'All locations',
      'Germany',
      'India',
    ]);
  });

  it('narrows the strip, the groups and the prompts to the location chosen there, and asks the summary for it', async () => {
    const asked: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/ai/prompts-summary')) asked.push(url.searchParams.get('filter[country_iso]'));
    });
    const writes: string[] = [];
    const { user } = renderWithProviders(withTopBar(promptsAs('viewer')), {
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await vi.waitFor(async () =>
      expect([...(await topicNames())].sort()).toEqual(['Blog Strategy', 'Local SEO', 'Paid Search', 'Technical SEO']),
    );
    const strip = await screen.findByRole('group', { name: 'Summary of the prompts in view' });
    await vi.waitFor(() => expect(strip).not.toHaveAttribute('aria-busy'));
    expect(within(strip).getAllByRole('definition')[0]).not.toHaveTextContent(/^1$/);
    await user.click(await countryControl());
    await user.click(await screen.findByRole('option', { name: 'India' }));
    // The Hindi prompt is the only one in India, and it is given SEO: the summary has no row below it, so SEO is the group
    await vi.waitFor(async () => expect(await topicNames()).toEqual(['SEO']));
    await vi.waitFor(() => expect(within(strip).getAllByRole('definition')[0]).toHaveTextContent(/^1$/));
    expect(new URLSearchParams(writes.at(-1)).get('country')).toBe('IN');
    expect(asked).toContain('IN');
    expect(await countryControl('Location: India')).toBeInTheDocument();
    // The Prompts tab keeps to the same country
    await user.click(screen.getByRole('radio', { name: 'Prompts' }));
    await vi.waitFor(async () => expect(within(await grid()).getAllByRole('row')).toHaveLength(2));
    // All countries clears the key from the address
    await user.click(await countryControl('Location: India'));
    await user.click(await screen.findByRole('option', { name: 'All locations' }));
    await vi.waitFor(() => expect(new URLSearchParams(writes.at(-1)).has('country')).toBe(false));
    server.events.removeAllListeners();
  });

  it('keeps the location of a link that the prompts do not have, so the person can leave it for all locations', async () => {
    renderWithProviders(withTopBar(promptsAs('viewer')), { searchParams: '?country=ZZ' });
    expect(await countryControl('Location: ZZ')).toBeInTheDocument();
  });

  it('names a location that matches nothing in the empty state, and Clear filters leaves it for all locations', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'), { searchParams: '?country=ZZ' });
    const heading = await screen.findByRole('heading', { name: NO_MATCH_TITLE });
    const empty = heading.parentElement as HTMLElement;
    expect(within(empty).getByText('Location: ZZ')).toBeInTheDocument();
    await user.click(within(empty).getByRole('button', { name: 'Clear filters' }));
    expect(await topicNames()).toContain('Technical SEO');
    expect(screen.queryByRole('heading', { name: NO_MATCH_TITLE })).toBeNull();
  });

  it('is a label, not a choice, when every prompt is in one location and all of them are shown', async () => {
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([promptOf(1), promptOf(2)], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderWithProviders(withTopBar(promptsAs('viewer')));
    await screen.findByRole('radiogroup', { name: 'Groups and prompts' });
    expect(screen.queryByRole('combobox', { name: /^Location:/ })).toBeNull();
    expect(screen.getByText('Location: All locations')).toBeInTheDocument();
  });

  it('has no Location chip: the filter bar offers the group, the platform and the branded prompts', async () => {
    const { user } = renderWithProviders(promptsAs('viewer'), { searchParams: '?country=IN' });
    await treegrid();
    expect(within(screen.getByRole('group', { name: 'Filters' })).queryByText(/^Location/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add a filter' }));
    // The Group header of the table is a sort button of the same name: the menu is the one asked
    const fields = (
      await screen.findAllByRole('button', { name: /^(Group|Location|Platform|Branded prompts)$/ })
    ).filter((field) => field.closest('[role="treegrid"]') === null);
    expect(fields.map((field) => field.textContent)).toEqual(['Group', 'Platform', 'Branded prompts']);
  });

  it('has no row of chips under the toolbar until a filter is set, and the Filter button is in the toolbar', async () => {
    const first = renderWithProviders(promptsAs('viewer'));
    await treegrid();
    const bar = screen.getByRole('group', { name: 'Filters' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Filter']);
    first.unmount();
    renderWithProviders(promptsAs('viewer'), { searchParams: '?engine=gemini_web' });
    await treegrid();
    expect(
      within(screen.getByRole('group', { name: 'Filters' })).getByRole('button', {
        name: /^Platform: .*\. Edit filter$/,
      }),
    ).toBeInTheDocument();
  });

  it('says when the answers were last read, from the newest of the summary, with the window in its tooltip', async () => {
    serveObserved('2026-11-12T10:00:00Z');
    const { user } = renderWithProviders(promptsAs('viewer'));
    const updated = await screen.findByText('Updated 2h ago');
    expect(updated).toBeVisible();
    await user.hover(updated);
    expect(
      await screen.findByText('Answers from Oct 16 to Nov 12, 2026', { selector: '[data-slot="tooltip"] span' }),
    ).toBeInTheDocument();
  });

  it('leaves the Updated text out when no answer has been read', async () => {
    serveObserved(null);
    renderWithProviders(promptsAs('viewer'));
    await treegrid();
    expect(screen.queryByText(/^Updated /)).toBeNull();
  });

  it('has a More actions menu with Copy link, which copies the address and says so', async () => {
    serveObserved('2026-11-12T10:00:00Z');
    const { user } = renderWithProviders(promptsAs('viewer'), { searchParams: '?tab=prompts&country=DE' });
    await grid();
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    // The menu keeps the facts the toolbar leaves out on a narrow window
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Updated 2h ago')).toBeInTheDocument();
    expect(within(menu).getByText('Answers from Oct 16 to Nov 12, 2026')).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: 'Copy link' }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(window.location.href));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('gives an editor Add prompts as the primary action after the menu, whose label a narrow window hides but keeps', async () => {
    renderWithProviders(promptsAs('editor'));
    await treegrid();
    const add = await screen.findByRole('button', { name: 'Add prompts' });
    expect(add).toHaveTextContent('Add prompts');
    expect(within(add).getByText('Add prompts')).toHaveClass('sr-only', 'sm:not-sr-only');
    const more = screen.getByRole('button', { name: 'More actions' });
    expect(more.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the date range of the top bar as 28d below 640 px, with its dates in the name', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderWithProviders(withTopBar(promptsAs('viewer')));
    const trigger = await rangeTrigger();
    expect(trigger).toHaveTextContent('28d');
    expect(trigger).toHaveAccessibleName(`${RANGE_NAME} Last 28 days (28d), Oct 16 to Nov 12, 2026`);
  });

  it('ends a long group badge in an ellipsis inside its cell, with the whole name in the cell tooltip and no native title', async () => {
    const long = 'A group with a very long name that does not fit its column';
    server.use(
      http.get(LIST_PATH, () =>
        HttpResponse.json(
          pageOf(
            [
              {
                ...promptOf(1),
                terms: [{ term_id: idOf(3, 1), name: long, path: 'long', vocabulary_kind: 'topic' }],
              },
            ],
            null,
          ),
        ),
      ),
    );
    renderOnPrompts(promptsAs('viewer'));
    const badge = await within(await grid()).findByText(long);
    expect(badge).toHaveClass('truncate', 'min-w-0');
    expect(badge).toHaveAttribute('data-truncate');
    expect(badge).not.toHaveAttribute('title');
    // The cell is the keyboard's stop, and its tooltip holds the whole name
    expect(badge.closest('[role="gridcell"]')).toHaveAccessibleDescription(long);
  });

  it('closes an open prompt drawer when a new location leaves the prompt out', async () => {
    const german = promptOf(1);
    const austrian = { ...promptOf(2), country_iso: 'AT' };
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([german, austrian], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    const { user } = renderOnPrompts(withTopBar(promptsAs('viewer')), {
      searchParams: `?inspect=${encodeURIComponent(`prompt:${german.prompt_id}`)}`,
    });
    await screen.findByRole('complementary');
    await user.click(await countryControl());
    await user.click(await screen.findByRole('option', { name: 'AT' }));
    await vi.waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
  });

  it('opens a prompt drawer that a link names though the scope holds no such prompt, until the scope changes', async () => {
    const german = promptOf(1);
    const austrian = { ...promptOf(2), country_iso: 'AT' };
    server.use(
      http.get(LIST_PATH, () => HttpResponse.json(pageOf([german, austrian], null))),
      http.get(SUMMARY_PATH, () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderOnPrompts(withTopBar(promptsAs('viewer')), {
      searchParams: `?country=AT&inspect=${encodeURIComponent(`prompt:${german.prompt_id}`)}`,
    });
    await screen.findByRole('complementary');
    await settle();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  });

  it('passes the accessibility checks with the header, the switch and the top bar', async () => {
    serveObserved('2026-11-12T10:00:00Z');
    const { container } = renderWithProviders(withTopBar(promptsAs('editor')));
    await treegrid();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Prompts: the Platform select and the controls row', () => {
  const platform = (): Promise<HTMLElement> => screen.findByRole('combobox', { name: /^Platform: / });
  const lastEngine = (writes: string[]): string | null => new URLSearchParams(writes.at(-1)).get('engine');

  it('opens on All platforms and No comparison, the selects first in the row, then the filters', async () => {
    renderOnPrompts(promptsAs('viewer'));
    expect(await platform()).toHaveTextContent('All platforms');
    expect(screen.getByRole('combobox', { name: 'Compare with' })).toHaveTextContent('No comparison');
    const [selects] = [document.querySelector('[data-slot="prompts-controls"]')];
    if (selects === null) throw new Error('The controls row is missing');
    const order = [
      screen.getByRole('combobox', { name: /^Platform: / }),
      screen.getByRole('combobox', { name: 'Compare with' }),
      screen.getByRole('button', { name: 'Add a filter' }),
    ];
    for (let index = 1; index < order.length; index += 1) {
      const previous = order[index - 1] as HTMLElement;
      expect(
        previous.compareDocumentPosition(order[index] as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('offers All platforms and each platform that is on, Google AI Overview among them, with its mark, and nothing named Engine', async () => {
    const { user } = renderOnPrompts(promptsAs('viewer'));
    await user.click(await platform());
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'All platforms',
      'ChatGPT',
      'Gemini',
      'Google AI Overview',
    ]);
    expect(options[3]).not.toHaveAttribute('aria-disabled', 'true');
    // Every platform has its mark; the choice of all has the layers glyph
    expect(options[1]?.querySelector('img')).toHaveAttribute('width', '16');
    expect(options[0]?.querySelector('img')).toBeNull();
    expect(screen.queryByText(/^Engine/)).toBeNull();
  });

  it('writes one platform as the Platform filter and draws no chip for it', async () => {
    const writes: string[] = [];
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await user.click(await platform());
    await user.click(await screen.findByRole('option', { name: 'Gemini' }));
    await vi.waitFor(() => expect(lastEngine(writes)).toBe('gemini_web'));
    expect(await platform()).toHaveTextContent('Gemini');
    // The select is the filter's control: no chip, and the filter is not offered again in "+ Filter"
    expect(screen.queryByRole('button', { name: /^Platform:/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add a filter' }));
    expect((await screen.findAllByRole('button', { name: 'Group' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Platform' })).toBeNull();
  });

  it('leaves one platform for All platforms, which takes the filter out of the address', async () => {
    const writes: string[] = [];
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: '?engine=gemini_web',
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await vi.waitFor(async () => expect(await platform()).toHaveTextContent('Gemini'));
    await user.click(await platform());
    await user.click(await screen.findByRole('option', { name: 'All platforms' }));
    await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0));
    expect(lastEngine(writes)).toBeNull();
    expect(await platform()).toHaveTextContent('All platforms');
  });

  it('takes a Platform filter that names every platform that is on for All platforms: no chip, no Reset filters, and the address drops it', async () => {
    const writes: string[] = [];
    renderOnPrompts(promptsAs('viewer'), {
      searchParams: '?engine=chatgpt_web,gemini_web,google_ai_overview',
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    await vi.waitFor(async () => expect(await platform()).toHaveTextContent('All platforms'));
    await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0));
    expect(lastEngine(writes)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Platform:/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();
  });

  it('puts the status, the update time, More actions and Add prompts at the right edge of the row', async () => {
    renderOnPrompts(promptsAs('editor'));
    const row = document.querySelector('[data-slot="prompts-controls"]');
    expect(row).not.toBeNull();
    const more = await screen.findByRole('button', { name: 'More actions' });
    const add = await screen.findByRole('button', { name: /Add prompts/ });
    expect(row?.contains(more)).toBe(true);
    expect(row?.contains(add)).toBe(true);
    expect(more.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('the drawers lie over the page', () => {
  const first = FIXTURE_PROMPTS.get(fynix.project_id)?.[0];
  // A prompt of a group the scope lists, so its header has the badge that leads to the group's drawer
  const grouped = FIXTURE_PROMPTS.get(fynix.project_id)?.find(
    (prompt) => prompt.text === 'What is the best way to manage paid search on a small budget?',
  );
  if (first === undefined || grouped === undefined) throw new Error('The fixture prompts are missing');
  const inspect = (target: string, tab?: string): string =>
    `inspect=${encodeURIComponent(target)}${tab === undefined ? '' : `&itab=${tab}`}`;

  it('keeps the control row at full width while a drawer is open', async () => {
    renderOnPrompts(promptsAs('viewer'), { searchParams: `?${inspect(`prompt:${first.prompt_id}`)}` });
    await screen.findByRole('complementary', { name: first.text });
    const row = document.querySelector<HTMLElement>('[data-slot="prompts-controls"]');
    expect(row).not.toBeNull();
    // A drawer lays over the right end of the row: nothing makes room for it
    expect(row?.parentElement?.style.marginRight).toBe('');
    expect(row?.parentElement?.getAttribute('style')).toBeNull();
  });

  it('goes from a prompt to its topic and back with a drawer open throughout', async () => {
    const writes: string[] = [];
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?${inspect(`prompt:${grouped.prompt_id}`)}`,
      onUrlUpdate: ({ queryString }) => writes.push(queryString),
    });
    const prompt = await screen.findByRole('complementary', { name: grouped.text });
    // The prompt's group badge leads to the group's drawer
    const badge = await within(prompt).findByRole('button', { name: /^Open the group / });
    const group = (badge.getAttribute('aria-label') ?? '').replace('Open the group ', '');
    await user.click(badge);
    const topic = await screen.findByRole('complementary', { name: group });
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(within(topic).getByRole('heading', { level: 2, name: group })).toHaveFocus();
    // The Prompts tab lists the group's prompts: one leads back to a prompt
    await user.click(await within(topic).findByRole('tab', { name: /^Prompts/ }));
    // The Overview's platform rows are list items too, and stay until the tab has switched
    await waitFor(() =>
      expect(within(topic).getByRole('tab', { name: /^Prompts/ })).toHaveAttribute('aria-selected', 'true'),
    );
    await waitFor(() => expect(within(topic).queryByRole('link', { name: /^ChatGPT: / })).toBeNull());
    const lead = await waitFor(() => {
      for (const item of within(topic).getAllByRole('listitem')) {
        const button = within(item).queryByRole('button');
        if (button !== null) return button;
      }
      throw new Error('The Prompts tab lists no row with a button yet');
    });
    const title = lead.textContent ?? '';
    await user.click(lead);
    const again = await screen.findByRole('complementary', { name: title });
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(within(again).getByRole('heading', { level: 2, name: title })).toHaveFocus();
    // The address named a record at every step: no write closed the drawer between the swaps
    expect(writes.length).toBeGreaterThan(1);
    for (const query of writes) expect(new URLSearchParams(query).get('inspect')).not.toBeNull();
  });

  it('steps through the prompts of the topic with ArrowDown when the prompt was opened from the topic', async () => {
    const { user } = renderOnPrompts(promptsAs('viewer'), {
      searchParams: `?${inspect(`topic:${MOCK_TERM_IDS.seo}`, 'prompts')}`,
    });
    const topic = await screen.findByRole('complementary', { name: 'SEO' });
    const items = await within(topic).findAllByRole('listitem');
    const third = within(items[2] ?? topic).getByRole('button');
    const title = third.textContent ?? '';
    await user.click(third);
    const prompt = await screen.findByRole('complementary', { name: title });
    expect(within(prompt).getByText('3 of 12')).toBeInTheDocument();
    within(prompt).getByRole('heading', { level: 2 }).focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(within(screen.getByRole('complementary')).getByText('4 of 12')).toBeInTheDocument());
  });
});
