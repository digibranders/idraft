'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState, type ComponentProps, type ReactElement } from 'react';

import { groupChipOf } from './group-chip-model';
import {
  GROUP_MEMBERS,
  GROUP_MEMBERS_REMOVE,
  refreshAfterWrite,
  type KeywordDetail,
  type KeywordScope,
} from './inspector-queries';
import {
  useEnsureGroups,
  useGroupChoices,
  useGroupMessages,
  useGroupPathCheck,
  type GroupChoice,
} from '../groups/group-choices';
import { GroupPicker } from '../groups/group-picker';
import { refreshGroups } from '../taxonomy-queries';
import { Button } from '@/components/ui/button';
import { FormAlert } from '@/components/ui/form-alert';
import { Popover } from '@/components/ui/popover';
import { TAG_CLASS } from '@/components/ui/tag';
import { Tooltip } from '@/components/ui/tooltip';
import { announce } from '@/lib/a11y/announcer';
import { apiMutation } from '@/lib/api/query';
import { cn } from '@/lib/utils';

/**
 * The keyword's group in the drawer's header: the first group, and "+N" for the others, with every group in
 * the tooltip. A member who may write opens the group picker from it; saving adds the keyword to each group
 * chosen and removes it from each left out, as the drawer's Groups and tags card did. A keyword in no group
 * has no chip: it is filed through the table's Move to group.
 */
export function GroupChip({
  scope,
  detail,
  canWrite,
}: {
  scope: KeywordScope;
  detail: KeywordDetail;
  canWrite: boolean;
}): ReactElement | null {
  const t = useTranslations('rankings.inspector.groupChip');
  const [open, setOpen] = useState(false);
  const chip = groupChipOf(detail.groups);
  if (chip === null) return null;
  const text = (
    <>
      <span className="truncate">{chip.first}</span>
      {chip.more === 0 ? null : <span className="text-foreground-tertiary">{t('more', { count: chip.more })}</span>}
    </>
  );
  if (!canWrite) {
    return (
      <Tooltip content={chip.all} purpose="label">
        <button
          type="button"
          aria-label={t('label', { groups: chip.all })}
          className={cn(TAG_CLASS, 'max-w-48 cursor-default focus-visible:focus-ring')}
        >
          {text}
        </button>
      </Tooltip>
    );
  }
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      title={t('title')}
      width="wide"
      trigger={
        <ChipButton label={t('edit', { groups: chip.all })} tooltip={chip.all}>
          {text}
        </ChipButton>
      }
    >
      <GroupEditor scope={scope} detail={detail} onDone={() => setOpen(false)} />
    </Popover>
  );
}

function GroupEditor({
  scope,
  detail,
  onDone,
}: {
  scope: KeywordScope;
  detail: KeywordDetail;
  onDone: () => void;
}): ReactElement {
  const t = useTranslations('rankings.inspector.groupChip');
  const inspector = useTranslations('rankings.inspector');
  const common = useTranslations('common');
  const queryClient = useQueryClient();
  const groups = useGroupChoices(scope);
  const ensureGroups = useEnsureGroups(scope);
  const checkGroupPaths = useGroupPathCheck();
  const groupMessages = useGroupMessages();
  const addMembers = useMutation(apiMutation('post', GROUP_MEMBERS));
  const removeMembers = useMutation(apiMutation('post', GROUP_MEMBERS_REMOVE));
  const pickerId = useId();
  const [alert, setAlert] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // What the keyword had when the picker opened: a teammate's change that arrives meanwhile is not undone
  const [initial] = useState((): GroupChoice[] =>
    detail.groups.map((group) => ({
      kind: 'existing',
      key: group.group_id,
      groupId: group.group_id,
      path: group.path,
      count: groups.byId.get(group.group_id)?.count ?? 0,
    })),
  );
  const [chosen, setChosen] = useState<readonly GroupChoice[]>(initial);
  const initialIds = initial.flatMap((choice) => (choice.kind === 'existing' ? [choice.groupId] : []));
  const project = { workspace_id: scope.workspaceId, project_id: scope.projectId };
  const id = detail.tracked_keyword_id;

  const save = async (): Promise<void> => {
    setAlert(null);
    // A typed path that cannot become a group is named before anything is created or sent
    const pathError = checkGroupPaths(chosen);
    if (pathError !== null) {
      setAlert(pathError);
      return;
    }
    setSaving(true);
    // Each request is whole on its own; a retry after a partial save sends them again, which changes nothing twice
    let landed = 0;
    // Groups made by this save stay when a later request fails; a retry reuses them
    let made: readonly string[] = [];
    try {
      let groupIds: string[];
      try {
        const ensured = await ensureGroups(chosen);
        groupIds = ensured.groups.map((group) => group.groupId);
        made = ensured.made;
      } catch (error) {
        setAlert(groupMessages.refusal(error, { single: true }));
        return;
      }
      const before = new Set(initialIds);
      const after = new Set(groupIds);
      for (const groupId of groupIds.filter((group) => !before.has(group))) {
        await addMembers.mutateAsync({
          params: { path: { ...project, group_id: groupId } },
          body: { tracked_keyword_ids: [id] },
        });
        landed += 1;
      }
      for (const groupId of initialIds.filter((group) => !after.has(group))) {
        await removeMembers.mutateAsync({
          params: { path: { ...project, group_id: groupId } },
          body: { tracked_keyword_ids: [id] },
        });
        landed += 1;
      }
      // The groups' keyword counts moved with the members
      if (landed > 0) void refreshGroups(queryClient, scope);
      await refreshAfterWrite(queryClient, scope);
      announce(inspector('savedAnnouncement', { section: t('title') }));
      onDone();
    } catch {
      // What landed shows once the picker closes; the picker keeps the choices for a retry
      void refreshAfterWrite(queryClient, scope);
      if (landed > 0) void refreshGroups(queryClient, scope);
      const failed = inspector(landed > 0 ? 'partialSave' : 'saveFailed');
      const note = groupMessages.leftover(made, { single: true });
      setAlert(note === null ? failed : `${failed} ${note}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {alert === null ? null : <FormAlert message={alert} />}
      <label htmlFor={pickerId} className="sr-only">
        {t('title')}
      </label>
      <GroupPicker scope={scope} id={pickerId} value={chosen} onValueChange={setChosen} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onDone} disabled={saving}>
          {common('cancel')}
        </Button>
        <Button variant="primary" size="sm" onClick={() => void save()} loading={saving}>
          {common('save')}
        </Button>
      </div>
    </div>
  );
}

/** The chip as a button. The popover hands its trigger props to this, so it passes them on to the button. */
function ChipButton({
  label,
  tooltip,
  className,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-label'> & { label: string; tooltip: string }): ReactElement {
  return (
    <Tooltip content={tooltip} purpose="label">
      <button
        type="button"
        {...props}
        aria-label={label}
        className={cn(TAG_CLASS, 'max-w-48 cursor-pointer hover:bg-neutral-border focus-visible:focus-ring', className)}
      >
        {children}
      </button>
    </Tooltip>
  );
}
