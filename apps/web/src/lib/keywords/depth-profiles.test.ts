import { describe, expect, it } from 'vitest';

import { DEPTH_KEYS, FILTER_DEPTH_PROFILES, OFFERED_DEPTH_PROFILES, type DepthProfile } from './depth-profiles';
import { pathsApiV1WorkspacesWorkspace_idProjectsProject_idTrackedKeywordsGetParametersQueryFilterDepth_profile_inAnyOf0Values as depthValues } from '@/lib/api/schema';
import messages from '../../../messages/en.json';

describe('depth profiles', () => {
  it('offers only `full` for new keywords; `weekly` stays filterable for the keywords that hold it (2026-12-05)', () => {
    const all: readonly DepthProfile[] = depthValues;
    expect([...OFFERED_DEPTH_PROFILES]).toEqual(['full']);
    expect([...FILTER_DEPTH_PROFILES]).toEqual(['full', 'weekly']);
    // Every offered profile is one the API names; the shallower ones stay named for the keywords that hold them
    for (const profile of OFFERED_DEPTH_PROFILES) expect(all).toContain(profile);
    expect(all).toEqual(expect.arrayContaining(['light', 'standard', 'deep', 'weekly_light']));
  });

  it('has one name in the catalog for every profile the API names, and no other', () => {
    expect(Object.keys(DEPTH_KEYS).sort()).toEqual([...depthValues].sort());
    expect(Object.values(DEPTH_KEYS).sort()).toEqual(Object.keys(messages.common.depths).sort());
  });
});
