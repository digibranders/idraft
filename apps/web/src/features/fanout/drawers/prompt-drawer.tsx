'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import type { PromptDrawerProps } from './types';
import { Inspector } from '@/components/app/inspector/inspector';
import { InspectorBody } from '@/components/app/inspector/inspector-tabs';
import { Badge } from '@/components/ui/badge';

/**
 * The drawer of one prompt (`inspect=fanout-prompt:<prompt id>`). The Prompts tab owns this file: its sections read
 * `fanoutQuery` and `fanoutAnswersQuery` with `props.source`, `props.filters` and `props.promptId`.
 */
export function PromptDrawer(props: PromptDrawerProps): ReactElement {
  const t = useTranslations('fanout.page.prompts.drawer');
  return (
    <Inspector
      type="fanout-prompt"
      header={{
        title: '',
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
