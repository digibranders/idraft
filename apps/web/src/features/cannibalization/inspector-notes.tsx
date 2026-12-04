'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactElement } from 'react';

import type { CannScope } from './cann-reads';
import { InlineError } from '@/components/app/status/inline-error';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { IconButton } from '@/components/ui/icon-button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { announce } from '@/lib/a11y/announcer';
import { browserTimeZone, formatDetailDateTime, formatInteger } from '@/lib/format';
import { useKeywordNoteWrites, useKeywordNotes, type KeywordNote } from '@/lib/keywords/notes';
import { NOTE_COUNT_FROM, NOTE_MAX } from '@/lib/pages/notes';
import { useCan } from '@/lib/permissions';

export interface InspectorNotesProps {
  scope: CannScope;
  keywordId: string;
  keyword: string;
  /** The tab is open: only then are the notes asked for. */
  active: boolean;
  /** A note was added, deleted or restored: the drawer reads the keyword again for the count on the tab. */
  onChanged: () => void;
}

/**
 * The Notes tab of the keyword drawer: the box that adds a note and the notes newest first, each with its own edit and
 * delete. A note belongs to the tracked keyword (one keyword on one device in one location), so the same notes show
 * wherever that keyword is opened. Its state is per keyword: a step to another keyword starts it again.
 */
export function InspectorNotes(props: InspectorNotesProps): ReactElement {
  return <NotesPanel key={props.keywordId} {...props} />;
}

const counter = (text: string): string | null =>
  text.length < NOTE_COUNT_FROM ? null : `${formatInteger(text.length)} / ${formatInteger(NOTE_MAX)}`;

function NotesPanel({ scope, keywordId, keyword, active, onChanged }: InspectorNotesProps): ReactElement {
  const t = useTranslations('cannibalization.inspector.notes');
  const words = useTranslations('pages.drawer.notes');
  const common = useTranslations('common');
  const canNote = useCan('notes:write');
  const read = useKeywordNotes(scope, keywordId, active);
  const writes = useKeywordNoteWrites(scope, keywordId);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);

  const add = async (): Promise<void> => {
    const body = text.trim();
    if (body === '') return;
    try {
      await writes.add(body);
    } catch {
      toast({ type: 'error', title: words('addFailed') });
      return;
    }
    setText('');
    onChanged();
    announce(words('added'));
    box.current?.focus();
  };

  const save = async (noteId: string, raw: string): Promise<void> => {
    const body = raw.trim();
    if (body === '') return;
    try {
      await writes.change(noteId, body);
    } catch {
      toast({ type: 'error', title: words('saveFailed') });
      return;
    }
    announce(words('saved'));
    setEditing(null);
  };

  const undo = async (noteId: string): Promise<void> => {
    try {
      await writes.restore(noteId);
    } catch {
      toast({ type: 'error', title: words('restoreFailed') });
      return;
    }
    onChanged();
    announce(words('restored'));
  };

  const remove = async (noteId: string): Promise<void> => {
    try {
      await writes.remove(noteId);
    } catch {
      toast({ type: 'error', title: words('deleteFailed') });
      return;
    }
    onChanged();
    box.current?.focus();
    toast({
      type: 'success',
      title: words('deleted'),
      action: { label: words('undo'), onAction: () => void undo(noteId) },
    });
  };

  let notes: ReactElement;
  if (read.state === 'loading') {
    notes = (
      <div role="status" aria-busy="true" className="flex flex-col gap-3 py-3">
        <Skeleton shape="text-14" widthPct={48} />
        <Skeleton shape="text-14" />
        <Skeleton shape="text-14" widthPct={72} />
      </div>
    );
  } else if (read.state === 'error') {
    notes = (
      <InlineError
        title={t('loadFailed')}
        reason={t('loadFailedReason')}
        errorId={null}
        onRetry={read.retry}
        retrying={false}
        retryLabel={common('retry')}
      />
    );
  } else if (read.notes.length === 0) {
    notes = (
      <div className="flex flex-col gap-1 py-3">
        <p className="type-body-strong text-foreground">{t('empty')}</p>
        {canNote ? <p className="type-body text-foreground-secondary">{t('emptyWhy')}</p> : null}
      </div>
    );
  } else {
    notes = (
      <>
        <ol aria-label={words('listLabel')} className="flex flex-col divide-y divide-border-subtle">
          {read.notes.map((note) => (
            <NoteRow
              key={note.id}
              note={note}
              editing={editing === note.id}
              pending={writes.pending}
              onEdit={() => setEditing(note.id)}
              onCancel={() => setEditing(null)}
              onSave={(body) => void save(note.id, body)}
              onDelete={() => void remove(note.id)}
            />
          ))}
        </ol>
        {read.hasMore ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            loading={read.loadingMore}
            onClick={read.loadMore}
          >
            {words('showOlder')}
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {canNote ? (
        <Field>
          <FieldLabel>{t('addLabel', { keyword })}</FieldLabel>
          <Textarea
            ref={box}
            value={text}
            maxLength={NOTE_MAX}
            placeholder={t('placeholder')}
            counter={counter(text)}
            submitOnModEnter
            onSubmit={() => void add()}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex items-center gap-3">
            <Button size="sm" disabled={text.trim() === ''} loading={writes.pending} onClick={() => void add()}>
              {words('add')}
            </Button>
            <span className="type-meta text-foreground-tertiary">{words('hint')}</span>
          </div>
        </Field>
      ) : null}
      {notes}
      <p className="type-meta text-foreground-tertiary">{t('footer')}</p>
    </div>
  );
}

interface NoteRowProps {
  note: KeywordNote;
  editing: boolean;
  pending: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (body: string) => void;
  onDelete: () => void;
}

/** One note: who wrote it and when (in the viewer's time zone), its text as text only, and the controls the API grants. */
function NoteRow({ note, editing, pending, onEdit, onCancel, onSave, onDelete }: NoteRowProps): ReactElement {
  const words = useTranslations('pages.drawer.notes');
  const timeZone = browserTimeZone();
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center gap-2">
        <Avatar name={note.author.name} />
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="type-body-strong text-foreground">{note.author.name}</span>
          <time dateTime={note.created_at} className="num type-meta text-foreground-secondary">
            {formatDetailDateTime(note.created_at, timeZone)}
          </time>
          {note.edited_at === null ? null : (
            <span className="type-meta text-foreground-tertiary">
              {words('editedAt', { when: formatDetailDateTime(note.edited_at, timeZone) })}
            </span>
          )}
        </div>
        {editing ? null : (
          <div className="flex shrink-0 items-center gap-1">
            {note.can_edit ? <IconButton icon={Pencil} label={words('edit')} onClick={onEdit} /> : null}
            {note.can_delete ? <IconButton icon={Trash2} label={words('delete')} onClick={onDelete} /> : null}
          </div>
        )}
      </div>
      {editing ? (
        <NoteEdit note={note} pending={pending} onCancel={onCancel} onSave={onSave} />
      ) : (
        <p className="pl-10 type-body break-words whitespace-pre-wrap text-foreground">{note.body}</p>
      )}
    </li>
  );
}

/** The text of a note in edit starts from the saved text each time the edit opens, so it lives in a part of its own. */
function NoteEdit({
  note,
  pending,
  onCancel,
  onSave,
}: Pick<NoteRowProps, 'note' | 'pending' | 'onCancel' | 'onSave'>): ReactElement {
  const words = useTranslations('pages.drawer.notes');
  const [text, setText] = useState(note.body);
  const box = useRef<HTMLTextAreaElement | null>(null);
  // The person pressed Edit: the keyboard goes to the text they are about to change
  useEffect(() => box.current?.focus(), []);
  return (
    <Field className="pl-10">
      <FieldLabel>{words('editLabel')}</FieldLabel>
      <Textarea
        ref={box}
        value={text}
        maxLength={NOTE_MAX}
        counter={counter(text)}
        submitOnModEnter
        onSubmit={() => onSave(text)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={text.trim() === ''} loading={pending} onClick={() => onSave(text)}>
          {words('save')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {words('cancel')}
        </Button>
      </div>
    </Field>
  );
}
