'use client';

import { useQuery } from '@tanstack/react-query';
import { ChartColumn } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';

import { CompetitorsSection } from './competitors-section';
import { DepthDialog } from './depth-dialog';
import { KeywordMetricStrip, VolumeByMonth } from './demand-section';
import { GroupChip } from './group-chip';
import { RankHistorySection } from './rank-history-section';
import { detailQuery, type KeywordScope } from './inspector-queries';
import { SectionError } from './section-error';
import { TrackingDialog } from './tracking-dialog';
import { useKeywordArchive } from './use-keyword-archive';
import type { ProjectScope } from '../rankings-queries';
import { Inspector } from '@/components/app/inspector/inspector';
import { NotesTab } from '@/components/app/notes/notes-tab';
import type { InspectorNavigation } from '@/components/app/inspector/inspector-header';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { InspectorPanel, InspectorTabs } from '@/components/app/inspector/inspector-tabs';
import { Banner } from '@/components/app/status/banner';
import { EmptyState } from '@/components/app/status/empty-state';
import { Badge } from '@/components/ui/badge';
import type { MenuItemDef } from '@/components/ui/menu';
import { announce } from '@/lib/a11y/announcer';
import { isApiProblem } from '@/lib/api/problem';
import type { TrackedKeywordRow } from '@/lib/api/types';
import { copyText } from '@/lib/dom/clipboard';
import { formatFullDateTime, formatInteger, formatRelative } from '@/lib/format';
import { languageName } from '@/lib/format/language';
import { useDepthLabel } from '@/lib/keywords/use-depth-label';
import { useKeywordNotesAdapter } from '@/lib/notes/adapters';
import { useCan } from '@/lib/permissions';

export interface KeywordInspectorProps {
  scope: ProjectScope;
  trackedKeywordId: string;
  /** The keyword's row of the list, so the title shows while the keyword loads; `null` from a shared link. */
  row: TrackedKeywordRow | null;
  /** The project's time zone, for dates. */
  timeZone: string;
  /** "12 of 986"; `null` when the keyword is not in the list. */
  positionText: string | null;
  navigation: InspectorNavigation | null;
  onStep: ((direction: 'next' | 'previous') => void) | undefined;
  onClose: () => void;
  /** The keyword is not among the rows the filters match (24-page-templates.md section 9.3, States). */
  hiddenByFilters: boolean;
  /** Frequent action button in header (e.g. Check now). */
  frequentAction?: ((trackedId: string, active: boolean) => ReactNode) | undefined;
  /** "Open page" in the header: the keyword's full page. */
  onOpenPage: () => void;
}

type Tab = 'overview' | 'notes';

/**
 * The keyword inspector of Rankings for step 5 part 1 (23-application-patterns.md section 4.2, 16 section
 * 2): the keyword with its scope, depth and state in the header, then two tabs. Overview is cards: Labs
 * metrics and searches by month, tracking settings and competitors, with the keyword's group as a chip in the header; a section edits in place behind Edit, one at a time, with Cancel and Save in the footer. Notes is what the team wrote about the keyword, the same notes as the Cannibalization drawer shows. SERP, AI and Timeline join with their steps.
 */
export function KeywordInspector({
  scope,
  trackedKeywordId,
  row,
  timeZone,
  positionText,
  navigation,
  onStep,
  onClose,
  hiddenByFilters,
  frequentAction,
  onOpenPage,
}: KeywordInspectorProps): ReactElement {
  const t = useTranslations('rankings.inspector');
  const filters = useTranslations('rankings.filters');
  const depthLabel = useDepthLabel();
  const inspector = useTranslations('inspector');
  const locale = useLocale();
  const canWrite = useCan('keywords:write');
  const canNote = useCan('notes:write');
  const keywordScope: KeywordScope = { ...scope, trackedKeywordId };
  const detail = useQuery(detailQuery(keywordScope));
  const data = detail.data?.data ?? null;
  const [tab, setTab] = useState<Tab>('overview');
  const notes = useKeywordNotesAdapter(scope, trackedKeywordId, data?.keyword.text ?? row?.keyword.text ?? '');
  // The notes are read from the start, for the count on the tab; the tab shares the read
  const noteRead = notes.useRead(true);
  const noteCount = noteRead.state === 'ready' ? noteRead.total : 0;

  const [depthOpen, setDepthOpen] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  // Where focus goes back to when a dialog of the More menu closes: the More button its item was in
  const moreButton = useRef<HTMLButtonElement>(null);
  const setActive = useKeywordArchive(scope);

  const kw = data?.keyword.text ?? row?.keyword.text;
  const moreActions: MenuItemDef[] = [
    ...(kw !== undefined
      ? [
          {
            id: 'copy',
            label: t('more.copyKeyword'),
            onSelect: () => {
              void copyText(kw);
              announce(t('more.keywordCopied'));
            },
          },
        ]
      : []),
    ...(data !== null && canWrite
      ? [
          { id: 'tracking', label: t('more.editTracking'), onSelect: () => setTrackingOpen(true) },
          { id: 'depth', label: t('more.changeDepth'), onSelect: () => setDepthOpen(true) },
          data.is_active
            ? { id: 'archive', label: t('more.archive'), onSelect: () => void setActive(false, data, true) }
            : { id: 'unarchive', label: t('more.unarchive'), onSelect: () => void setActive(true, data, false) },
        ]
      : []),
  ];

  // Until the keyword is known (a shared link, a list that has not reached it) the type names the inspector
  const title = data?.keyword.text ?? row?.keyword.text ?? t('type');
  const scopeOf = data ?? row;
  const badges =
    scopeOf === null ? null : (
      <>
        <Badge>
          {t('scope', {
            location: scopeOf.location.name,
            device: filters(`devices.${scopeOf.device}`),
          })}
        </Badge>
        <Badge>
          {t('engine', {
            engine: t(`engines.${scopeOf.search_engine}`),
            language: languageName(scopeOf.language_code, locale),
          })}
        </Badge>
        <Badge>{t('depth', { depth: depthLabel(scopeOf.depth_profile) })}</Badge>
        {scopeOf.is_active ? null : <Badge tone="warning">{t('archived')}</Badge>}
      </>
    );
  const fetchedAt = (data ?? row)?.metrics?.fetched_at ?? null;
  const notFound = isApiProblem(detail.error, 'not_found');

  return (
    <Inspector
      type="keyword"
      backLabel={t('back')}
      onClose={onClose}
      onStep={onStep}
      header={{
        title,
        ...(scopeOf === null ? {} : { lang: scopeOf.language_code }),
        typeLabel: t('type'),
        typeNoun: t('noun'),
        positionText,
        navigation,
        badges,
        titleAdornment: data === null ? null : <GroupChip scope={keywordScope} detail={data} canWrite={canWrite} />,
        frequentAction: frequentAction?.(trackedKeywordId, scopeOf?.is_active ?? false),
        onOpenPage,
        freshness:
          fetchedAt === null ? null : (
            <span title={formatFullDateTime(fetchedAt, timeZone)}>
              {t('updated', { time: formatRelative(fetchedAt, timeZone) })}
            </span>
          ),
        moreActions,
        moreButtonRef: moreButton,
      }}
    >
      <InspectorTabs<Tab>
        label={t('tabs')}
        value={tab}
        onValueChange={setTab}
        items={[
          { value: 'overview', label: t('overview') },
          { value: 'notes', label: t('notesTab'), ...(noteCount > 0 ? { count: formatInteger(noteCount) } : {}) },
        ]}
      >
        <InspectorPanel<Tab> value="overview">
          {hiddenByFilters ? <Banner tone="info" placement="region" message={t('hidden')} /> : null}
          {detail.isError && data === null ? (
            notFound ? (
              <EmptyState
                variant="inline"
                title={t('loadFailed')}
                reason={inspector('notFound', { type: t('noun') })}
                headingLevel={3}
              />
            ) : (
              <SectionError
                title={t('loadFailed')}
                // Nothing else of the keyword is shown, so the section's usual reason would not be true
                reason={t('loadFailedReason')}
                error={detail.error}
                onRetry={() => void detail.refetch()}
                retrying={detail.isFetching}
              />
            )
          ) : (
            <>
              <KeywordMetricStrip detail={data} />
              {data === null ? (
                <InspectorSection title={t('demand.title')} icon={ChartColumn} status="loading" />
              ) : (
                <>
                  <RankHistorySection scope={keywordScope} />
                  <VolumeByMonth workspaceId={scope.workspaceId} detail={data} />
                  {row === null ? null : <CompetitorsSection row={row} />}
                  <TrackingDialog
                    key={[
                      data.tracked_keyword_id,
                      data.target_url?.canonical_url,
                      data.priority,
                      data.intent,
                      data.funnel_stage,
                    ].join('|')}
                    scope={keywordScope}
                    detail={data}
                    open={trackingOpen}
                    onOpenChange={setTrackingOpen}
                    finalFocus={moreButton}
                  />
                  <DepthDialog
                    key={`${data.tracked_keyword_id}:${String(data.config_version)}`}
                    scope={keywordScope}
                    detail={data}
                    open={depthOpen}
                    onOpenChange={setDepthOpen}
                    finalFocus={moreButton}
                  />
                </>
              )}
            </>
          )}
        </InspectorPanel>
        <InspectorPanel<Tab> value="notes">
          <NotesTab adapter={notes} canNote={canNote} active={tab === 'notes'} />
        </InspectorPanel>
      </InspectorTabs>
    </Inspector>
  );
}
