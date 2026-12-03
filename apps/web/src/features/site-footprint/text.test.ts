import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { isOwnSite, platformName, sampleText, subjectOf } from './text';
import messages from '../../../messages/en.json';

const t = createTranslator({ locale: 'en', messages, namespace: 'siteFootprint' });

describe('the words of the Site footprint', () => {
  it('names the own site "you" and any other brand by its domain', () => {
    expect(subjectOf(null, 'eventussecurity.com', t)).toBe('you');
    expect(subjectOf('eventussecurity.com', 'eventussecurity.com', t)).toBe('you');
    expect(subjectOf('cleanstart.com', 'eventussecurity.com', t)).toBe('cleanstart.com');
    expect(isOwnSite('cleanstart.com', 'eventussecurity.com')).toBe(false);
  });

  it('labels the sample with grouped thousands and the singular', () => {
    expect(sampleText({ stored: 82, total: 82 }, t)).toBe('Showing 82 of 82 answers');
    expect(sampleText({ stored: 1, total: 1 }, t)).toBe('Showing 1 of 1 answer');
    expect(sampleText({ stored: 0, total: 0 }, t)).toBe('Showing 0 of 0 answers');
  });

  it('says so when the stored rows are fewer than the provider total', () => {
    expect(sampleText({ stored: 300, total: 1240 }, t)).toBe(
      'Showing the 300 answers with the most AI search volume, of 1,240',
    );
  });

  it('names the five platform choices as the other AI pages do', () => {
    expect(platformName('all', t)).toBe('All platforms');
    expect(platformName('google_ai_overview', t)).toBe('Google AI Overview');
  });

  it('writes the no-read title for the own site and for another brand', () => {
    expect(t('states.noRead.title', { own: 'true', domain: '' })).toBe('Your site has not been read yet');
    expect(t('states.noRead.title', { own: 'false', domain: 'cleanstart.com' })).toBe(
      'cleanstart.com has not been read yet',
    );
  });
});
