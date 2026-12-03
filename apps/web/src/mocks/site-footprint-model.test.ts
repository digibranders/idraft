import { describe, expect, it } from 'vitest';

import { ADDED_READ, OWN_READ } from './site-footprint-fixture';
import {
  coDomainRows,
  demandBands,
  lastRead,
  lastSeenMonths,
  overviewOf,
  pageRows,
  promptRows,
  sections,
  sourceMix,
  sourceMixByPlatform,
  strip,
} from './site-footprint-model';

describe('the footprint counting rules, on the captured reads', () => {
  it('counts the six measures of Google AI Overview as the preview does', () => {
    expect(strip(OWN_READ, 'google_ai_overview')).toMatchObject({
      answers: 82,
      volume: 108_930,
      pages: 19,
      other_domains: 199,
      seen_30d: 4,
    });
    expect(strip(OWN_READ, 'google_ai_overview').top_share).toBeCloseTo(0.46, 2);
  });

  it('counts the six measures of ChatGPT', () => {
    expect(strip(OWN_READ, 'chatgpt_web')).toMatchObject({ answers: 12, volume: 1645, pages: 8, other_domains: 42 });
    expect(strip(OWN_READ, 'chatgpt_web').top_share).toBeCloseTo(0.5, 2);
  });

  it('adds answers and pages under All platforms but never the modeled volume', () => {
    const all = strip(OWN_READ, 'all');
    expect(all.answers).toBe(94);
    expect(all.pages).toBe(26);
    expect(all.volume).toBeNull();
    expect(all.volume_by_platform).toEqual([
      { platform: 'google_ai_overview', volume: 108_930 },
      { platform: 'chatgpt_web', volume: 1645 },
    ]);
    expect(pageRows(OWN_READ, 'all', true).every((row) => row.volume === null)).toBe(true);
    // A prompt belongs to one platform: its own volume stays under All platforms, pages and domains have none
    expect(promptRows(OWN_READ, 'all').some((row) => row.volume === 33_100)).toBe(true);
  });

  it('counts the second read on its own: 9 and 4 answers, 7,710 and 17 modeled volume', () => {
    expect(strip(ADDED_READ, 'google_ai_overview')).toMatchObject({ answers: 9, volume: 7710 });
    expect(strip(ADDED_READ, 'chatgpt_web')).toMatchObject({ answers: 4, volume: 17 });
    expect(sourceMix(ADDED_READ, 'all').counts).toMatchObject({ own: 15, competitor: 0 });
    expect(pageRows(ADDED_READ, 'all', true).every((row) => row.url.includes('cleanstart.com'))).toBe(true);
  });

  it('splits the source mix per platform under All platforms only: 12% and 20% of the links are the own site', () => {
    const split = sourceMixByPlatform(OWN_READ, 'all');
    expect(Math.round((split?.google?.shares?.own ?? 0) * 100)).toBe(12);
    expect(Math.round((split?.chat_gpt?.shares?.own ?? 0) * 100)).toBe(20);
    expect(sourceMixByPlatform(OWN_READ, 'chatgpt_web')).toBeNull();
  });

  it('returns a top share of null when there are no answers', () => {
    expect(strip({ ...OWN_READ, prompts: [] }, 'all').top_share).toBeNull();
    expect(sourceMix({ ...OWN_READ, prompts: [] }, 'all').shares).toBeNull();
  });

  it('keeps every split equal to the whole', () => {
    const all = strip(OWN_READ, 'all');
    const bandTotal = demandBands(OWN_READ, 'all')
      .flatMap((band) => band.counts)
      .reduce((a, b) => a + b, 0);
    const seenTotal = lastSeenMonths(OWN_READ, 'all')
      .flatMap((month) => month.series.map((series) => series.answers))
      .reduce((a, b) => a + b, 0);
    expect(bandTotal).toBe(all.answers);
    expect(seenTotal).toBe(all.answers);
    expect(sections(OWN_READ, 'google_ai_overview').reduce((sum, part) => sum + part.pages, 0)).toBe(19);
  });

  it('gives the page rows the preview order: most answers first, the top page with 20', () => {
    const pages = pageRows(OWN_READ, 'google_ai_overview', true);
    expect(pages[0]?.answers).toBe(20);
    expect(pages.map((row) => row.answers)).toEqual([...pages.map((row) => row.answers)].sort((a, b) => b - a));
  });

  it('marks the owner of each cited domain; the sample holds no tracked competitor in the same answers', () => {
    const owners = new Set(coDomainRows(OWN_READ, 'google_ai_overview').map((row) => row.owner));
    expect([...owners].sort()).toEqual(['other', 'own']);
    expect(sourceMix(OWN_READ, 'all').counts.competitor).toBe(0);
    // A competitor domain in a cited link is told apart from anyone else
    const [first] = OWN_READ.prompts;
    if (first === undefined) throw new Error('The read has no answers');
    const withCompetitor = {
      ...OWN_READ,
      prompts: [{ ...first, s: [['https://www.cybernx.com/a', 'A'] as [string, string]] }],
    };
    expect(coDomainRows(withCompetitor, 'all')[0]?.owner).toBe('competitor');
  });

  it('states the sample as stored rows against the provider totals', () => {
    expect(lastRead(OWN_READ).rows).toEqual([
      { platform: 'google_ai_overview', stored: 82, total: 82 },
      { platform: 'chatgpt_web', stored: 12, total: 12 },
    ]);
    expect(overviewOf(ADDED_READ, 'all').sample).toEqual({ stored: 13, total: 13 });
  });

  it('answers a platform the source lacks with a reason and no numbers', () => {
    const overview = overviewOf(OWN_READ, 'gemini_web');
    expect(overview.strip).toBeNull();
    expect(overview.state_reason).toMatch(/Google AI Overview and ChatGPT/);
    expect(overview.availability.find((row) => row.platform === 'gemini_web')?.in_source).toBe(false);
  });
});
