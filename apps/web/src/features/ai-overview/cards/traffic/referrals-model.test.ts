import { describe, expect, it } from 'vitest';

import {
  assistantMark,
  assistantName,
  referralBars,
  referralsMeasured,
  referralsStanding,
  referralsTotal,
  valueChange,
  type ReferralsResponse,
} from './referrals-model';

const META: ReferralsResponse['meta'] = {
  connected: true,
  collected_through: '2026-11-11',
  collected_since: '2026-08-28',
  last_success_at: null,
  window: { from: '2026-10-15', to: '2026-11-11', timezone: 'UTC' },
  compare_window: null,
  window_collected: true,
  rules_version: 1,
  lower_bound: true,
  notes: [],
};
const ROW: ReferralsResponse['data'][number] = {
  key: 'chatgpt',
  own_rules: { sessions: 5, engaged_sessions: 3, key_events: null, previous: null },
  ga4_ai_assistant_channel: null,
  difference: null,
};

const standing = (data: ReferralsResponse['data'], meta: Partial<ReferralsResponse['meta']>): string =>
  JSON.stringify(referralsStanding({ data, meta: { ...META, ...meta } }));

describe('referralsStanding, the one place that tells a zero from visits not collected', () => {
  it('is not connected, not collected, or a real zero only when the route says the period is collected in full', () => {
    expect(standing([], { connected: false, collected_through: null, window_collected: false })).toBe(
      '{"kind":"not_connected"}',
    );
    expect(standing([], { collected_through: null, window_collected: false })).toBe('{"kind":"not_collected"}');
    expect(standing([], { window_collected: true })).toBe('{"kind":"zero"}');
  });

  it('is never a zero when the period is not collected in full, whatever the last collected day is', () => {
    expect(standing([], { collected_through: '2026-11-10', window_collected: false })).toBe(
      '{"kind":"before_period_end","through":"2026-11-10","since":null}',
    );
    // The first collected day is after the start of the period: the days before it were never read
    expect(standing([], { collected_since: '2026-11-01', window_collected: false })).toBe(
      '{"kind":"before_period_end","through":"2026-11-11","since":"2026-11-01"}',
    );
    // A first collected day that is not recorded, or is at or before the start, is not said
    expect(standing([], { collected_since: null, window_collected: false })).toBe(
      '{"kind":"before_period_end","through":"2026-11-11","since":null}',
    );
  });

  it('shows rows, and says how far they are collected only when the period is not collected in full', () => {
    expect(standing([ROW], {})).toBe('{"kind":"rows","through":null,"since":null}');
    expect(standing([ROW], { collected_through: '2026-11-03', window_collected: false })).toBe(
      '{"kind":"rows","through":"2026-11-03","since":null}',
    );
    expect(standing([ROW], { collected_since: '2026-10-20', window_collected: false })).toBe(
      '{"kind":"rows","through":"2026-11-11","since":"2026-10-20"}',
    );
  });
});

describe('referralBars', () => {
  it('orders by the visits of the chosen classifier, then by name, and leaves out a classifier with no count', () => {
    const rows: ReferralsResponse['data'] = [
      ROW,
      { ...ROW, key: 'gemini', own_rules: { sessions: 9, engaged_sessions: 3, key_events: null, previous: null } },
      {
        ...ROW,
        key: 'claude',
        own_rules: null,
        ga4_ai_assistant_channel: { sessions: 7, engaged_sessions: 1, key_events: null, previous: null },
      },
      // An unknown count is left out of the bars, never drawn as 0
      { ...ROW, key: 'grok', own_rules: { sessions: null, engaged_sessions: null, key_events: null, previous: null } },
    ];
    expect(referralBars(rows, 'own_rules').map((bar) => bar.name)).toEqual(['Gemini', 'ChatGPT']);
    expect(referralBars(rows, 'ga4_ai_assistant_channel').map((bar) => bar.name)).toEqual(['Claude']);
  });

  it('keeps an unknown previous unknown, never 0', () => {
    expect(referralBars([ROW], 'own_rules')[0]?.previous).toBeNull();
  });

  it('names the GA4 channel rows, which are keyed by the visit source, as the platform and joins sources of one', () => {
    const counts = (sessions: number, previous: number | null): ReferralsResponse['data'][number]['own_rules'] => ({
      sessions,
      engaged_sessions: sessions - 1,
      key_events: null,
      previous: previous === null ? null : { sessions: previous, engaged_sessions: null, key_events: null },
    });
    const rows: ReferralsResponse['data'] = [
      { ...ROW, key: 'chatgpt.com', own_rules: null, ga4_ai_assistant_channel: counts(65, 60) },
      { ...ROW, key: 'chat.openai.com', own_rules: null, ga4_ai_assistant_channel: counts(5, 4) },
      { ...ROW, key: 'gemini.google.com', own_rules: null, ga4_ai_assistant_channel: counts(5, null) },
    ];
    const bars = referralBars(rows, 'ga4_ai_assistant_channel');
    expect(bars.map((bar) => [bar.key, bar.name, bar.sessions, bar.engaged, bar.previous])).toEqual([
      ['chatgpt', 'ChatGPT', 70, 68, 64],
      ['gemini', 'Gemini', 5, 4, null],
    ]);
  });
});

describe('referralsMeasured', () => {
  it('is false only for the one platform chosen whose visits Google Analytics files under organic search', () => {
    expect(referralsMeasured(null)).toBe(true);
    expect(referralsMeasured('chatgpt_web')).toBe(true);
    expect(referralsMeasured('google_ai_mode')).toBe(false);
    expect(referralsMeasured('google_ai_overview')).toBe(false);
  });
});

describe('referralsTotal', () => {
  it('adds the visits of every platform the classifier counts, and is unknown when it counts none', () => {
    const rows: ReferralsResponse['data'] = [
      ROW,
      { ...ROW, key: 'gemini', own_rules: { sessions: 9, engaged_sessions: 3, key_events: null, previous: null } },
      { ...ROW, key: 'grok', own_rules: { sessions: null, engaged_sessions: null, key_events: null, previous: null } },
    ];
    expect(referralsTotal(rows, 'own_rules')).toBe(14);
    // No row has a count under the GA4 channel: unknown, never 0
    expect(referralsTotal(rows, 'ga4_ai_assistant_channel')).toBeNull();
  });
});

describe('valueChange', () => {
  const counts = (sessions: number | null): { sessions: number | null; engaged_sessions: number | null } => ({
    sessions,
    engaged_sessions: null,
  });

  it('is the visits minus the compared visits, and nothing when either is unknown', () => {
    expect(valueChange({ ...counts(12), previous: counts(5) })?.value).toBe(7);
    expect(valueChange({ ...counts(3), previous: counts(5) })?.value).toBe(-2);
    expect(valueChange({ ...counts(12), previous: null })).toBeNull();
    expect(valueChange({ ...counts(12), previous: counts(null) })).toBeNull();
    expect(valueChange({ ...counts(null), previous: counts(5) })).toBeNull();
    expect(valueChange(null)).toBeNull();
  });
});

describe('assistantName', () => {
  it('uses the fixed names and title-cases a code it does not know', () => {
    expect(assistantName('meta_ai')).toBe('Meta AI');
    expect(assistantName('chatgpt')).toBe('ChatGPT');
    expect(assistantName('new_assistant')).toBe('New Assistant');
  });

  it('knows the visit sources of the GA4 channel, with or without a leading www', () => {
    expect(assistantName('chatgpt.com')).toBe('ChatGPT');
    expect(assistantName('gemini.google.com')).toBe('Gemini');
    expect(assistantName('www.perplexity.ai')).toBe('Perplexity');
    expect(assistantMark('chat.openai.com')).toBe('chatgpt_web');
    expect(assistantMark('gemini.google.com')).toBe('gemini_web');
    expect(assistantMark('perplexity.ai')).toBeNull();
  });
});
