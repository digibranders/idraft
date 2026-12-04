import { describe, expect, it } from 'vitest';

import { parseQueryTargetId, queryTargetId } from './targets';
import { parseInspectTarget } from '@/lib/inspector/placement';

describe('the id of a fan-out query drawer', () => {
  it('round trips the engine and the text, spaces and colons included', () => {
    const id = queryTargetId('chatgpt_web', 'best soc 2: audit firms 2026');
    expect(id).not.toMatch(/\s/);
    expect(parseQueryTargetId(id)).toEqual({ engine: 'chatgpt_web', text: 'best soc 2: audit firms 2026' });
  });

  it('writes a space as an underscore and encodes only what would be ambiguous', () => {
    const id = queryTargetId('chatgpt_web', 'soc 2 a_b 100%\ttest');
    expect(id).toBe('chatgpt_web:soc_2_a%5Fb_100%25%09test');
    expect(parseQueryTargetId(id)).toEqual({ engine: 'chatgpt_web', text: 'soc 2 a_b 100%\ttest' });
  });

  it('is an inspector target of the type fanout-query, and fanout-prompt takes a prompt id', () => {
    const id = queryTargetId('chatgpt_web', 'soc 2 audit');
    expect(parseInspectTarget(`fanout-query:${id}`)).toEqual({ type: 'fanout-query', id });
    expect(parseInspectTarget('fanout-prompt:0192d1a8-9a01-7b44-8c2d-1f0e9d8c7b01')).toEqual({
      type: 'fanout-prompt',
      id: '0192d1a8-9a01-7b44-8c2d-1f0e9d8c7b01',
    });
  });

  it('survives the address for punctuation, a site: operator and non-Latin text', () => {
    for (const text of ['c++ & c# "soc"? #1', 'site:example.com soc 2', 'бест сок аудит', '最佳 soc 审计', 'a+b=c&d']) {
      const id = queryTargetId('chatgpt_web', text);
      const address = new URLSearchParams({ inspect: `fanout-query:${id}` }).toString();
      const target = parseInspectTarget(new URLSearchParams(address).get('inspect'));
      expect(target?.type).toBe('fanout-query');
      expect(parseQueryTargetId(target?.id ?? '')).toEqual({ engine: 'chatgpt_web', text });
    }
  });

  it('opens nothing for an id that is not one', () => {
    expect(parseQueryTargetId('chatgpt_web')).toBeNull();
    expect(parseQueryTargetId(':text')).toBeNull();
    expect(parseQueryTargetId('chatgpt_web:')).toBeNull();
    expect(parseQueryTargetId('chatgpt_web:100%')).toBeNull();
  });
});
