'use client';

import { useTranslations } from 'next-intl';
import { messageKey } from '@/lib/site-footprint/message-key';
import type { ReactElement } from 'react';

import { EngineLogo } from '@/components/app/engine/engine-logo';
import type { DataPlatform } from '@/lib/site-footprint/types';

/** The marks of the platforms of a row, each named for a screen reader and by its tooltip-free mark on screen. */
export function PlatformMarks({ platforms }: { platforms: readonly DataPlatform[] }): ReactElement {
  const t = useTranslations('siteFootprint.platforms');
  return (
    <span className="flex items-center gap-2">
      {platforms.map((platform) => (
        <EngineLogo key={platform} engine={platform} name={t(messageKey(platform))} nameDisplay="visually-hidden" />
      ))}
    </span>
  );
}
