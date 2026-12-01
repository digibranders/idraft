'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { ReadOnlyField, ReadOnlyList } from '@/components/ui/read-only-field';
import { toast } from '@/components/ui/toast';
import { copyText } from '@/lib/dom/clipboard';
import { CRAWLER_AGENT, CRAWLER_PORTS, crawlerIpList } from '@/lib/internal-links/crawler-allowlist';

export interface AllowCrawlerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The site the crawl reads, named in the message the person copies for their host. */
  host: string;
}

/**
 * What to ask the person who runs the site's firewall: the crawler's addresses and agent, and one rule that lets
 * them in. Nothing here changes the project; the one action copies a message to send on.
 */
export function AllowCrawlerDialog({ open, onOpenChange, host }: AllowCrawlerDialogProps): ReactElement {
  const t = useTranslations('internalLinks.coverage.allow');
  const common = useTranslations('common');
  const ips = crawlerIpList();

  const copyRequest = (): void => {
    const message = t('request', { host, agent: CRAWLER_AGENT, ips, ports: CRAWLER_PORTS });
    void copyText(message).then((copied) =>
      toast(copied ? { type: 'success', title: t('copied') } : { type: 'error', title: common('copy.failed') }),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md">
      <DialogHeader title={t('title')} description={t('description', { host })} closeLabel={common('close')} />
      <DialogBody>
        <div className="flex flex-col gap-4">
          <ReadOnlyList>
            <ReadOnlyField label={t('agentLabel')} value={CRAWLER_AGENT} font="mono" />
            <ReadOnlyField
              label={t('ipsLabel')}
              value={ips}
              font="mono"
              reason={t('ipsReason', { ports: CRAWLER_PORTS })}
            />
          </ReadOnlyList>
          <div className="flex flex-col gap-1.5">
            <h3 className="type-label">{t('cloudflareTitle')}</h3>
            <p className="type-body">{t('cloudflareSteps')}</p>
          </div>
          <p className="type-meta">{t('upkeep')}</p>
        </div>
      </DialogBody>
      <DialogFooter
        primary={
          <Button variant="primary" onClick={copyRequest}>
            {t('copy')}
          </Button>
        }
        secondary={
          <DialogClose>
            <Button variant="secondary">{common('close')}</Button>
          </DialogClose>
        }
      />
    </Dialog>
  );
}
