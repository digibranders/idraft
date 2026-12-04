'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { useRead } from '../reads';
import type { QueryDrawerProps } from './types';
import { QueryDetailSections } from './query-drawer-sections';
import { Inspector } from '@/components/app/inspector/inspector';
import { InspectorSection } from '@/components/app/inspector/inspector-section';
import { InspectorBody } from '@/components/app/inspector/inspector-tabs';
import { EmptyState } from '@/components/app/status/empty-state';
import { InlineError } from '@/components/app/status/inline-error';
import { Badge } from '@/components/ui/badge';
import { fanoutDetailQuery } from '@/lib/fanout';

/**
 * The drawer of one fan-out query (`inspect=fanout-query:<engine>:<text>`), read with `fanoutDetailQuery`. A text no
 * counted answer of the window issued is a 404 of the API, and an answer: the drawer says so.
 */
export function QueryDrawer(props: QueryDrawerProps): ReactElement {
  const t = useTranslations('fanout.page.queries.drawer');
  const common = useTranslations('common');
  const read = useRead(useQuery(fanoutDetailQuery(props.source, props.filters, props.text)));
  const detail = read.data;
  let body: ReactElement;
  if (detail !== undefined) {
    body = <QueryDetailSections detail={detail} filters={props.filters} open={props.open} />;
  } else {
    const status = read.notFound ? 'empty' : read.status === 'error' ? 'error' : 'loading';
    body = (
      <InspectorSection
        title={t('summaryTitle')}
        titleSize="section"
        status={status}
        error={
          <InlineError
            title={t('loadFailedTitle')}
            reason={t('loadFailedReason')}
            errorId={read.errorId}
            onRetry={read.retry}
            retrying={read.retrying}
            retryLabel={common('retry')}
          />
        }
        empty={<EmptyState variant="inline" headingLevel={3} title={t('notFoundTitle')} reason={t('notFoundReason')} />}
      />
    );
  }
  return (
    <Inspector
      type="fanout-query"
      header={{
        title: detail?.data.query_text ?? props.text,
        typeLabel: t('type'),
        typeNoun: t('noun'),
        positionText: props.stepping.positionText,
        navigation: props.stepping.navigation,
        badges: props.scopeParts.map((part) => <Badge key={part}>{part}</Badge>),
      }}
      backLabel={t('back')}
      onClose={props.onClose}
      onStep={props.stepping.onStep}
      hideMoreActions
    >
      <InspectorBody>{body}</InspectorBody>
    </Inspector>
  );
}
