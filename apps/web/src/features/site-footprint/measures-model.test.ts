import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { measureSlots } from './measures-model';
import messages from '../../../messages/en.json';
import { ADDED_READ, OWN_READ } from '@/mocks/site-footprint-fixture';
import { overviewOf } from '@/mocks/site-footprint-model';
import type { PlatformChoice } from '@/lib/site-footprint/types';

const t = createTranslator({ locale: 'en', messages, namespace: 'siteFootprint' });

function slots(read: typeof OWN_READ, platform: PlatformChoice, own = true) {
  const overview = { ...overviewOf(read, platform), brand: read.site, known_answers: null };
  if (overview.strip === null) throw new Error('No strip');
  return measureSlots(
    { overview, strip: overview.strip, subject: own ? 'you' : read.site, site: own ? 'your site' : read.site },
    t,
  );
}
const values = (list: ReturnType<typeof slots>): string[] => list.map((slot) => slot.value);

describe('the six measures of the strip', () => {
  it('reads the numbers of the preview for Google AI Overview', () => {
    expect(values(slots(OWN_READ, 'google_ai_overview'))).toEqual(['82', '108,930', '19', '46%', '199', '4']);
  });

  it('reads the numbers of the preview for ChatGPT', () => {
    expect(values(slots(OWN_READ, 'chatgpt_web'))).toEqual(['12', '1,645', '8', '50%', '42', expect.any(String)]);
  });

  it('adds answers and pages under All platforms and shows the volume per platform, never as a sum', () => {
    const all = slots(OWN_READ, 'all');
    expect(all[0]?.value).toBe('94');
    expect(all[1]?.value).toBe('109K · 1,645');
    expect(all[1]?.context).toContain('The two are never added');
    expect(all[2]?.value).toBe('26');
  });

  it('labels the first measure with the subject and every item with its denominator', () => {
    expect(slots(OWN_READ, 'all')[0]?.label).toBe('Answers citing you');
    expect(slots(ADDED_READ, 'google_ai_overview', false)[0]?.label).toBe('Answers citing cleanstart.com');
    expect(slots(OWN_READ, 'google_ai_overview')[0]?.context).toBe('in the Google AI Overview sample for India');
    expect(slots(OWN_READ, 'google_ai_overview')[5]?.context).toBe('of 82 answers');
    expect(slots(OWN_READ, 'all')[0]?.context).toBe('Google AI Overview 82, ChatGPT 12');
  });

  it('reads the second brand from its own read', () => {
    expect(values(slots(ADDED_READ, 'google_ai_overview', false)).slice(0, 2)).toEqual(['9', '7,710']);
    expect(values(slots(ADDED_READ, 'chatgpt_web', false)).slice(0, 2)).toEqual(['4', '17']);
  });

  it('renders a share with no answers behind it as Not known, with the reason in its tip', () => {
    const empty = slots({ ...OWN_READ, prompts: [] }, 'google_ai_overview');
    const top = empty[3];
    expect(top).toMatchObject({ value: 'Not known', unknown: true });
    expect(top?.tip).toContain('No answers cite your site');
    expect(empty.filter((slot) => slot.unknown)).toHaveLength(1);
  });

  it('puts the definition, the denominator and the counting rule in the tip, and the figure in the spoken name', () => {
    const answers = slots(OWN_READ, 'google_ai_overview')[0];
    expect(answers?.tip).toMatch(
      /^How many AI answers in the sample cite a page of your site\. In the Google AI Overview sample for India\./,
    );
    expect(answers?.spoken).toMatch(/^Answers citing you: 82\. /);
  });
});
