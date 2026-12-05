'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { isValidElement, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { LinkButton } from '@/components/ui/link-button';
import type { MenuItemDef } from '@/components/ui/menu';
import { Tooltip } from '@/components/ui/tooltip';

/** What `LinkButton` asks of the link it renders. */
interface LinkProps {
  className?: string | undefined;
  children?: ReactNode;
}

/** Add prompts as the one primary action of an empty state, with its label at every width. */
export function AddEmptyPrimary({ onAdd }: { onAdd: () => void }): ReactElement {
  const t = useTranslations('prompts');
  return (
    <Button variant="primary" size="sm" icon={Plus} onClick={onAdd}>
      {t('addPrompts')}
    </Button>
  );
}

/**
 * The registry's alternatives as text actions beside the primary action of an empty state: a link for an item that
 * navigates, a button for the rest. An item that is off stays reachable by keyboard and says why in a tooltip.
 */
export function AddEmptyAlternatives({ alternatives }: { alternatives: readonly MenuItemDef[] }): ReactElement {
  return (
    <>
      {alternatives.map((item) => {
        const { link } = item;
        if (item.kind === 'link' && isValidElement<LinkProps>(link) && item.disabledReason === undefined) {
          return (
            <LinkButton key={item.id} render={link} variant="link" size="sm">
              {item.label}
            </LinkButton>
          );
        }
        const off = item.disabledReason !== undefined;
        const button = (
          <Button key={item.id} variant="link" size="sm" onClick={item.onSelect} disabled={off} focusableWhenDisabled>
            {item.label}
          </Button>
        );
        return item.disabledReason === undefined ? (
          button
        ) : (
          <Tooltip key={item.id} content={item.disabledReason} purpose="description">
            {button}
          </Tooltip>
        );
      })}
    </>
  );
}
