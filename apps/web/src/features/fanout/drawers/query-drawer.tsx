'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { QueryDrawerProps } from './types';
import { Inspector } from '@/components/app/inspector/inspector';
import { InspectorBody } from '@/components/app/inspector/inspector-tabs';
import { Badge } from '@/components/ui/badge';

/**
 * The drawer of one fan-out query (`inspect=fanout-query:<engine>:<text>`). The Fan-out queries tab owns this file: its
 * sections read `fanoutDetailQuery` with `props.source`, `props.filters` and `props.text`.
 */
export function QueryDrawer(props: QueryDrawerProps): ReactElement {
  const t = useTranslations('fanout.page.queries.drawer');
  return (
    <Inspector
      type="fanout-query"
      header={{
        title: props.text,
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
      <InspectorBody>{null}</InspectorBody>
    </Inspector>
  );
}
