'use client';

import type { ReactElement } from 'react';

import { BrandLeadersCard } from './brand-leaders-card';
import type { CardProps } from '@/features/layouts';

/** `ai.top_recommended_brands`: the brands the answers recommend most. */
export default function TopRecommendedBrandsCard(props: CardProps): ReactElement {
  return <BrandLeadersCard {...props} measure="recommendations" />;
}
