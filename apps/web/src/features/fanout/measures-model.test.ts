import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { measureSlots } from './measures-model';
import messages from '../../../messages/en.json';
import type { FanoutOverview } from '@/lib/fanout';

const t = createTranslator({ locale: 'en', messages, namespace: 'fanout.page' });

const TOTALS: FanoutOverview['totals'] = {
  answers: 120,
  answers_with_fanout: 80,
  answers_with_retrieval: 70,
  answers_not_stored: 10,
  answers_truncated: 0,
  distinct_queries: 214,
  fanout_mean: 2.46,
  fanout_max: 9,
  own_retrieved: 20,
  own_cited: 8,
};
const slots = (totals: FanoutOverview['totals']) => measureSlots({ totals, platform: 'ChatGPT' }, t);

describe('the five measures of the strip', () => {
  it('reads each number from the totals, with the count behind every share', () => {
    const list = slots(TOTALS);
    expect(list.map((slot) => slot.id)).toEqual(['searched', 'perAnswer', 'distinct', 'retrieved', 'cited']);
    expect(list.map((slot) => slot.label)).toEqual([
      'Answers that searched',
      'Fan-out queries per answer',
      'Fan-out queries',
      'Your site retrieved',
      'Your site cited',
    ]);
    expect(list.map((slot) => slot.value)).toEqual(['67%', '2.5', '214', '25%', '10%']);
    expect(list.map((slot) => slot.context)).toEqual([
      '80 of 120 answers',
      'up to 9',
      'different wordings',
      '20 of 80 answers',
      '8 of 80 answers',
    ]);
    expect(list.some((slot) => slot.unknown)).toBe(false);
  });

  it('says in the tip of "retrieved" that pages are known for some answers only, when some are not stored', () => {
    expect(slots(TOTALS)[3]?.tip).toContain('known for some answers only');
    expect(slots({ ...TOTALS, answers_not_stored: 0 })[3]?.tip).not.toContain('known for some answers only');
  });

  it('is "not known", never 0%, when no answer searched, and keeps the fan-out query count', () => {
    const list = slots({
      ...TOTALS,
      answers_with_fanout: 0,
      answers_not_stored: 0,
      own_retrieved: 0,
      own_cited: 0,
      fanout_mean: null,
      fanout_max: null,
      distinct_queries: 0,
    });
    expect(list.map((slot) => slot.value)).toEqual(['0%', 'Not known', '0', 'Not known', 'Not known']);
    expect(list.map((slot) => slot.unknown)).toEqual([false, true, false, true, true]);
    expect(list[1]?.context).toBe('');
    expect(list[4]?.tip).toBe('No ChatGPT answer searched in this period.');
  });

  it('is "not known" for the first share when no answer was read at all', () => {
    const [searched] = slots({ ...TOTALS, answers: 0, answers_with_fanout: 0 });
    expect(searched?.value).toBe('Not known');
    expect(searched?.unknown).toBe(true);
  });
});
