import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { parseBoard } from './board-state';
import { ScopeToolbar, scopeFilterValues, scopeFromFilterValues, type ScopeToolbarProps } from './scope-toolbar';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

const TRACKED = ['HubSpot', 'Pipedrive', 'Salesforce', 'Zoho', 'Freshsales', 'Close'].map((name, index) => ({
  id: `c${String(index + 1)}`,
  name,
  colorIndex: index + 2,
  domain: `${name.toLowerCase()}.com`,
}));
const ENGINES = [
  { code: 'chatgpt_web', label: 'ChatGPT' },
  { code: 'gemini_web', label: 'Gemini' },
] as const;

function setup(overrides: Partial<ScopeToolbarProps> = {}) {
  const onChange = vi.fn();
  const props: ScopeToolbarProps = {
    state: parseBoard(
      {},
      { engines: ['chatgpt_web', 'gemini_web'], terms: new Set(['t1']), tracked: TRACKED.map((c) => c.id) },
    ),
    engines: ENGINES,
    terms: [{ id: 't1', name: 'Pricing' }],
    tracked: TRACKED,
    onChange,
    pickerOpen: false,
    onPickerOpenChange: vi.fn(),
    ...overrides,
  };
  return { onChange, props, ...renderWithProviders(<ScopeToolbar {...props} />) };
}

describe('the Citations header row', () => {
  it('names the page for screen readers and draws no selects: Platform and Group are filters', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1, name: 'Citations' })).toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Add a filter' })).toBeVisible();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('shows the scope as chips and clears it', async () => {
    const { user, onChange } = setup({
      state: { ...parseBoard({}, { engines: null, terms: null, tracked: null }), platform: 'gemini_web', group: 't1' },
    });
    expect(screen.getByRole('button', { name: 'Platform: Gemini. Edit filter' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onChange).toHaveBeenCalledWith({ platform: 'all', group: 'all' });
  });

  it('reads an unknown platform as every platform', () => {
    expect(scopeFromFilterValues({ platform: { kind: 'enum', values: ['nope'] } }, ENGINES)).toEqual({
      platform: 'all',
      group: 'all',
    });
    expect(scopeFilterValues({ platform: 'all', group: 'all' })).toEqual({});
  });

  it('says the first two competitors and how many more (C 135 to 140)', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Competitors: HubSpot, Pipedrive, Salesforce' })).toHaveTextContent(
      'Competitors:HubSpot, Pipedrive +1',
    );
  });

  it('keeps the tracked order, counts the choice and disables the rest at five (C 142 to 167)', async () => {
    const onPickerOpenChange = vi.fn();
    const { user, onChange } = setup({
      pickerOpen: true,
      onPickerOpenChange,
      state: { ...parseBoard({}, { engines: null, terms: null, tracked: null }), competitors: ['c3', 'c1'] },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Competitors to compare' });
    expect(within(dialog).getByText('2 of 5')).toBeInTheDocument();
    const pipedrive = within(dialog).getByRole('checkbox', { name: 'Pipedrive' });
    // The label's ::after covers the row, so a click anywhere on it toggles (jsdom cannot click a pseudo-element):
    // the Checkbox's wrapper hands the classes to its label, and the row is the positioning context
    const checkbox = pipedrive.closest('[data-slot="checkbox"]');
    expect(checkbox).toHaveClass('*:after:absolute', '*:after:inset-0');
    expect(checkbox?.querySelector('label')).toContainElement(pipedrive);
    expect(checkbox?.parentElement).toHaveClass('relative');
    await user.click(pipedrive);
    expect(onChange).toHaveBeenCalledWith({ competitors: ['c1', 'c2', 'c3'] });
    expect(onPickerOpenChange).not.toHaveBeenCalledWith(false);
    expect(within(dialog).getByText('Up to 5 tracked competitors. Manage the list in Settings.')).toBeInTheDocument();
  });

  it('disables the competitors past five', async () => {
    setup({
      pickerOpen: true,
      state: {
        ...parseBoard({}, { engines: null, terms: null, tracked: null }),
        competitors: ['c1', 'c2', 'c3', 'c4', 'c5'],
      },
    });
    // Base UI's checkbox is a span with `role="checkbox"`, so it carries `aria-disabled`, not `disabled`
    expect(await screen.findByRole('checkbox', { name: 'Close' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('checkbox', { name: 'HubSpot' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('is accessible', async () => {
    const { container } = setup();
    expect(await axe(container)).toHaveNoViolations();
  });
});
