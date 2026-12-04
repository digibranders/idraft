import { describe, expect, it } from 'vitest';

import { parseQueryTargetId, queryTargetId } from './targets';
import { parseInspectTarget } from '@/lib/inspector/placement';

describe('the id of a fan-out query drawer', () => {
  it('round trips the engine and the text, spaces and colons included', () => {
    const id = queryTargetId('chatgpt_web', 'best soc 2: audit firms 2026');
    expect(id).not.toMatch(/\s/);
    expect(parseQueryTargetId(id)).toEqual({ engine: 'chatgpt_web', text: 'best soc 2: audit firms 2026' });
  });

  it('is an inspector target of the type fanout-query, and fanout-prompt takes a prompt id', () => {
    const id = queryTargetId('chatgpt_web', 'soc 2 audit');
    expect(parseInspectTarget(`fanout-query:${id}`)).toEqual({ type: 'fanout-query', id });
    expect(parseInspectTarget('fanout-prompt:0192d1a8-9a01-7b44-8c2d-1f0e9d8c7b01')).toEqual({
      type: 'fanout-prompt',
      id: '0192d1a8-9a01-7b44-8c2d-1f0e9d8c7b01',
    });
  });

  it('opens nothing for an id that is not one', () => {
    expect(parseQueryTargetId('chatgpt_web')).toBeNull();
    expect(parseQueryTargetId(':text')).toBeNull();
    expect(parseQueryTargetId('chatgpt_web:')).toBeNull();
    expect(parseQueryTargetId('chatgpt_web:100%')).toBeNull();
  });
});
