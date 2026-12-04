import { skeletonOf } from '../engines/card-skeleton';
import type { CardRegistration } from '@/features/layouts';

/**
 * The two brand cards of the row of tops (the third, `sources.top_domains`, is in the sources family): the catalog key
 * of each card and where its code is. A card listed here replaces its pending placeholder (../registry.ts). Both draw
 * the frame of 280 px the family uses for a list of ten.
 */
export const LEADER_CARDS: Readonly<Record<string, CardRegistration>> = {
  'ai.top_mentioned_brands': {
    load: () => import('./top-mentioned-brands-card'),
    skeleton: skeletonOf(280),
  },
  'ai.top_recommended_brands': {
    load: () => import('./top-recommended-brands-card'),
    skeleton: skeletonOf(280),
  },
};
