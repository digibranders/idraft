import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AllowCrawlerDialog } from './allow-crawler-dialog';
import { CoverageNote } from './crawl-states';
import { copyText } from '@/lib/dom/clipboard';
import { CRAWLER_AGENT, CRAWLER_IPS } from '@/lib/internal-links/crawler-allowlist';
import type { CrawlRun } from '@/lib/internal-links/types';
import { crawlsOf, EVENTUS } from '@/mocks/internal-links-world';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

vi.mock('@/lib/dom/clipboard', () => ({ copyText: vi.fn(() => Promise.resolve(true)) }));

afterEach(() => vi.mocked(copyText).mockClear());

// Built from code points, so this file does not contain the characters it looks for.
const DASHES = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

const refused = (): CrawlRun => ({
  ...(crawlsOf(EVENTUS.project_id)[0] as CrawlRun),
  pages_crawled: 1000,
  pages_blocked: 60,
});

describe('what to ask a site to allow', () => {
  it('lists the crawler agent and every address', () => {
    renderWithProviders(<AllowCrawlerDialog open onOpenChange={() => undefined} host="example.com" />);
    expect(screen.getByText(CRAWLER_AGENT)).toBeInTheDocument();
    const shown = screen.getByText(/94\.130\.93\.30/).textContent ?? '';
    expect(CRAWLER_IPS.every((ip) => shown.includes(ip))).toBe(true);
    expect(CRAWLER_IPS).toHaveLength(15);
  });

  it('copies a message that names the site, the agent and the addresses', async () => {
    renderWithProviders(<AllowCrawlerDialog open onOpenChange={() => undefined} host="example.com" />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy message' }));
    const message = vi.mocked(copyText).mock.calls[0]?.[0] ?? '';
    expect(message).toContain('example.com');
    expect(message).toContain(CRAWLER_AGENT);
    expect(CRAWLER_IPS.every((ip) => message.includes(ip))).toBe(true);
    expect(message).not.toMatch(DASHES);
  });

  it('has no accessibility violations', async () => {
    renderWithProviders(<AllowCrawlerDialog open onOpenChange={() => undefined} host="example.com" />);
    expect(await axe(document.body)).toHaveNoViolations();
  });
});

describe('the coverage note', () => {
  it('opens the dialog from Allow our crawler when it knows the site', async () => {
    renderWithProviders(<CoverageNote run={refused()} host="example.com" />);
    await userEvent.click(screen.getByRole('button', { name: 'Allow our crawler' }));
    expect(await screen.findByRole('dialog', { name: 'Allow our crawler' })).toBeInTheDocument();
  });

  it('offers nothing to open without the site', () => {
    renderWithProviders(<CoverageNote run={refused()} />);
    expect(screen.queryByRole('button', { name: 'Allow our crawler' })).toBeNull();
  });
});
