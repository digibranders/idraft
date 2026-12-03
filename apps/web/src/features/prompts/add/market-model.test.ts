import { describe, expect, it } from 'vitest';

import { engineSettingsHref } from './market-model';

describe('the engine settings link', () => {
  it('is the project’s engine settings, read from the page the dialog is on', () => {
    expect(engineSettingsHref('/digibranders/fynix/ai/prompts')).toBe('/digibranders/fynix/settings/engines');
  });

  it('is absent where the address names no project', () => {
    expect(engineSettingsHref(null)).toBeNull();
    expect(engineSettingsHref('/')).toBeNull();
    expect(engineSettingsHref('/digibranders')).toBeNull();
    expect(engineSettingsHref('/Digi Branders/fynix')).toBeNull();
  });
});
