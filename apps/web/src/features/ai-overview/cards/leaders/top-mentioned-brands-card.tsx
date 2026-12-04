'use client';

import type { ReactElement } from 'react';

import { BrandLeadersCard } from './brand-leaders-card';
import type { CardProps } from '@/features/layouts';

/** `ai.top_mentioned_brands`: the brands the answers name most. */
export default function TopMentionedBrandsCard(props: CardProps): ReactElement {
  return <BrandLeadersCard {...props} measure="mentions" />;
}
