'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Ban,
  Download,
  History,
  Link2,
  ListTree,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  Play,
  Plus,
  Power,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { parseAsString, useQueryState, useQueryStates } from 'nuqs';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useJustAdded } from './add/just-added-store';
import { useAddPrompts } from './add/use-add-prompts';
import { AiCollectionStatus } from './ai-collection-status';
import { AnswerInspector } from './answer-inspector';
import {
  ComparedModeProvider,
  ComparedWindowProvider,
  CompareSelect,
  comparedRowCount,
  DetectableEmpty,
  detectableField,
  isDetectableOnly,
  keepPromptRows,
  keepTopicRows,
  useCompare,
} from './compare';
import { PlatformSelect, withoutFullPlatformSet } from './engine-select';
import { factsRequested, indexFacts, type PromptFacts } from './facts';
import { pageEntitiesRequested } from '@/lib/prompt-facts/request';
import { groupChoices, groupsOfSummary } from './group-model';
import { asRecordActions, type PromptAction } from './prompt-action';
import { usePromptColumns, type PromptRow } from './prompt-columns';
import { PromptInspector, type PromptCounts } from './prompt-inspector';
import {
  collectTopicTerms,
  countryChoices,
  DEFAULT_PROMPT_SORT,
  hasAnswers,
  lastObservedAt,
  matchesTopics,
  NO_TOPIC,
  parseCountry,
  parseMetric,
  parseTab,
  SORT_ID,
  PROMPTS_TABS,
  topicDescendants,
  topicPrompts,
  topicOriginOf,
  topicsBelow,
  topicSummaryRow,
  topicTermsOf,
  type DateRange,
  type PromptsTab,
  type TopicOrigin,
  type TopicTab,
} from './prompt-model';
import { enginesQuery, observationQuery, summaryQuery, usePromptList, type PromptScope } from './prompt-queries';
import { PromptsControls } from './prompts-controls';
import { PromptsCountryControl } from './prompts-scope';
import { PromptsStrip } from './prompts-strip';
import { aiOverviewTotalsOf } from '@/lib/rates/ai-overview';
import { PROMPT_ACTION_ENTRIES, withActionEntries } from './seams/actions';
import { PROMPTS_TOOLBAR_ENTRIES, promptsToolbarItems } from './seams/toolbar';
import { UpdatedRunLink, useUpdatedRunHref } from './updated-run-link';
import { usePromptActions } from './use-prompt-actions';
import { TopicInspector } from './topic-inspector';
import { selectionKeyOf } from './selection-model';
import { DRAWER_ENTRY_KEYS } from './topics-by-engine/drill';
import { topicEntitiesQuery } from './topics-by-engine/topic-entities-query';
import { TopicsView } from './topics-by-engine/topics-view';
import { ownEntityIdsOf } from './columns/metric-shared';
import type { TopicMenuTarget } from './topics-table';
import { DateRangePicker } from '@/components/app/date-range/date-range-picker';
import { droppedMessageKey } from '@/components/app/date-range/range-model';
import { useDateRangeParams } from '@/components/app/date-range/use-date-range-params';
import { DataTable } from '@/components/app/data-table/data-table';
import type { TableStatus } from '@/components/app/data-table/types';
import { FilterBar } from '@/components/app/filters/filter-bar';
import { ReadOnlyFilterChips } from '@/components/app/filters/read-only-chips';
import type { FilterField, FilterValues } from '@/components/app/filters/types';
import { useUrlFilters } from '@/components/app/filters/use-url-filters';
import { InspectorLayout } from '@/components/app/inspector/inspector-layout';
import { DEFAULT_INSPECTOR_TAB, useInspector } from '@/components/app/inspector/use-inspector';
import { PageToolbar } from '@/components/app/page-toolbar';
import { PAGE_CLASS } from '@/components/app/shell/page-header';
import { TopBarPortal } from '@/components/app/shell/top-bar-slot';
import { Banner } from '@/components/app/status/banner';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, type MenuItemDef } from '@/components/ui/menu';
import type { FocusHandle } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { TextLink } from '@/components/ui/text-link';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';
import type { SummaryEntity } from '@/lib/api/types';
import { useErrorId } from '@/lib/api/use-error-id';
import { comparedWindow, isCompared } from '@/lib/compare/compare-model';
import { copyText } from '@/lib/dom/clipboard';
import { useZoneDay } from '@/lib/dom/use-zone-day';
import { isKeywordLevelEngine } from '@/lib/engines/keyword-level';
import { enumValuesOf } from '@/lib/filters/filter-values';
import { formatBusinessDate, formatInteger, formatList, formatRelative } from '@/lib/format';
import { formatInspectTarget } from '@/lib/inspector/placement';
import { useVocabularies } from '@/lib/keywords/taxonomy-reads';
import { useCountries } from '@/lib/locations/countries';
import { useCan, useMembership } from '@/lib/permissions';
import { withBrandMentionShare } from '@/lib/rates/brand-mention-share';
import type { StripPrompt } from '@/lib/rates/strip-model';
import { projectPath, promptPath } from '@/lib/routes/paths';
import { formatColumns, formatSort, parseColumns, parseSort, sameSort, type SortKey } from '@/lib/tables/table-state';

export interface PromptsProject {
  id: string;
  slug: string;
  name: string;
  /** The project's time zone: the window's days are its days. */
  timeZone: string;
  /** The project's defaults, which Add prompts starts on. */
  defaultLanguage: string | null;
  defaultCountryIso: string | null;
}

export interface PromptsScreenProps {
  workspaceId: string;
  workspaceSlug: string;
  project: PromptsProject;
}

/**
 * The URL's keys besides the filters': the tab (Groups has none), the country of the top bar and the tables'
 * state. They all stay when the tab changes, and so do the date range's own keys (`useDateRangeParams`). Each table
 * reads the sort ids it has and ignores the others (`SORT_ID` in prompt-model.ts); the columns are the Prompts
 * table's. `metric` is the Groups views' (the Prompts table's platform columns always show the mention rate).
 */
const VIEW_STATE = {
  tab: parseAsString,
  country: parseAsString,
  q: parseAsString.withDefault(''),
  sort: parseAsString,
  cols: parseAsString,
  density: parseAsString,
};

/**
 * The blocks asked of the summary: the weekly series (the Trend column of Groups, the tooltip of the Mention rate cell
 * and the History tab read it), and, where the API knows them (`factsRequested`), the facts of (and, from the mocks only, the tracked entities)
 * the Prompts columns, in the same one read. Module level, so the query's key stays the same.
 */
const SERIES: readonly ['series'] = ['series'];
const SERIES_AND_FACTS: readonly ['series', 'facts', 'ai_overview'] = ['series', 'facts', 'ai_overview'];
/** With the series, `entities` adds a cell per entity to every week of every row: only the mocks are asked for it. */
const SERIES_ENTITIES_AND_FACTS: readonly ['series', 'entities', 'facts', 'ai_overview'] = [
  'series',
  'entities',
  'facts',
  'ai_overview',
];
const NO_ENTITIES: readonly SummaryEntity[] = [];

const promptRowId = (row: PromptRow): string => row.prompt.prompt_id;
const NO_PROMPTS: ReadonlySet<string> = new Set();
const nothing = (): void => undefined;
/** The Prompts table: no density menu, no row count and no sort note in its toolbar. */
const PROMPTS_TOOLBAR_PARTS = { density: false, count: false, sortNote: false } as const;
/** The Platform filter's id: the Platform select shows its choice when it is one platform, so its chip is not drawn. */
const PLATFORM_FIELD: readonly string[] = ['engine'];
/** The id of the More actions item that copies the link. */
const COPY_LINK = 'copy-link';
/** The id of the More actions item that opens the newest AI run. */
const OPEN_RUN = 'open-run';

/**
 * AI visibility > Prompts (spec 2026-11-11 section 4.6, ADR-DS-022): the project's prompts over a window of
 * days (28 by default) and a location, both in the top bar as project-wide scope, with the rates per enabled
 * platform. The location narrows both tabs and the counts. The filter bar narrows by group and platform; branded
 * prompts are left out of the table and the counts until the Branded filter includes them
 * (16-metrics-methodology.md rule 4). A project without a platform on is sent to Settings > Platforms; until the
 * first answers arrive the page says when they come, so an empty table is not read as a failure.
 */
export function PromptsScreen(props: PromptsScreenProps): ReactNode {
  const t = useTranslations('prompts');
  const canRead = useCan('data:read');
  if (!canRead) {
    return (
      <div className={PAGE_CLASS}>
        <PageToolbar title={t('title')} />
        <EmptyState icon={Ban} title={t('noAccessTitle')} reason={t('noAccessReason')} headingLevel={2} />
      </div>
    );
  }
  return <PromptsContent {...props} />;
}

function PromptsContent({ workspaceId, workspaceSlug, project }: PromptsScreenProps): ReactNode {
  const t = useTranslations('prompts');
  const root = useTranslations();
  const common = useTranslations('common');
  const locale = useLocale();
  const canWrite = useCan('prompts:write');
  const canRun = useCan('runs:trigger');
  const { permissions } = useMembership();
  const scope = useMemo((): PromptScope => ({ workspaceId, projectId: project.id }), [workspaceId, project.id]);
  const [view, setView] = useQueryStates(VIEW_STATE, { history: 'replace' });
  const tab = parseTab(view.tab);
  // The market of the top bar: every country unless the address names one
  const country = parseCountry(view.country);
  // The period before: on unless the address says `cmp=off` (D-03). Scope like the country, so Clear filters leaves it
  const { compare, kind: compareKind, mode: compareMode, setCompare } = useCompare();
  // The range of every query of the page, from the picker's keys (`win`, `from`, `to`; `window` of older links).
  // `today` is a day of the project's zone, the one place the clock is read; it turns at that zone's midnight
  const today = useZoneDay(project.timeZone);
  const picked = useDateRangeParams({ today, legacyWindowKey: 'window' });
  const range = useMemo((): DateRange => ({ from: picked.range.from, to: picked.range.to }), [picked.range]);

  const engines = useQuery(enginesQuery(scope));
  const enginesErrorId = useErrorId(engines.error);
  const enabled = useMemo(() => (engines.data?.data ?? []).filter((engine) => engine.is_enabled), [engines.data]);
  // The platforms a prompt is asked on: Google AI Overview is read from the checks of linked keywords, so Run now, Add prompts and the
  // inspector's answer views leave it out
  const askable = useMemo(() => enabled.filter((engine) => !isKeywordLevelEngine(engine.engine)), [enabled]);
  const { countries } = useCountries();
  const countryName = useMemo(
    () => new Map(countries.map((country) => [country.country_iso, country.name])),
    [countries],
  );
  const list = usePromptList(scope);
  const listErrorId = useErrorId(list.error);

  // The options are the topics and countries the prompts carry: a value from a link waits until every page is in
  const optionsPending = list.loading || list.fetching || list.hasMore || list.error !== null;
  const topicTerms = useMemo(() => collectTopicTerms(list.rows), [list.rows]);
  // Where a topic sits comes from the topic vocabularies' trees, not from the prompts: the summary has a row for
  // every topic above one a prompt is given too. Until the trees are read (or when they fail) a topic stands alone
  const vocabularies = useVocabularies(scope);
  const topicTree = useMemo(
    () => vocabularies.loaded.filter((entry) => entry.vocabulary.kind === 'topic').flatMap((entry) => entry.terms),
    [vocabularies.loaded],
  );
  const topicPaths = useMemo(() => new Map(topicTree.map((term) => [term.termId, term.path])), [topicTree]);
  const topicsUnknown = vocabularies.pending || vocabularies.error;
  // Branded prompts are in the counts only when the filter includes them; read from the address, as the filter reads it,
  // because the group choices below come from the summary, which this decides (the filter field is built from them)
  const [brandedParam] = useQueryState('branded', parseAsString);
  // `only` keeps the branded prompts alone: they are counted too, so it includes them, and the API's `branded_only` wins
  const brandedOnly = brandedParam === 'only';
  const includeBranded = brandedParam === 'include' || brandedOnly;
  // The table stays on the last counts while a new window, or the Branded filter, is read. The weekly series comes
  // with them in the one read, which the strip and the drawers use too, whatever the comparison: the Trend column of
  // the Groups tab, the line in the Mention rate cell while comparing and the prompt's History tab read it. A failed
  // series cannot be told from a failed summary, and a summary without series (an older API) leaves the line out
  const summary = useQuery({
    ...summaryQuery(scope, range, includeBranded, {
      ...(country === null ? {} : { country }),
      brandedOnly,
      include: !factsRequested() ? SERIES : pageEntitiesRequested() ? SERIES_ENTITIES_AND_FACTS : SERIES_AND_FACTS,
      compare,
      compareKind,
    }),
    enabled: enabled.length > 0,
    placeholderData: keepPreviousData,
  });
  // Share of voice is a count of brand mentions (D17): the topic rows with their entity cells (the read the Groups tab and
  // its drawer ask for too, so one request) give the counts of the topic rows; the page's own read carries none
  // Asked on the Groups views whatever their metric: the group rows always show a Share of voice column that reads it
  // The Prompts tab asks only while the metric is Share of voice (the drawer reads it): its rows carry no counts
  const [metricParam] = useQueryState('metric', parseAsString);
  const brandCounts = useQuery({
    ...topicEntitiesQuery({ scope, range, includeBranded, brandedOnly, country }),
    enabled: enabled.length > 0 && (tab !== 'prompts' || parseMetric(metricParam) === 'sov'),
    placeholderData: keepPreviousData,
  });
  const summaryPage = summary.data?.data;
  const countsPage = brandCounts.data?.data;
  const summaryData = useMemo(
    () => (summaryPage === undefined ? undefined : withBrandMentionShare(summaryPage, countsPage)),
    [summaryPage, countsPage],
  );
  // The rows held while the read for a new choice loads were compared with the old one: the words keep saying so
  const [shownMode, setShownMode] = useState(compareMode);
  if (!summary.isPlaceholderData && shownMode !== compareMode) setShownMode(compareMode);
  // The groups of the scope, as the Groups tab lists them: a topic with a prompt and none with a prompt below it. The
  // vocabulary's other terms (an SEO group no prompt is in, a parent that has groups below it) are not groups here
  // The groups the filter holds, read from the address like the Branded filter: the options are built from them
  const [topicParam] = useQueryState('topic', parseAsString);
  const chosenGroups = useMemo(
    () => (topicParam === null ? [] : topicParam.split(',').map((id) => id.trim())),
    [topicParam],
  );
  const carriedGroups = useMemo(
    (): ReadonlyMap<string, string> => new Map([...topicTerms].map(([id, term]) => [id, term.name])),
    [topicTerms],
  );
  const groupOptions = useMemo(
    () => groupChoices(summaryData?.topics ?? [], topicTree, topicPaths, chosenGroups, carriedGroups),
    [summaryData, topicTree, topicPaths, chosenGroups, carriedGroups],
  );
  const fields = useMemo((): FilterField[] => {
    return [
      {
        id: 'topic',
        kind: 'enum',
        label: t('filters.topic'),
        multi: true,
        // The groups are known when the summary, the trees and every page of the prompts are in (a chosen group that
        // has no prompt in this scope is found among them); a value from a link is kept until then
        optionsLoading: summaryData === undefined || topicsUnknown || optionsPending,
        options: groupOptions.map((group) => ({ value: group.key, label: group.label, count: group.promptCount })),
      },
      {
        id: 'engine',
        kind: 'enum',
        label: t('filters.engine'),
        multi: true,
        // A failed read leaves the options unknown too: the link's engine is kept until they arrive
        optionsLoading: engines.data === undefined,
        options: enabled.map((engine) => ({ value: engine.engine.engine_code, label: engine.engine.label })),
      },
      {
        id: 'branded',
        kind: 'enum',
        label: t('filters.branded'),
        multi: false,
        options: [
          { value: 'include', label: t('filters.brandedInclude') },
          { value: 'only', label: t('filters.brandedOnly') },
        ],
      },
      detectableField({ field: t('compare.detectable.field'), option: t('compare.detectable.option') }),
    ];
  }, [t, summaryData, topicsUnknown, optionsPending, groupOptions, enabled, engines.data]);
  // A filter of a shared link that does not read is left out, and the person is told (13 section 5)
  const [urlValues, setUrlValues] = useUrlFilters(fields, {
    onDropped: (dropped) =>
      toast({
        type: 'info',
        title: t('droppedFilters.title', { count: dropped.length }),
        description: t('droppedFilters.description', {
          fields: formatList(
            dropped.map((field) => field.label),
            locale,
          ),
        }),
      }),
  });
  // A Platform filter that names every platform that is on is All platforms: it has no chip, and the address drops it
  const enabledCodes = useMemo(() => enabled.map((engine) => engine.engine.engine_code), [enabled]);
  const values = useMemo(() => withoutFullPlatformSet(urlValues, enabledCodes), [urlValues, enabledCodes]);
  const setValues = useCallback(
    (next: FilterValues): void => void setUrlValues(withoutFullPlatformSet(next, enabledCodes)),
    [setUrlValues, enabledCodes],
  );
  useEffect(() => {
    if (values !== urlValues) void setUrlValues(values);
  }, [values, urlValues, setUrlValues]);
  // The country is scope, not a filter: the bar's chips and Clear filters leave it, an empty state names it and leaves it
  // together with the filters
  const nameOfCountry = useCallback((iso: string): string => countryName.get(iso) ?? iso, [countryName]);
  const filtered = Object.keys(values).length > 0;
  const countryIsos = useMemo(() => countryChoices(list.rows, country), [list.rows, country]);
  const emptyFields = useMemo(
    (): FilterField[] => [
      ...fields,
      {
        id: 'country',
        kind: 'enum',
        label: t('filters.country'),
        multi: false,
        options: countryIsos.map((iso) => ({ value: iso, label: nameOfCountry(iso) })),
      },
    ],
    [fields, t, countryIsos, nameOfCountry],
  );
  const emptyValues = useMemo(
    (): FilterValues => (country === null ? values : { ...values, country: { kind: 'enum', values: [country] } }),
    [values, country],
  );
  // The topic, country and Detectable changes only narrow the rows; the engine only picks columns, and Branded adds rows
  const detectableOnly = isDetectableOnly(values);
  const narrowed = values.topic !== undefined || country !== null || detectableOnly;
  const clearFilters = useCallback(() => {
    setValues({});
    void setView({ country: null });
  }, [setValues, setView]);
  // Only the platforms the Platform filter names, else every platform that is on
  const chosenPlatforms = useMemo(() => enumValuesOf(values.engine), [values.engine]);
  const shown = useMemo(
    () =>
      chosenPlatforms.length === 0
        ? enabled
        : enabled.filter((engine) => chosenPlatforms.includes(engine.engine.engine_code)),
    [enabled, chosenPlatforms],
  );
  // The Platform select is the filter's own control: one platform needs no chip, while a set of two or more keeps it
  // The group views and the group drawer count answers, which Google AI Overview has none of
  const shownAnswered = useMemo(() => shown.filter((engine) => !isKeywordLevelEngine(engine.engine)), [shown]);
  const platformChipHidden = chosenPlatforms.length > 0 && shown.length === 1;
  const setPlatforms = (codes: readonly string[]): void =>
    setValues(
      codes.length === 0
        ? Object.fromEntries(Object.entries(values).filter(([id]) => id !== 'engine'))
        : { ...values, engine: { kind: 'enum', values: codes } },
    );

  const codes = useMemo(() => shown.map((engine) => engine.engine.engine_code), [shown]);
  // Counts held from a read made without the comparison carry no `previous`: while the new read is on its way the chip
  // waits for it, so it does not empty the table for a moment. A read that failed has no counts to judge by either:
  // the rows stay and the banner says so, rather than the chip claiming there is nothing to compare
  const detectableHeld = detectableOnly && compare && !isCompared(summaryData) && summary.isFetching;
  const readFailed = summary.isError && summaryData === undefined;
  const detectableIds = useMemo(
    (): ReadonlySet<string> | null =>
      detectableOnly && !detectableHeld && !readFailed
        ? new Set(keepPromptRows(summaryData?.prompts ?? [], codes, compare).map((row) => row.prompt_id))
        : null,
    [detectableOnly, detectableHeld, readFailed, summaryData, codes, compare],
  );
  const summaryById = useMemo(
    () => new Map((summary.data?.data.prompts ?? []).map((row) => [row.prompt_id, row])),
    [summary.data],
  );
  // Counts kept from another window or branded choice are not this one's: a prompt without a row in them is unknown
  const countsLoaded = summary.data !== undefined && !summary.isPlaceholderData;
  const topicIds = useMemo(() => enumValuesOf(values.topic), [values.topic]);
  const descendants = useMemo(
    () => topicDescendants(topicTree, [...topicTerms.keys(), ...topicIds]),
    [topicTree, topicTerms, topicIds],
  );
  // The chosen topics and every topic below them: what both tabs keep
  const kept = useMemo(() => topicsBelow(topicIds, descendants), [topicIds, descendants]);
  // Branded prompts stay out of the table and the counts until included (16-metrics-methodology.md rule 4)
  const rows = useMemo((): PromptRow[] => {
    return list.rows
      .filter(
        (prompt) =>
          (includeBranded || !prompt.is_branded) &&
          (!brandedOnly || prompt.is_branded) &&
          (topicIds.length === 0 || matchesTopics(prompt, kept)) &&
          (country === null || prompt.country_iso === country) &&
          (detectableIds === null || detectableIds.has(prompt.prompt_id)),
      )
      .map((prompt) => {
        // Where a topic sits comes from the tree; until it is read the name is all there is
        const topicList = topicTermsOf(prompt).map((term) => ({
          name: term.name,
          path: topicPaths.get(term.term_id) ?? term.name,
        }));
        return {
          prompt,
          summary: summaryById.get(prompt.prompt_id),
          countsLoaded,
          topics:
            topicList.length === 0
              ? null
              : formatList(
                  topicList.map((topic) => topic.name),
                  locale,
                ),
          topicList,
          country: prompt.country_iso === null ? null : (countryName.get(prompt.country_iso) ?? prompt.country_iso),
        };
      });
  }, [
    list.rows,
    includeBranded,
    brandedOnly,
    topicIds,
    kept,
    country,
    detectableIds,
    summaryById,
    countsLoaded,
    countryName,
    topicPaths,
    locale,
  ]);
  // The Groups views keep the groups whose topic row changed by more than normal variation. A group is told from the whole
  // summary (a parent whose groups did not change must not become a group of all their prompts), so only the keys narrow
  const detectableGroups = useMemo(
    (): ReadonlySet<string> | null =>
      summaryData === undefined || detectableIds === null
        ? null
        : new Set(
            keepTopicRows(summaryData.topics, codes, compare).flatMap((row) =>
              row.term_id === null ? [] : [row.term_id],
            ),
          ),
    [summaryData, detectableIds, codes, compare],
  );

  // The prompts chosen, by id: kept through sorting, searching and opening topics, and dropped for good when the rows
  // asked for change (the project, the tab, the topic filter, the country, the Branded filter), as Rankings drops its
  // choice when its filters change. Prompts that left the rows (archived, or off a new page) are not chosen any more
  const selectionKey = selectionKeyOf({ projectId: project.id, tab, country, topicIds, includeBranded, brandedOnly });
  const [selection, setSelection] = useState<{ key: string; ids: ReadonlySet<string> }>({
    key: selectionKey,
    ids: NO_PROMPTS,
  });
  if (selection.key !== selectionKey) setSelection({ key: selectionKey, ids: NO_PROMPTS });
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.prompt.prompt_id, row])), [rows]);
  const chosen = useMemo(
    (): ReadonlySet<string> =>
      selection.key === selectionKey ? new Set([...selection.ids].filter((id) => rowsById.has(id))) : NO_PROMPTS,
    [selection, selectionKey, rowsById],
  );
  const setChosen = useCallback(
    (ids: ReadonlySet<string>): void => setSelection({ key: selectionKey, ids }),
    [selectionKey],
  );
  const actions = usePromptActions({
    scope,
    rowsById,
    engines: askable,
    shown,
    range,
    // Only the prompts an action changed leave the choice: the rest of it stays, a row's own action included
    onDone: (done) =>
      setSelection((current) => {
        if (current.key !== selectionKey) return current;
        const changed = new Set(done);
        return { key: current.key, ids: new Set([...current.ids].filter((id) => !changed.has(id))) };
      }),
  });
  // In the order of the list, as the table shows them
  const bulkActions: readonly PromptAction[] = actions.bar(
    [...rowsById.keys()].filter((promptId) => chosen.has(promptId)),
    // On the Groups tab the prompts chosen are those of groups, and their file says so
    tab === 'topics' ? 'groups' : 'prompts',
  );

  // The strip reads the prompts in scope (a search is no filter, so it does not narrow it, ADR-DS-022 decision 6)
  const stripPrompts = useMemo(
    (): StripPrompt[] =>
      rows.map((row) => ({
        topic_term_ids: row.summary?.topic_term_ids ?? topicTermsOf(row.prompt).map((term) => term.term_id),
        engines: row.summary?.engines ?? [],
        ...(row.summary?.ai_overview === undefined ? {} : { ai_overview: row.summary.ai_overview }),
      })),
    [rows],
  );
  // The groups the Groups tab lists (the same rule and the same filters), so the strip and the tab count alike. Without
  // the topic trees (still being read, or failed) a group cannot be told from the topic above it
  const groupsInScope = useMemo(
    () =>
      summaryData === undefined || topicsUnknown
        ? null
        : groupsOfSummary({
            summary: summaryData,
            tree: topicTree,
            descendants,
            kept,
            filtering: topicIds.length > 0,
            codes,
            only: detectableGroups,
          }),
    [summaryData, topicsUnknown, topicTree, descendants, kept, topicIds, codes, detectableGroups],
  );
  const stripGroups = groupsInScope === null ? null : groupsInScope.length;

  // The facts of the columns that later packages build, from the one summary read (never a request for a row); absent
  // while the API does not send them, which those columns say as not collected yet
  const facts = useMemo(
    (): PromptFacts | undefined =>
      summaryData === undefined || !factsRequested() ? undefined : indexFacts(summaryData, true),
    [summaryData],
  );
  const { columns, sortFields, searchText, rowName } = usePromptColumns(shown, 'mention', comparedWindow(summaryData), {
    // The location of the top bar already says which, so a Location column repeats it on every row
    showLocation: country === null,
    facts,
    project: scope,
    timeZone: project.timeZone,
    canCapture: canRun,
  });
  const columnIds = useMemo(() => new Set(columns.map((column) => column.id)), [columns]);
  const visible = useMemo(() => parseColumns(view.cols, columnIds, ['prompt']), [view.cols, columnIds]);
  const sort = useMemo((): readonly SortKey[] => {
    const parsed = parseSort(view.sort, sortFields);
    return parsed.length === 0 ? DEFAULT_PROMPT_SORT : parsed;
  }, [view.sort, sortFields]);
  // The address follows the sort the table applies: a sort on a column that is not shown (turned off in the chooser, left
  // out by a link or by Reset) is dropped from it, and the table orders by Mention rate meanwhile (`sortFallback`)
  const shownIds = useMemo(
    () => visible ?? columns.filter((column) => column.defaultVisible !== false).map((column) => column.id),
    [visible, columns],
  );
  const staleSort = view.sort !== null && sort.some((key) => !shownIds.includes(key.id));
  // Only on the Prompts tab: the Groups tab reads the same `sort` with its own columns
  const dataLoaded = summaryData !== undefined && tab !== 'topics';
  useEffect(() => {
    if (staleSort && dataLoaded) void setView({ sort: null });
  }, [staleSort, dataLoaded, setView]);
  // The Location column is not there while the top bar names a location, so the chooser cannot say whether it is on: its
  // choice is kept in the address as it was (on by default), and applies again when the top bar is back on All locations
  const keepLocationChoice = (next: readonly string[]): readonly string[] => {
    const wasOn = view.cols === null || view.cols.split(',').includes(SORT_ID.country);
    return country !== null && wasOn && !next.includes(SORT_ID.country) ? [...next, SORT_ID.country] : next;
  };
  // The location of each prompt by id, for a group's Location cell: the names of the prompts it holds
  const promptLocations = useMemo(
    (): ReadonlyMap<string, string | null> => new Map(rows.map((row) => [row.prompt.prompt_id, row.country])),
    [rows],
  );

  // The inspector: a prompt opened from either tab, stepping in the order of the table on screen
  // The topic drawer's engine filter (`?eng=`) belongs to its entry: Close after a drill-down goes back and drops it
  const inspector = useInspector({ entryKeys: DRAWER_ENTRY_KEYS });
  const openPrompt = inspector.target?.type === 'prompt' ? inspector.target.id : null;
  // An answer opens from a prompt's answers and takes the inspector's place until it goes back to the prompt
  const openAnswer = inspector.target?.type === 'answer' ? inspector.target.id : null;
  // The time of the row the answer was opened from, which the API finds the answer's month by; a link has none
  const [answerRow, setAnswerRow] = useState<{ id: string; observedAt: string; promptId: string | null } | null>(null);
  const answerHint = answerRow?.id === openAnswer ? answerRow.observedAt : undefined;
  // The viewer reads the same answer: the prompt it belongs to stays marked in the tables while it is open
  const answerRead = useQuery({
    ...observationQuery(scope, openAnswer ?? '', answerHint),
    enabled: openAnswer !== null,
  });
  const selectedPrompt =
    openPrompt ??
    (openAnswer === null
      ? null
      : (answerRead.data?.data.subject.prompt_id ?? (answerRow?.id === openAnswer ? answerRow.promptId : null)));
  // The topic drawer, and the topic a prompt was opened from the drawer of: its prompts are the list J and K step
  // through and its badge leads back to the tab it left (ADR-DS-022 decision 8). A link has none, like any list it lacks
  const openTopic = inspector.target?.type === 'topic' ? inspector.target.id : null;
  const topicTab = inspector.tab;
  const [promptFrom, setPromptFrom] = useState<TopicOrigin | null>(null);
  const originKey = promptFrom?.key ?? null;
  const originOrder = useMemo(
    () =>
      originKey === null
        ? null
        : (topicPrompts(summary.data?.data, originKey, descendants, codes)?.map((prompt) => prompt.prompt_id) ?? null),
    [originKey, summary.data, descendants, codes],
  );
  // Only while the open prompt is still the one it was opened for or one the topic holds, in this project: a prompt
  // that arrives another way (Forward, an answer's Back) has no topic, so no badge and the table's own order
  const origin = topicOriginOf(promptFrom, { promptId: openPrompt, projectId: project.id, order: originOrder });
  const fromTopic = origin?.key ?? null;
  const topicOrder = origin === null ? null : originOrder;
  const topicName = (key: string): string | null =>
    key === NO_TOPIC
      ? t('columns.noTopic')
      : (topicSummaryRow(summary.data?.data, key)?.name ?? topicTree.find((term) => term.termId === key)?.name ?? null);
  // The first group in scope that holds the open prompt: its badge opens that group's drawer when the prompt was not
  // opened from one (PR-DRAWER-03). A prompt in no group row of the scope has none, so its badge is plain
  const promptGroup = useMemo((): { key: string; name: string } | null => {
    if (openPrompt === null || summary.data === undefined || topicsUnknown) return null;
    const group = groupsOfSummary({
      summary: summary.data.data,
      tree: topicTree,
      descendants,
      kept: new Set(),
      filtering: false,
      codes,
    }).find((entry) => entry.members?.some((member) => member.prompt_id === openPrompt) === true);
    return group === undefined ? null : { key: group.key, name: group.name };
  }, [openPrompt, summary.data, topicsUnknown, topicTree, descendants, codes]);
  const [order, setOrder] = useState<readonly string[]>([]);
  const stepOrder = topicOrder ?? order;
  const at = inspector.position(stepOrder);
  const step = (direction: 'next' | 'previous'): void => {
    if (at === null || (direction === 'next' ? at.index === at.count - 1 : at.index === 0)) return;
    inspector.step(direction, stepOrder);
  };
  /** A new browser tab on `?inspect=<target>`, without the tab of another drawer. */
  const openInNewTab = (target: { type: 'prompt' | 'topic'; id: string }, tab?: TopicTab): void => {
    const url = new URL(window.location.href);
    url.searchParams.set('inspect', formatInspectTarget(target));
    if (tab === undefined || tab === DEFAULT_INSPECTOR_TAB) url.searchParams.delete('itab');
    else url.searchParams.set('itab', tab);
    window.open(url, '_blank', 'noopener');
  };
  /**
   * A prompt opened from a row: of the Prompts tab (flat, no `topicKey`) or under a group of the Groups tab, whose
   * prompts are then the list J and K step through, as when it is opened from the drawer (decision 8).
   */
  const openPromptRow = (promptId: string, intent: 'inspector' | 'new-tab' = 'inspector', topicKey?: string): void => {
    if (intent === 'new-tab') {
      openInNewTab({ type: 'prompt', id: promptId });
      return;
    }
    setPromptFrom(
      topicKey === undefined ? null : { key: topicKey, tab: DEFAULT_INSPECTOR_TAB, promptId, projectId: project.id },
    );
    // A prompt has no tabs: the tab of a topic drawer that was open is not carried over
    if (promptId !== openPrompt) inspector.open({ type: 'prompt', id: promptId }, { tab: DEFAULT_INSPECTOR_TAB });
  };
  const openPromptFromTopic = (promptId: string): void => {
    if (openTopic === null) return;
    setPromptFrom({ key: openTopic, tab: topicTab, promptId, projectId: project.id });
    inspector.open({ type: 'prompt', id: promptId }, { tab: DEFAULT_INSPECTOR_TAB });
  };
  const openTopicDrawer = (key: string, tab: TopicTab, intent: 'inspector' | 'new-tab' = 'inspector'): void => {
    if (intent === 'new-tab') openInNewTab({ type: 'topic', id: key }, tab);
    else inspector.open({ type: 'topic', id: key }, { tab });
  };

  // Add prompts: the header entry, `N`, the empty states, a topic's menu and drawer, and the dialog (add/use-add-prompts)
  const add = useAddPrompts({
    scope,
    project,
    engines: engines.data === undefined ? undefined : askable,
    canWrite,
    existing: list.rows,
  });
  // The prompts an add has just created, tinted for a few seconds
  const justAdded = useJustAdded();
  /** The Prompts tab with this topic as its topic filter, the other filters, the window and the country kept. */
  const showInPrompts = (key: string): void => {
    void setValues({ ...values, topic: { kind: 'enum', values: [key] } });
    void setView({ tab: 'prompts' }, { history: 'push' });
  };
  // A topic's prompts come from the summary, and an action reads them from the list: until the list is whole (or when
  // it failed) some of them are not in it, so the actions that read them wait
  const listReason = optionsPending ? t('bulk.listLoading') : null;
  /** The "More" menu of a row of the Groups tab: a group's, or the prompt listed under a group's. */
  const topicMenu = (target: TopicMenuTarget): readonly PromptAction[] => {
    if (target.kind === 'prompt') {
      return actions.forPrompt(target.promptId, () => openPromptRow(target.promptId, 'inspector', target.topicKey));
    }
    // The prompts without a topic are no topic to filter by or to add a prompt to
    const real = target.key !== NO_TOPIC;
    const held = target.promptIds.length > 0;
    const builtIns: PromptAction[] = [
      {
        id: 'open',
        label: t('rowMenu.open'),
        icon: PanelRight,
        group: 'open',
        run: () => openTopicDrawer(target.key, 'overview'),
      },
      ...(real
        ? [
            {
              id: 'show-in-prompts',
              label: t('rowMenu.showInPrompts'),
              icon: MessageSquare,
              group: 'open' as const,
              run: () => showInPrompts(target.key),
            },
          ]
        : []),
      ...(canRun && held
        ? [
            {
              id: 'run-now',
              label: t('bulk.run'),
              icon: Play,
              group: 'object' as const,
              disabledReason: actions.busyReason ?? listReason,
              run: () => actions.run(target.promptIds),
            },
          ]
        : []),
      ...(add.canAdd && real
        ? [
            {
              id: 'add-prompt',
              label: t('rowMenu.addPrompt'),
              icon: Plus,
              group: 'object' as const,
              run: () => add.openAdd(target.key),
            },
          ]
        : []),
      ...(held
        ? [
            {
              id: 'export',
              label: t('bulk.export'),
              icon: Download,
              group: 'copy' as const,
              disabledReason: listReason,
              run: () => actions.exportPrompts(target.promptIds, 'groups'),
            },
          ]
        : []),
    ];
    return withActionEntries(
      builtIns,
      PROMPT_ACTION_ENTRIES,
      {
        surface: 'topicRow',
        scope,
        promptIds: target.promptIds,
        prompts: target.promptIds.flatMap((id) => rowsById.get(id)?.prompt ?? []),
        topicKey: target.key,
        busyReason: actions.busyReason,
        t: root,
      },
      permissions,
    );
  };

  // The summary is pending only before its first answer: a new window keeps the last counts meanwhile
  // A topic or country that matches nothing so far may still match a page that is on its way
  const waiting =
    list.loading ||
    engines.isPending ||
    (enabled.length > 0 && summary.isPending) ||
    (narrowed && rows.length === 0 && list.fetching) ||
    // The topics below a chosen one are not known until the trees are read
    (topicIds.length > 0 && vocabularies.pending);
  const status = ((): TableStatus => {
    if (list.error !== null && list.rows.length === 0) return 'error';
    if (waiting) return 'loading';
    // Without a search, a topic or a country, nothing to show means no prompts (an all branded project too), not no match
    if (rows.length === 0) return view.q === '' && !narrowed ? 'empty' : 'filtered-empty';
    // Later pages of the list may still be on their way
    return summary.isFetching || list.fetching ? 'refetching' : 'ready';
  })();
  const listIncomplete = list.error !== null && list.rows.length > 0;
  // Counts of the last window are not the answer to "has any prompt an answer" for this one
  const noAnswers =
    summary.data !== undefined && !summary.isPlaceholderData && rows.length > 0 && !hasAnswers(summary.data.data);

  const summaryErrorId = useErrorId(summary.error);
  const summaryFailed = summary.isError && summary.data === undefined;
  // A topic of the link that neither a tree nor a prompt read so far holds may still be on a page on its way
  const topicUnresolved = topicIds.some((id) => !topicTerms.has(id) && !topicTree.some((term) => term.termId === id));
  const topicsStatus = ((): TableStatus => {
    // Without the prompts the topics could not be opened, which is as good as not having loaded
    if (summaryFailed || (list.error !== null && list.rows.length === 0)) return 'error';
    const waitingForTopic = topicIds.length > 0 && (vocabularies.pending || (topicUnresolved && list.fetching));
    if (list.loading || engines.isPending || (enabled.length > 0 && summary.isPending) || waitingForTopic) {
      return 'loading';
    }
    return summary.isFetching || list.fetching ? 'refetching' : 'ready';
  })();

  // A drawer follows the scope (PR-DRAWER-16): when the location, the window or a filter changes under an open prompt or
  // group and the new scope no longer holds it, the drawer closes once the counts of the new scope are in, instead of
  // saying it has no counts or that the group does not exist. A drawer that came with the link is not judged until the
  // scope changes, so a shared link to a prompt outside the filters still opens it
  const scopeKey = [
    project.id,
    country,
    range.from,
    range.to,
    includeBranded,
    brandedOnly,
    topicIds.join(','),
    detectableOnly,
  ].join('|');
  const judgedScope = useRef(scopeKey);
  const judgeDrawer = useRef(false);
  useEffect(() => {
    if (judgedScope.current === scopeKey) return;
    judgedScope.current = scopeKey;
    judgeDrawer.current = true;
  }, [scopeKey]);
  const scopeSettled = topicsStatus === 'ready' && !summary.isPlaceholderData;
  const groupKeysInScope = useMemo(
    () => (groupsInScope === null ? null : new Set(groupsInScope.map((group) => group.key))),
    [groupsInScope],
  );
  const closeInspector = inspector.close;
  useEffect(() => {
    if (!judgeDrawer.current || !scopeSettled) return;
    judgeDrawer.current = false;
    const promptLeft = openPrompt !== null && !rowsById.has(openPrompt);
    const groupLeft =
      openTopic !== null && openTopic !== NO_TOPIC && groupKeysInScope !== null && !groupKeysInScope.has(openTopic);
    if (promptLeft || groupLeft) closeInspector();
  }, [scopeSettled, openPrompt, openTopic, rowsById, groupKeysInScope, closeInspector]);

  // The views of the page, in the toolbar of whichever table is shown, so the table is drawn again when the view
  // changes and the switch with it: the focus is put back on it when the change was made from it
  const keepSwitchFocus = useRef(false);
  const focusSwitch = useCallback((handle: FocusHandle | null): void => {
    if (handle === null || !keepSwitchFocus.current) return;
    keepSwitchFocus.current = false;
    // After the commit: the radio group registers its segments in an effect, and arrow keys need them
    queueMicrotask(() => handle.focus());
  }, []);
  const viewSwitch = (
    <SegmentedControl<PromptsTab>
      semantics="view"
      label={t('tabs.label')}
      value={tab}
      onValueChange={(next) => {
        keepSwitchFocus.current = (document.activeElement?.closest('[data-slot="segmented-control"]') ?? null) !== null;
        // A view is a place to go back to: it is the one change of the page that makes a history entry
        void setView({ tab: next === 'topics' ? null : next }, { history: 'push' });
      }}
      size="sm"
      focusRef={focusSwitch}
      items={PROMPTS_TABS.map((value) => ({
        value,
        label: t(`tabs.${value}`),
        icon: value === 'topics' ? ListTree : MessageSquare,
      }))}
    />
  );

  // When the newest answer of the summary was read, and the window's dates: the toolbar shows the first from 1280 px
  // (its container's width) and a tooltip carries the second, a narrower toolbar has both in the More actions menu
  const updatedAt = lastObservedAt(summary.data?.data);
  const updatedText = updatedAt === null ? null : t('updated', { time: formatRelative(updatedAt, project.timeZone) });
  const runHref = useUpdatedRunHref(scope, workspaceSlug, project.slug);
  const windowCaption = t('meta', {
    from: formatBusinessDate(range.from, { withYear: false }),
    to: formatBusinessDate(range.to),
  });
  // A link whose range was not used says why, for as long as the address keeps it (13 section 5)
  const { dropped } = picked;
  const droppedWords =
    dropped === null
      ? null
      : common(`dateRange.${droppedMessageKey(dropped)}`, {
          max: dropped.code === 'too_long' ? dropped.max : 0,
          date: dropped.code === 'before_start' ? formatBusinessDate(dropped.earliest) : '',
        });
  const copyLink = (): void => {
    void copyText(window.location.href).then((copied) =>
      toast(copied ? { type: 'success', title: t('linkCopied') } : { type: 'error', title: common('copy.failed') }),
    );
  };
  // What later packages add to the header: items of the More actions menu, and controls before it
  const extras = promptsToolbarItems(PROMPTS_TOOLBAR_ENTRIES, { scope, project, t: root }, permissions);
  const extraControls = extras.actions.map(({ id, node }) => <Fragment key={id}>{node}</Fragment>);
  // A menu item, not a link in the header: a header link would take the menu's first focus
  const openRun: MenuItemDef[] =
    runHref === null
      ? []
      : [
          {
            id: OPEN_RUN,
            kind: 'link',
            label: root('runs.openLatestRun'),
            icon: History,
            link: <Link href={runHref} />,
          },
        ];
  const moreMenu = (
    <Menu
      align="end"
      trigger={<IconButton icon={MoreHorizontal} variant="secondary" label={t('moreActions')} />}
      header={
        <div className="flex flex-col gap-0.5 type-meta">
          {updatedText === null ? null : <span>{updatedText}</span>}
          <span>{windowCaption}</span>
        </div>
      }
      items={[{ id: COPY_LINK, label: t('copyLink'), icon: Link2, onSelect: copyLink }, ...openRun, ...extras.more]}
    />
  );

  const listError = (
    <InlineError
      title={t('loadFailed')}
      reason={t('loadFailedReason')}
      errorId={listErrorId}
      onRetry={list.refetch}
      retrying={list.fetching}
      retryLabel={common('retry')}
      live
    />
  );
  const summaryError = (
    <InlineError
      title={t('summaryLoadFailed')}
      reason={t('loadFailedReason')}
      errorId={summaryErrorId}
      onRetry={() => void summary.refetch()}
      retrying={summary.isFetching}
      retryLabel={common('retry')}
      live
    />
  );
  const filteredEmpty =
    // A search that finds nothing is the generic state; otherwise the chip says why no row is left
    detectableOnly && view.q === '' ? (
      <DetectableEmpty
        compare={compare}
        compared={comparedRowCount(summaryData, tab, topicIds.length > 0 ? kept : null, codes)}
        previousAnswers={summaryData?.previous_answers ?? null}
        details={<ReadOnlyFilterChips fields={emptyFields} values={emptyValues} />}
        onTurnOn={() => setCompare(true)}
        onClear={clearFilters}
      />
    ) : (
      <EmptyState
        title={t('emptyFiltered')}
        reason={t('emptyFilteredReason')}
        headingLevel={2}
        details={
          filtered || country !== null ? <ReadOnlyFilterChips fields={emptyFields} values={emptyValues} /> : undefined
        }
        primaryAction={
          filtered || country !== null ? (
            <Button variant="secondary" onClick={clearFilters}>
              {t('clearFilters')}
            </Button>
          ) : undefined
        }
      />
    );
  const noPrompts = (
    <EmptyState
      icon={MessageSquare}
      title={t('noPromptsTitle')}
      reason={t('noPromptsReason')}
      headingLevel={2}
      primaryAction={add.emptyActions.primary}
      secondaryAction={add.emptyActions.secondary}
    />
  );

  const showAdd = list.rows.length > 0 && add.entry !== null;
  let content: ReactNode;
  // The controls and the strip belong to the table: the other states have nothing to filter or sum up
  let controls: ReactNode = null;
  let strip: ReactNode = null;
  // A failed read in the background leaves the page as it is
  if (engines.isError && engines.data === undefined) {
    content = (
      <InlineError
        title={t('enginesFailed')}
        reason={t('loadFailedReason')}
        errorId={enginesErrorId}
        onRetry={() => void engines.refetch()}
        retrying={engines.isFetching}
        retryLabel={common('retry')}
      />
    );
  } else if (engines.data !== undefined && enabled.length === 0) {
    content = (
      <EmptyState
        icon={Power}
        title={t('noEngineTitle')}
        reason={t('noEngineReason')}
        headingLevel={2}
        secondaryAction={
          <TextLink render={<Link href={projectPath(workspaceSlug, project.slug, '/settings/engines')} />}>
            {t('toEngines')}
          </TextLink>
        }
      />
    );
  } else if (engines.data !== undefined && !list.loading && list.error === null && list.rows.length === 0) {
    content = noPrompts;
  } else {
    // Not under the empty states, nor before the engines are known (the chips are the engines)
    const stripStatus = waiting ? 'loading' : summary.isFetching || list.fetching ? 'refetching' : 'ready';
    // Two rows in fixed places (the preview's): the controls at one height, then the strip. Row 1 has the Platform
    // select and Compare at fixed widths, the filters in the room that is left, and the status, More and Add prompts
    // at the right edge; on a phone the two selects share a line and the rest follows
    strip =
      engines.data !== undefined && (waiting || rows.length > 0) ? (
        <PromptsStrip
          prompts={stripPrompts}
          engines={enabled}
          inView={codes}
          topics={stripGroups}
          status={stripStatus}
          countsFailed={summaryFailed}
          aiOverview={aiOverviewTotalsOf(stripPrompts)}
          ownEntityIds={ownEntityIdsOf(summaryData?.entities)}
          trackedCount={Array.isArray(summaryData?.entities) ? summaryData.entities.length : undefined}
        />
      ) : null;
    controls = (
      <PromptsControls
        platform={<PlatformSelect engines={enabled} chosen={chosenPlatforms} onChange={setPlatforms} />}
        compare={<CompareSelect window={comparedWindow(summaryData)} />}
        filters={
          <FilterBar
            fields={fields}
            values={values}
            onChange={setValues}
            nowrap
            compact
            clearLabel={t('resetFilters')}
            {...(platformChipHidden ? { hiddenChipFields: PLATFORM_FIELD } : {})}
          />
        }
        trailing={
          <>
            <AiCollectionStatus
              scope={scope}
              workspaceSlug={workspaceSlug}
              projectSlug={project.slug}
              onFinished={() => void summary.refetch()}
              variant="inline"
            />
            {updatedText === null ? null : (
              <Tooltip content={windowCaption} purpose="label" side="bottom">
                <span className="hidden type-meta whitespace-nowrap lg:inline">
                  <UpdatedRunLink
                    scope={scope}
                    workspaceSlug={workspaceSlug}
                    projectSlug={project.slug}
                    text={updatedText}
                  />
                </span>
              </Tooltip>
            )}
            {extraControls}
            {moreMenu}
            {showAdd ? add.entry : null}
          </>
        }
      />
    );
    content = (
      <>
        {noAnswers ? <Banner tone="info" placement="region" message={t('noAnswers')} /> : null}
        {listIncomplete ? (
          <Banner
            tone="warning"
            placement="region"
            live
            message={t('listPartial')}
            actions={
              <Button variant="secondary" size="sm" onClick={list.refetch} loading={list.fetching}>
                {common('retry')}
              </Button>
            }
          />
        ) : null}
        {tab === 'topics' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {summary.isError && summary.data !== undefined ? (
              <Banner
                tone="warning"
                placement="region"
                live
                message={t('topics.refreshFailed')}
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void summary.refetch()}
                    loading={summary.isFetching}
                  >
                    {common('retry')}
                  </Button>
                }
              />
            ) : null}
            <TopicsView
              scope={scope}
              range={range}
              summary={summaryData}
              detectable={detectableGroups}
              engines={shownAnswered}
              descendants={descendants}
              tree={topicTree}
              kept={kept}
              filtering={topicIds.length > 0}
              // shortcut: the prop means "a scope narrowed the rows that is not a topic filter", so the chip rides on it
              // (an empty table is then filtered-empty, not empty); rename it when a third such narrowing appears
              countryChosen={country !== null || detectableOnly}
              status={topicsStatus}
              errorState={summaryFailed ? summaryError : listError}
              emptyState={noPrompts}
              filteredEmptyState={filteredEmpty}
              sortText={view.sort}
              onSortTextChange={(next) => void setView({ sort: next })}
              search={view.q}
              onSearchChange={(next) => void setView({ q: next === '' ? null : next })}
              facts={facts}
              showLocation={country === null}
              locations={promptLocations}
              activePromptId={selectedPrompt}
              activeTopicKey={openTopic ?? fromTopic}
              onOpenPrompt={openPromptRow}
              onOpenTopic={openTopicDrawer}
              onPromptOrderChange={setOrder}
              viewSwitch={viewSwitch}
              chosen={chosen}
              onChosenChange={setChosen}
              bulkActions={bulkActions}
              rowMenu={topicMenu}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {summary.isError ? (
              <Banner
                tone="warning"
                placement="region"
                live
                message={t('summaryFailed')}
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void summary.refetch()}
                    loading={summary.isFetching}
                  >
                    {common('retry')}
                  </Button>
                }
              />
            ) : null}
            <div className="flex min-h-0 flex-1 flex-col">
              <DataTable<PromptRow>
                caption={t('caption')}
                itemNoun={{ one: t('noun.one'), other: t('noun.other') }}
                columns={columns}
                getRowId={promptRowId}
                rows={rows}
                total={rows.length}
                sort={sort}
                onSortChange={(next) =>
                  void setView({ sort: sameSort(next, DEFAULT_PROMPT_SORT) ? null : formatSort(next) })
                }
                sortFallback={DEFAULT_PROMPT_SORT}
                defaultSort={DEFAULT_PROMPT_SORT}
                // The view switch, as Rankings has its switch before the icons
                toolbarEnd={viewSwitch}
                // Rows are always compact: no density menu, no count and no sort note in the toolbar (the footer counts)
                toolbarParts={PROMPTS_TOOLBAR_PARTS}
                density="compact"
                onDensityChange={nothing}
                columnState={{
                  visible,
                  // Hiding the sorted column drops its sort from the address too, so the link says what the table does
                  onChange: (next) => {
                    const kept = next === null ? null : keepLocationChoice(next);
                    const sortHidden = kept !== null && sort.some((key) => !kept.includes(key.id));
                    void setView({
                      cols: kept === null ? null : formatColumns(kept),
                      ...(sortHidden ? { sort: null } : {}),
                    });
                  },
                }}
                search={view.q}
                onSearchChange={(next) => void setView({ q: next === '' ? null : next })}
                searchPlaceholder={t('search')}
                searchText={searchText}
                rowName={rowName}
                // The accent tint of the prompts an add has just created (the store lets them go after 4 seconds)
                rowTone={(row) => (justAdded.has(row.prompt.prompt_id) ? 'own' : undefined)}
                status={status}
                errorState={listError}
                emptyState={noPrompts}
                filteredEmptyState={filteredEmpty}
                onRowOpen={(row, intent) => openPromptRow(row.prompt.prompt_id, intent)}
                activeRowId={selectedPrompt}
                onRowOrderChange={setOrder}
                compactToolbar
                compactChooser
                selection={{
                  selectedIds: chosen,
                  onChange: setChosen,
                  // The list holds every prompt the filters match, so there is no "all matching" beyond the rows
                  matchingTotal: null,
                  allMatching: false,
                  onAllMatchingChange: nothing,
                }}
                bulkActions={asRecordActions<PromptRow>(bulkActions)}
                rowActions={(row) =>
                  asRecordActions<PromptRow>(
                    actions.forPrompt(row.prompt.prompt_id, () => openPromptRow(row.prompt.prompt_id)),
                  )
                }
              />
            </div>
          </div>
        )}
      </>
    );
  }

  const counts: PromptCounts = {
    // The counts wait for the engines (the summary is not asked before them), and a new window keeps the last
    // counts on screen: they are not this window's until it has read
    status: summaryFailed
      ? 'failed'
      : engines.isPending || (enabled.length > 0 && (summary.isPending || summary.isPlaceholderData))
        ? 'loading'
        : 'ready',
    brandedIncluded: includeBranded,
    brandedOnly,
    entities: summary.data?.data.entities ?? NO_ENTITIES,
    row: openPrompt === null ? undefined : summaryById.get(openPrompt),
    errorId: summaryErrorId,
    retry: () => void summary.refetch(),
    retrying: summary.isFetching,
  };
  const promptInspector =
    openPrompt === null ? null : (
      <PromptInspector
        // Another project's prompt is another inspector. Stepping to another prompt of the project keeps this one,
        // and with it the focus on Next or Previous
        key={project.id}
        scope={scope}
        promptId={openPrompt}
        pageHref={promptPath(workspaceSlug, project.slug, openPrompt)}
        timeZone={project.timeZone}
        range={range}
        engines={askable}
        allEngines={engines.data?.data ?? []}
        counts={counts}
        positionText={
          at === null
            ? null
            : t('inspector.position', { index: formatInteger(at.index + 1), count: formatInteger(at.count) })
        }
        navigation={
          at === null
            ? null
            : {
                onPrevious: () => step('previous'),
                onNext: () => step('next'),
                atFirst: at.index === 0,
                atLast: at.index === at.count - 1,
              }
        }
        onStep={at === null ? undefined : step}
        topic={
          origin !== null && topicName(origin.key) !== null
            ? {
                name: topicName(origin.key) ?? '',
                onOpen: () => inspector.open({ type: 'topic', id: origin.key }, { tab: origin.tab }),
              }
            : promptGroup === null
              ? null
              : {
                  name: promptGroup.name,
                  onOpen: () => inspector.open({ type: 'topic', id: promptGroup.key }, { tab: DEFAULT_INSPECTOR_TAB }),
                }
        }
        tab={inspector.tab}
        // Latest is the inspector's first tab, which the address leaves out
        onTabChange={(next) => inspector.setTab(next === 'latest' ? DEFAULT_INSPECTOR_TAB : next)}
        onClose={() => inspector.close()}
        onOpenAnswer={(observationId, observedAt) => {
          setAnswerRow({ id: observationId, observedAt, promptId: openPrompt });
          inspector.open({ type: 'answer', id: observationId });
        }}
      />
    );
  const answerInspector =
    openAnswer === null ? null : (
      <AnswerInspector
        // Another answer, or another project's, is another inspector
        key={`${project.id}:${openAnswer}`}
        scope={scope}
        observationId={openAnswer}
        observedAt={answerHint}
        timeZone={project.timeZone}
        engines={engines.data?.data ?? []}
        onBack={(promptId) => inspector.open({ type: 'prompt', id: promptId })}
        onClose={() => inspector.close()}
      />
    );

  const topicInspector =
    openTopic === null ? null : (
      <TopicInspector
        // Another project's topic is another inspector
        key={project.id}
        topicKey={openTopic}
        summary={summary.data?.data}
        counts={counts}
        engines={shownAnswered}
        descendants={descendants}
        treeName={topicTree.find((term) => term.termId === openTopic)?.name ?? null}
        treePending={vocabularies.pending}
        extras={{
          scope,
          range,
          includeBranded,
          brandedOnly,
          country,
          workspaceSlug,
          projectSlug: project.slug,
          tree: topicTree,
          countryName: nameOfCountry,
          onAddPrompt: add.canAdd ? add.openAdd : null,
          run: canRun ? { onRun: actions.run, blockedReason: actions.busyReason ?? listReason } : null,
        }}
        tab={topicTab}
        onTabChange={inspector.setTab}
        onOpenPrompt={openPromptFromTopic}
        onClose={() => inspector.close()}
      />
    );

  // With neither Add prompts nor a control of the seam nothing is passed, so no wrapper is drawn
  const addInEmpty = showAdd ? add.entry : undefined;
  const emptyActions: ReactNode =
    extraControls.length === 0 ? (
      addInEmpty
    ) : (
      <>
        {extraControls}
        {addInEmpty}
      </>
    );

  return (
    <ComparedWindowProvider value={comparedWindow(summaryData)}>
      <ComparedModeProvider value={shownMode}>
        <InspectorLayout inspector={promptInspector ?? answerInspector ?? topicInspector}>
          <TopBarPortal>
            <DateRangePicker
              value={picked.value}
              onValueChange={picked.onValueChange}
              today={today}
              timeZone={project.timeZone}
            />
            <PromptsCountryControl
              country={country}
              isos={countryIsos}
              nameOf={nameOfCountry}
              onCountryChange={(iso) => void setView({ country: iso })}
            />
          </TopBarPortal>
          <div className="flex h-page-body min-h-page-body-min flex-col gap-3 px-3 pt-3 pb-5 md:px-4 lg:px-5">
            <PageToolbar title={t('title')} before={controls} actions={controls === null ? emptyActions : undefined}>
              {strip}
            </PageToolbar>
            {droppedWords === null ? null : <Banner tone="info" placement="region" message={droppedWords} />}
            {content}
          </div>
          {actions.dialogs}
          {add.dialog}
        </InspectorLayout>
      </ComparedModeProvider>
    </ComparedWindowProvider>
  );
}
