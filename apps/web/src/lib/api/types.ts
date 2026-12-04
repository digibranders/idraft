/**
 * The generated component schemas the app names, under their API names. Import from here, not from
 * ./schema, so a rename in the OpenAPI document breaks one file.
 */
import type { components } from './schema';

export type Schemas = components['schemas'];

export type Me = Schemas['Me'];
export type MeMembership = Schemas['MeMembership'];
export type Role = Schemas['Role'];
export type Problem = Schemas['Problem'];
export type ValidationItem = Schemas['ValidationItem'];
export type SessionItem = Schemas['SessionItem'];
export type Project = Schemas['Project'];
export type Workspace = Schemas['Workspace'];
export type Member = Schemas['Member'];
export type Invitation = Schemas['Invitation'];
export type DomainRef = Schemas['DomainRef'];
export type Entity = Schemas['Entity'];
export type EntityDetail = Schemas['EntityDetail'];
export type EntityRef = Schemas['EntityRef'];
export type Alias = Schemas['Alias'];
export type AliasInput = Schemas['AliasInput'];
export type EntityDomain = Schemas['EntityDomain'];
export type ProjectEntity = Schemas['ProjectEntity'];
export type ProjectDomain = Schemas['ProjectDomain'];
export type Location = Schemas['Location'];
export type Vocabulary = Schemas['Vocabulary'];
export type Term = Schemas['Term'];
export type TermNode = Schemas['TermNode'];
export type DomainCategory = Schemas['DomainCategory'];
export type AliasTestResult = Schemas['AliasTestResult'];

// Step 5 part 1: keywords, groups, terms and the project's keyword defaults
export type Keyword = Schemas['Keyword'];
export type KeywordDetail = Schemas['KeywordDetail'];
export type KeywordMetrics = Schemas['KeywordMetrics'];
export type KeywordMetricsHistory = Schemas['KeywordMetricsHistory'];
export type MetricValue = Schemas['MetricValue'];
export type MonthlySearches = Schemas['MonthlySearches'];
export type TrackedVariant = Schemas['TrackedVariant'];
export type TrackedKeyword = Schemas['TrackedKeyword'];
export type TrackedKeywordRow = Schemas['TrackedKeywordRow'];
export type CompetitorRank = Schemas['CompetitorRank'];
export type TrackedKeywordDetail = Schemas['TrackedKeywordDetail'];
export type TrackedKeywordCreate = Schemas['TrackedKeywordCreate'];
export type TrackedKeywordPatch = Schemas['TrackedKeywordPatch'];
export type TrackedKeywordFilter = Schemas['TrackedKeywordFilter'];
export type TrackedKeywordPageInfo = Schemas['TrackedKeywordPageInfo'];
export type TrackedKeywordBulkCreate = Schemas['TrackedKeywordBulkCreate'];
export type TrackedKeywordBulkUpdate = Schemas['TrackedKeywordBulkUpdate'];
export type TrackedKeywordBulkArchive = Schemas['TrackedKeywordBulkArchive'];
export type BulkCreateResult = Schemas['BulkCreateResult'];
export type BulkUpdateResult = Schemas['BulkUpdateResult'];
export type BulkArchiveResult = Schemas['BulkArchiveResult'];
export type CompetitorOverride = Schemas['CompetitorOverride'];
export type CompetitorSet = Schemas['CompetitorSet'];
export type ConfigVersion = Schemas['ConfigVersion'];
export type GroupRef = Schemas['GroupRef'];
export type TermRef = Schemas['TermRef'];
export type UrlRef = Schemas['UrlRef'];
export type RankCell = Schemas['RankCell'];
export type AioStateInfo = Schemas['AioStateInfo'];
export type RankChange = Schemas['RankChange'];
export type TrackedKeywordState = Schemas['TrackedKeywordState'];
export type KeywordCheck = Schemas['KeywordCheck'];
export type Sparkline = Schemas['Sparkline'];
export type SparklinePoint = Schemas['SparklinePoint'];
export type KeywordGroup = Schemas['KeywordGroup'];
export type KeywordGroupNode = Schemas['KeywordGroupNode'];
export type KeywordGroupCreate = Schemas['KeywordGroupCreate'];
export type KeywordGroupUpdate = Schemas['KeywordGroupUpdate'];
export type TermAssignment = Schemas['TermAssignment'];
export type TermAssignmentResult = Schemas['TermAssignmentResult'];
export type ProjectSettings = Schemas['ProjectSettings'];
export type SeoSettings = Schemas['SeoSettings'];
export type SeoSettingsPatch = Schemas['SeoSettingsPatch'];

// Step 5 part 1: imports, schedules, runs and costs
export type KeywordImport = Schemas['KeywordImport'];
export type KeywordImportCreate = Schemas['KeywordImportCreate'];
export type KeywordImportUpdate = Schemas['KeywordImportUpdate'];
export type KeywordImportConfirm = Schemas['KeywordImportConfirm'];
export type ImportDefaults = Schemas['ImportDefaults'];
export type ImportField = Schemas['ImportField'];
export type ImportRow = Schemas['ImportRow'];
export type RowActionInput = Schemas['RowActionInput'];
export type Operation = Schemas['Operation'];
export type Schedule = Schemas['Schedule'];
export type AlertRule = Schemas['AlertRule'];
export type AlertEvent = Schemas['AlertEvent'];
export type AlertRuleType = Schemas['AlertRuleType'];
export type AlertRuleInput = Schemas['AlertRuleInput'];
export type AlertRuleUpdate = Schemas['AlertRuleUpdate'];
export type RuleType = Schemas['RuleType'];
export type Severity = Schemas['Severity'];
export type ScheduleInput = Schemas['ScheduleInput'];
export type ScheduleUpdate = Schemas['ScheduleUpdate'];
export type ScheduleRef = Schemas['ScheduleRef'];
export type Selector = Schemas['Selector'];
export type Run = Schemas['Run'];
export type RunDetail = Schemas['RunDetail'];
export type ManualRuns = Schemas['ManualRuns'];
export type MetricsRefresh = Schemas['MetricsRefresh'];
export type Actor = Schemas['Actor'];
export type CostRow = Schemas['CostRow'];
export type CostList = Schemas['CostList'];
export type CostMeta = Schemas['CostMeta'];
export type CostSources = Schemas['CostSources'];
export type CostWorkload = Schemas['CostWorkload'];
export type Budget = Schemas['Budget'];
export type BudgetStatus = Schemas['BudgetStatus'];
export type BudgetStatusList = Schemas['BudgetStatusList'];
export type Price = Schemas['Price'];
export type RankHistory = Schemas['RankHistory'];
export type HistorySeries = Schemas['HistorySeries'];
export type HistoryColumns = Schemas['HistoryColumns'];
export type HistoryPoint = Schemas['HistoryPoint'];
export type HistoryBand = Schemas['HistoryBand'];
export type HistoryEvent = Schemas['HistoryEvent'];
export type SerpCurrent = Schemas['SerpCurrent'];
export type SerpResult = Schemas['SerpResult'];
export type SerpSnapshotSummary = Schemas['SerpSnapshotSummary'];
export type SerpSnapshotDetail = Schemas['SerpSnapshotDetail'];
export type SerpOrganicItem = Schemas['SerpOrganicItem'];
export type SerpFeatureOut = Schemas['SerpFeatureOut'];
export type SerpFeatureHistory = Schemas['SerpFeatureHistory'];
export type FeatureCheck = Schemas['FeatureCheck'];
export type FeaturePresence = Schemas['FeaturePresence'];
export type AioHistoryItem = Schemas['AioHistoryItem'];
export type RankEventOut = Schemas['RankEventOut'];
export type RankEventPage = Schemas['RankEventPage'];
export type SerpSnapshotPage = Schemas['SerpSnapshotPage'];
export type SerpDomain = Schemas['SerpDomain'];
export type SerpProvenance = Schemas['SerpProvenance'];

// Integrations: Google connections (Search Console and GA4) and the properties linked to projects
export type Connection = Schemas['Connection'];
export type ConnectionStatus = Connection['status'];
export type SiteProperty = Schemas['SiteProperty'];
export type AnalyticsProperty = Schemas['AnalyticsProperty'];
export type Integration = Schemas['Integration'];
export type OverlapWarning = Schemas['OverlapWarning'];

// AI prompt tracking, slice 1, plan A of 2026-11-11: engines and prompts
export type EngineCode = Schemas['EngineCode'];
export type ProjectEngine = Schemas['ProjectEngine'];
export type Prompt = Schemas['Prompt'];
export type PromptLint = Schemas['PromptLint'];
export type PromptBulkResult = Schemas['PromptBulkResult'];

// AI prompt tracking, slice 1, plan B of 2026-11-11: answers and the prompts summary
export type ObservationSummary = Schemas['ObservationSummary'];
export type ObservationDetail = Schemas['ObservationDetail'];
export type CitationOut = Schemas['CitationOut'];
export type MentionOut = Schemas['MentionOut'];
export type MetricCell = Schemas['MetricCell'];
export type EngineSummary = Schemas['EngineSummary'];
export type EntityCells = Schemas['EntityCells'];
export type WeekCells = Schemas['WeekCells'];
export type PointPool = Schemas['PointPool'];
export type RunBulkMeta = Schemas['RunBulkMeta'];
export type RunSkip = Schemas['RunSkip'];
export type PromptSummaryRow = Schemas['PromptSummaryRow'];
export type PromptAiOverview = Schemas['PromptAiOverview'];
export type TopicSummaryRow = Schemas['TopicSummaryRow'];
export type PromptsSummary = Schemas['PromptsSummary'];
export type BrandLeadersResponse = Schemas['BrandLeadersResponse'];
export type BrandLeader = Schemas['BrandLeader'];
export type SummaryEntity = Schemas['SummaryEntity'];
export type ObservationFacts = Schemas['ObservationFacts'];

/** Runtime lists from the OpenAPI enums: a form checks a slug against them before it asks the API. */
export { reservedProjectSlugValues, reservedWorkspaceSlugValues, roleValues } from './schema';

export type CannMeta = Schemas['CannMeta'];
export type CannKeyword = Schemas['CannKeyword'];
export type CannPage = Schemas['CannPage'];
export type CannStripCell = Schemas['CannStripCell'];
export type CannPair = Schemas['CannPair'];
export type CannCount = Schemas['CannCount'];
export type CannWeek = Schemas['CannWeek'];
export type CannSwitchRow = Schemas['SwitchRow'];
export type CannSwitchEvent = Schemas['SwitchEvent'];
export type CannConflictList = Schemas['ConflictList'];
export type CannSwitchList = Schemas['SwitchList'];
export type CannPairList = Schemas['PairList'];
export type CannKeywordDetail = Schemas['CannKeywordDetail'];
export type CannKeywordSearchConsole = Schemas['CannKeywordSearchConsole'];
export type CannPageNumbers = Schemas['CannPageNumbers'];
export type CannCheck = Schemas['CannCheck'];
export type CannUrl = Schemas['CannUrl'];
