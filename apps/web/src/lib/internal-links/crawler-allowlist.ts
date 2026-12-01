/**
 * What a site owner lets in so the crawl is not refused (401, 403, 429). The crawl is made by DataForSEO's
 * OnPage crawler, not by us, so these are its addresses and its agent. Read on 2026-12-01 from DataForSEO's help
 * article "Troubleshooting OnPage API" (updated 29.09.2023), section "Whitelist the crawler's IP addresses"; the
 * agent is the one that article gives for robots.txt. DataForSEO support confirmed on 2026-12-01 that both are
 * current, and that a rule must match the addresses and the agent together. DataForSEO can change the list: check
 * the article before editing, and tell owners the list is theirs to keep current.
 */
export const CRAWLER_AGENT = 'Mozilla/5.0 (compatible; RSiteAuditor)';

export const CRAWLER_IPS: readonly string[] = [
  '94.130.93.30',
  '168.119.141.170',
  '168.119.99.190',
  '168.119.99.191',
  '168.119.99.192',
  '168.119.99.193',
  '168.119.99.194',
  '68.183.60.34',
  '134.209.42.109',
  '68.183.60.80',
  '68.183.54.131',
  '68.183.49.222',
  '68.183.149.30',
  '68.183.157.22',
  '68.183.149.129',
];

/** The crawler connects over these ports only. */
export const CRAWLER_PORTS = '80 and 443';

/** The addresses as one line a firewall rule accepts, or a person pastes: "a, b, c". */
export const crawlerIpList = (): string => CRAWLER_IPS.join(', ');
