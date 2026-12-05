import { screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import { useCompare } from './use-compare';
import { renderWithProviders } from '@/test/render';

function Probe(): ReactElement {
  const { compare, kind, setCompare, setMode } = useCompare();
  return (
    <div>
      <output aria-label="compare">{compare ? 'on' : 'off'}</output>
      <output aria-label="kind">{kind}</output>
      <button type="button" onClick={() => setMode('year')}>
        last year
      </button>
      <button type="button" onClick={() => setCompare(false)}>
        turn off
      </button>
      <button type="button" onClick={() => setCompare(true)}>
        turn on
      </button>
    </div>
  );
}

interface Write {
  queryString: string;
  history: string | undefined;
}

const render = (searchParams: string): ReturnType<typeof renderWithProviders> & { writes: Write[] } => {
  const writes: Write[] = [];
  const rendered = renderWithProviders(<Probe />, {
    searchParams,
    onUrlUpdate: ({ queryString, options }) => writes.push({ queryString, history: options.history }),
  });
  return { ...rendered, writes };
};

describe('useCompare', () => {
  it('reads no cmp key as on: the table opens compared with the period before, like the other pages', () => {
    render('');
    expect(screen.getByLabelText('compare')).toHaveTextContent('on');
    expect(screen.getByLabelText('kind')).toHaveTextContent('previous_period');
  });

  it('reads an older link, cmp=previous, as on', () => {
    render('?cmp=previous');
    expect(screen.getByLabelText('compare')).toHaveTextContent('on');
  });

  it('reads cmp=off as off', () => {
    render('?cmp=off');
    expect(screen.getByLabelText('compare')).toHaveTextContent('off');
  });

  it('writes cmp=off with history replace when set to off', async () => {
    const { user, writes } = render('?tab=prompts');
    await user.click(screen.getByRole('button', { name: 'turn off' }));
    await waitFor(() => expect(writes.at(-1)?.queryString).toContain('cmp=off'));
    expect(writes.at(-1)?.queryString).toContain('tab=prompts');
    expect(writes.at(-1)?.history).toBe('replace');
    expect(screen.getByLabelText('compare')).toHaveTextContent('off');
  });

  it('removes the key when set to on, because a default writes nothing', async () => {
    const { user, writes } = render('?cmp=off&tab=prompts');
    await user.click(screen.getByRole('button', { name: 'turn on' }));
    await waitFor(() => expect(writes.at(-1)?.queryString).not.toContain('cmp'));
    expect(writes.at(-1)?.queryString).toContain('tab=prompts');
    expect(screen.getByLabelText('compare')).toHaveTextContent('on');
  });

  it('reads cmp=year as on, with the same dates a year earlier', () => {
    render('?cmp=year');
    expect(screen.getByLabelText('compare')).toHaveTextContent('on');
    expect(screen.getByLabelText('kind')).toHaveTextContent('previous_year');
  });

  it('writes cmp=year with history replace when the mode is year', async () => {
    const { user, writes } = render('');
    await user.click(screen.getByRole('button', { name: 'last year' }));
    await waitFor(() => expect(writes.at(-1)?.queryString).toContain('cmp=year'));
    expect(writes.at(-1)?.history).toBe('replace');
  });

  it('reads an unknown value as on, with the period before, and leaves the address as it is', () => {
    const { writes } = render('?cmp=previous_year');
    expect(screen.getByLabelText('compare')).toHaveTextContent('on');
    expect(screen.getByLabelText('kind')).toHaveTextContent('previous_period');
    expect(writes).toEqual([]);
  });
});
