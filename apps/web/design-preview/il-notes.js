/**
 * The Notes tab of the page drawer: what the team wrote about one page, newest first, each note with its author and the
 * date and time it was written. The box that writes a note has three helpers:
 *   @   mention a page, a teammate, an issue of this page or a tracked keyword (type to narrow the list)
 *   /   commands: /page, /issue, /keyword and /date, each followed by what to look for
 *   clip, drop or paste   attach images and files (up to 5, 10 MB each)
 * A mention is plain text in the note (@/pricing, @Arjun Mehta) that shows as a chip when the note is read; a page chip
 * opens that page in this drawer. Attachments show as thumbnails and file rows under the text. The author can edit or
 * delete their own note; an edited note says when. Notes belong to the page's address. Sample data, kept in memory; the
 * real app stores notes per project and URL and attachments in object storage.
 */
import { BUTTON_PRIMARY, BUTTON_SM, icon, iconButton, toast } from './perf-ui.js';
import { activePages, keywordsOf } from './il-model.js';
import { issuesOf } from './issues-audit.js';
import { el } from './prompts-parts.js';

const ME = 'Priya Nair';
const PEOPLE = ['Priya Nair', 'Arjun Mehta', 'Meera Iyer', 'Sanjay Rao'];
const MAX = 2000;
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/(plain|csv))$/;
const RESULTS = 6;
const STAMP = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

let nextId = 100;
const note = (author, at, text, extra = {}) => ({ id: (nextId += 1), author, at: new Date(at), text, mentions: [], files: [], editedAt: null, ...extra });
// Page path -> notes (a note belongs to the address).
const store = new Map([
  ['/managed-soc-service', [
    note('Arjun Mehta', '2026-11-24T10:12:00', 'Rewrote the title and H1 around "SOC as a service". Check clicks again after 8 Dec.'),
    note('Priya Nair', '2026-11-18T16:40:00', 'Client wants the pricing table moved above the FAQ. Waiting for the dev team. Same layout as @/pricing, ask @Meera Iyer.', { editedAt: new Date('2026-11-19T09:05:00'), mentions: [{ type: 'page', label: '@/pricing', path: '/pricing' }, { type: 'user', label: '@Meera Iyer' }] }),
    note('Arjun Mehta', '2026-11-03T11:30:00', 'Added 4 internal links from the blog posts about SOC and MDR.'),
  ]],
  ['/', [note('Priya Nair', '2026-11-20T14:02:00', 'Do not change this page before the Q4 campaign ends on 15 Dec.')]],
  ['/eventus-platform', [note('Arjun Mehta', '2026-11-12T09:48:00', 'Screenshots are from the old product. New ones are due from design on 2 Dec.')]],
]);
// What was typed or attached but not saved yet, per page, so a redraw or a tab switch does not lose it
const drafts = new Map();
let editing = null;

export const noteCount = (page) => store.get(page.path)?.length ?? 0;

/** Sample notes for a subject that has none yet (keywords and prompts): `entries` are `{ author, at, text, mentions?, files? }`. */
export function seedNotes(key, entries) {
  if (store.has(key)) return;
  store.set(key, entries.map(({ author, at, text, mentions = [], files = [] }) => note(author, at, text, { mentions, files })));
}

/**
 * The notes of a keyword on the Cannibalization page use the same box and list as a page's, kept under `keyword:<id>`
 * (the real app keeps them per tracked keyword, so the same notes show wherever the keyword opens). The subject is
 * shaped like a page: `path` is the key and `id` is null, which leaves out the issue and keyword helpers.
 */
export const keywordSubject = (id, keyword) => ({
  id: null,
  path: `keyword:${id}`,
  words: {
    plain: true,
    label: `Add a note to ${keyword}`,
    placeholder: 'What you changed for this keyword, what is planned, what to check later.',
    empty: 'No notes on this keyword yet.',
    emptyWhy: 'Write down what you changed and when, so the next move in its rank has a reason beside it.',
    footer: 'Everyone in this workspace can read these notes. They stay with this keyword on this device and location.',
  },
});

const initials = (name) => name.split(' ').map((part) => part[0]).join('').slice(0, 2);
const sizeText = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// -------------------------------------------------------------------------------------------------
// What the helpers can offer

const COMMANDS = [
  ['page', 'Link a page of the site'],
  ['issue', 'Link an issue found on this page'],
  ['keyword', 'Mention a tracked keyword of this page'],
  ['date', "Put in today's date"],
];

/** The choices for a trigger, narrowed by the text after it. Each is `{ type, label, hint, ...ref }`. */
function choicesFor(kind, query, page) {
  const needle = query.trim().toLowerCase();
  const has = (...texts) => needle === '' || texts.some((text) => text.toLowerCase().includes(needle));
  const pages = () => activePages().filter((entry) => entry.status === 200 && has(entry.path, entry.title)).slice(0, RESULTS)
    .map((entry) => ({ type: 'page', label: `@${entry.path}`, hint: entry.title, path: entry.path }));
  const people = () => PEOPLE.filter((name) => has(name)).map((name) => ({ type: 'user', label: `@${name}`, hint: 'Teammate' }));
  // A keyword's notes (`page.id` is null) mention pages and teammates; its issues and keywords belong to a page
  const issues = () => (page.id === null ? [] : issuesOf(page.id).items).filter((item) => has(item.name)).slice(0, RESULTS).map((item) => ({ type: 'issue', label: `@${item.name}`, hint: 'Issue on this page', checkId: item.id, tab: item.tab }));
  const words = () => (page.id === null ? [] : keywordsOf(page.id)).filter((row) => has(row.keyword)).slice(0, RESULTS).map((row) => ({ type: 'keyword', label: `@"${row.keyword}"`, hint: 'Tracked keyword' }));
  if (kind === 'at') return [...people(), ...pages(), ...issues(), ...words()].slice(0, RESULTS + 2);
  if (kind === 'page') return pages();
  if (kind === 'issue') return issues();
  if (kind === 'keyword') return words();
  return [];
}

/**
 * What the caret is in: `{ start, kind, query }` for an @ or / that starts a word, or null. For "/" the kind is "command"
 * until a command and a space are typed ("/page pri"), then the command's own kind.
 */
function triggerAt(text, caret) {
  const before = text.slice(0, caret);
  const at = /(^|\s)@([^\s@]*)$/.exec(before);
  if (at) return { start: caret - at[2].length - 1, kind: 'at', query: at[2] };
  const slash = /(^|\s)\/(\S*)(?: ([^\n]*))?$/.exec(before);
  if (!slash) return null;
  const word = slash[2];
  const start = before.lastIndexOf(`/${word}`);
  if (slash[3] !== undefined) return COMMANDS.some(([name]) => name === word) ? { start, kind: word, query: slash[3] } : null;
  return { start, kind: 'command', query: word };
}

// -------------------------------------------------------------------------------------------------
// Reading a note: mentions as chips, attachments below

const CHIP_ICON = { page: 'file-text', user: 'at-sign', issue: 'triangle-alert', keyword: 'search', command: 'terminal' };

function chipFor(mention, helpers) {
  const live = mention.type === 'page' || mention.type === 'issue';
  const chip = el(live ? 'button' : 'span', `inline-flex max-w-full items-center gap-1 rounded-sm bg-primary-subtle px-1.5 align-baseline type-body text-primary-text ${live ? 'hover:underline focus-visible:focus-ring' : ''}`);
  if (live) chip.type = 'button';
  chip.append(icon(CHIP_ICON[mention.type] ?? 'at-sign', 'size-icon-xs shrink-0'), el('span', 'truncate', mention.label.replace(/^@/, '')));
  if (mention.type === 'page') {
    chip.dataset.tip = `Open ${mention.path}`;
    chip.addEventListener('click', () => helpers.openPage(mention.path));
  } else if (mention.type === 'issue') {
    chip.dataset.tip = 'Open this check on the Issues page';
    chip.addEventListener('click', () => helpers.goToCheck(mention.checkId, mention.tab));
  }
  return chip;
}

/** The text of a note with its mentions as chips. A label that is no longer in the text is simply left out. */
function renderText(entry, helpers) {
  const body = el('p', 'whitespace-pre-wrap break-words type-body text-foreground');
  const mentions = [...entry.mentions].sort((a, b) => b.label.length - a.label.length);
  let rest = [entry.text];
  mentions.forEach((mention) => {
    rest = rest.flatMap((part) => {
      if (typeof part !== 'string') return [part];
      const pieces = [];
      let at = part.indexOf(mention.label);
      let from = 0;
      while (at !== -1) {
        pieces.push(part.slice(from, at), chipFor(mention, helpers));
        from = at + mention.label.length;
        at = part.indexOf(mention.label, from);
      }
      pieces.push(part.slice(from));
      return pieces;
    });
  });
  body.append(...rest.filter((part) => part !== ''));
  return body;
}

function renderFiles(files) {
  const wrap = el('div', 'flex flex-wrap gap-2');
  files.forEach((file) => {
    const open = el('a', 'group flex min-w-0 items-center gap-2 rounded-md border border-border bg-surface p-1.5 hover:bg-surface-hover focus-visible:focus-ring');
    open.href = file.url;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.setAttribute('aria-label', `${file.name}, ${sizeText(file.size)}. Opens in a new tab.`);
    if (file.type.startsWith('image/')) {
      const thumb = el('img', 'size-14 shrink-0 rounded-sm object-cover');
      thumb.src = file.url;
      thumb.alt = file.name;
      open.append(thumb);
    } else {
      const badge = el('span', 'flex size-9 shrink-0 items-center justify-center rounded-sm bg-surface-subtle text-foreground-secondary');
      badge.append(icon('file-text', 'size-icon'));
      open.append(badge);
    }
    const text = el('span', 'flex min-w-0 max-w-44 flex-col');
    text.append(el('span', 'truncate type-body text-foreground', file.name), el('span', 'type-micro text-foreground-tertiary', sizeText(file.size)));
    open.append(text);
    wrap.append(open);
  });
  return wrap;
}

// -------------------------------------------------------------------------------------------------
// Writing a note

/**
 * The box: text, the @ and / list, attachments. `state` is `{ text, mentions, files }` and is changed in place, so a draft
 * survives a redraw. `onSave(state)` saves it and `onCancel` leaves an edit.
 */
function composer({ state, page, label, saveLabel, onSave, onCancel, restore }) {
  const plain = page.words?.plain === true;
  const wrap = el('div', `relative flex shrink-0 flex-col ${plain ? 'gap-1.5' : 'gap-2'}`);
  const field = el('textarea', `min-h-20 w-full resize-y rounded-md border border-border bg-surface px-3 py-2 type-body text-foreground placeholder:text-foreground-tertiary focus-visible:focus-ring`);
  field.value = state.text;
  // The app's box is 78 px high
  if (plain) field.style.minHeight = '78px';
  field.maxLength = MAX;
  field.placeholder = page.words?.placeholder ?? 'What changed on this page, what is planned, what to check later. Type @ to mention, / for commands.';
  field.setAttribute('aria-label', label);
  field.setAttribute('role', 'combobox');
  field.setAttribute('aria-autocomplete', 'list');
  field.setAttribute('aria-expanded', 'false');
  if (restore) field.dataset.restore = restore;

  // The list under the box
  nextId += 1;
  const listId = `notes-list-${nextId}`;
  const popup = el('div', 'absolute inset-x-0 top-24 z-(--z-popover) hidden max-h-60 overflow-auto rounded-md border border-border bg-surface py-1 shadow-popover');
  popup.id = listId;
  popup.setAttribute('role', 'listbox');
  popup.setAttribute('aria-label', 'Suggestions');
  field.setAttribute('aria-controls', listId);
  let shown = [];
  let active = 0;
  let trigger = null;

  const closeList = () => {
    trigger = null;
    shown = [];
    popup.classList.add('hidden');
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-activedescendant');
  };

  const paintList = () => {
    popup.replaceChildren();
    shown.forEach((choice, index) => {
      const row = el('div', `flex cursor-pointer items-center gap-2 px-3 py-1.5 ${index === active ? 'bg-surface-hover' : ''}`);
      row.id = `${listId}-${index}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(index === active));
      row.append(icon(CHIP_ICON[choice.type] ?? 'at-sign', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'min-w-0 truncate type-body text-foreground', choice.type === 'command' ? `/${choice.name}` : choice.label.replace(/^@/, '')), el('span', 'min-w-0 flex-1 truncate type-meta', choice.hint));
      // mousedown, not click: the box must keep its caret
      row.addEventListener('mousedown', (event) => {
        event.preventDefault();
        pick(choice);
      });
      popup.append(row);
    });
    field.setAttribute('aria-activedescendant', `${listId}-${active}`);
  };

  const refreshList = () => {
    // The keyword notes of Cannibalization are plain text: no @ mentions, no commands
    if (plain) return closeList();
    trigger = triggerAt(field.value, field.selectionStart);
    if (!trigger) return closeList();
    shown = trigger.kind === 'command'
      ? COMMANDS.filter(([name]) => name.startsWith(trigger.query.toLowerCase())).map(([name, hint]) => ({ type: 'command', name, hint }))
      : choicesFor(trigger.kind, trigger.query, page);
    if (shown.length === 0) return closeList();
    active = Math.min(active, shown.length - 1);
    popup.classList.remove('hidden');
    field.setAttribute('aria-expanded', 'true');
    paintList();
    return undefined;
  };

  // The trigger and what was typed after it are replaced by `insert`
  const put = (insert) => {
    const from = trigger.start;
    field.value = `${field.value.slice(0, from)}${insert}${field.value.slice(field.selectionStart)}`;
    field.setSelectionRange(from + insert.length, from + insert.length);
    state.text = field.value;
  };

  // Footer: save, cancel, the attach button, the counter
  const count = el('span', 'type-meta num', '');
  const save = el('button', plain ? BUTTON_PRIMARY.replace('h-control', 'h-control-sm').replace('px-3', 'px-2') : BUTTON_PRIMARY.replace('h-control', 'h-control-sm'), saveLabel);
  save.type = 'button';
  const sync = () => {
    save.disabled = field.value.trim() === '' && state.files.length === 0;
    count.textContent = field.value.length > MAX - 200 ? `${field.value.length} of ${MAX}` : '';
  };

  function pick(choice) {
    if (!trigger) return;
    if (choice.type === 'command') {
      if (choice.name === 'date') {
        put(`${DAY.format(new Date())} `);
        closeList();
      } else {
        put(`/${choice.name} `);
        refreshList();
      }
    } else {
      put(`${choice.label} `);
      if (!state.mentions.some((mention) => mention.label === choice.label)) state.mentions.push({ type: choice.type, label: choice.label, path: choice.path, checkId: choice.checkId, tab: choice.tab });
      closeList();
    }
    field.focus();
    sync();
  }

  // Attachments
  const files = el('div', 'flex flex-wrap gap-2');
  const problem = el('p', 'hidden type-meta text-negative-text');
  problem.setAttribute('role', 'alert');
  const input = el('input', 'hidden');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv';
  input.tabIndex = -1;

  const paintFiles = () => {
    files.replaceChildren();
    state.files.forEach((file, index) => {
      const chip = el('div', 'flex min-w-0 items-center gap-2 rounded-md border border-border bg-surface-subtle py-1 pl-2 pr-1');
      if (file.type.startsWith('image/')) {
        const thumb = el('img', 'size-8 shrink-0 rounded-sm object-cover');
        thumb.src = file.url;
        thumb.alt = '';
        chip.append(thumb);
      } else chip.append(icon('file-text', 'size-icon-sm shrink-0 text-foreground-tertiary'));
      chip.append(el('span', 'max-w-40 truncate type-body text-foreground', file.name), el('span', 'type-micro text-foreground-tertiary', sizeText(file.size)));
      chip.append(iconButton('x', `Remove ${file.name}`, () => {
        state.files.splice(index, 1);
        paintFiles();
        sync();
      }, 'size-6'));
      files.append(chip);
    });
  };

  const addFiles = (list) => {
    const refused = [];
    [...list].forEach((file) => {
      if (state.files.length >= MAX_FILES) refused.push(`${file.name}: at most ${MAX_FILES} files per note`);
      else if (!FILE_TYPES.test(file.type)) refused.push(`${file.name}: only images, PDF, text and CSV files`);
      else if (file.size > MAX_BYTES) refused.push(`${file.name}: over 10 MB`);
      else state.files.push({ name: file.name, size: file.size, type: file.type, url: globalThis.URL.createObjectURL(file) });
    });
    problem.textContent = refused.join('. ');
    problem.classList.toggle('hidden', refused.length === 0);
    paintFiles();
    sync();
  };
  input.addEventListener('change', () => {
    addFiles(input.files);
    input.value = '';
  });
  // Drop or paste a file anywhere on the box
  wrap.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  wrap.addEventListener('drop', (event) => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    addFiles(event.dataTransfer.files);
  });
  field.addEventListener('paste', (event) => {
    const pasted = [...(event.clipboardData?.files ?? [])];
    if (pasted.length === 0) return;
    event.preventDefault();
    addFiles(pasted);
  });

  const submit = () => {
    if (!save.disabled) onSave(state);
  };
  field.addEventListener('input', () => {
    state.text = field.value;
    refreshList();
    sync();
  });
  field.addEventListener('click', refreshList);
  field.addEventListener('blur', closeList);
  field.addEventListener('keydown', (event) => {
    const open = !popup.classList.contains('hidden');
    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      paintList();
      popup.children[active]?.scrollIntoView({ block: 'nearest' });
    } else if (open && (event.key === 'Enter' || event.key === 'Tab') && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      pick(shown[active]);
    } else if (event.key === 'Escape' && (open || onCancel)) {
      // Escape closes the list first, then leaves an edit; it never closes the drawer from the box
      event.stopPropagation();
      if (open) closeList();
      else onCancel();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      submit();
    }
  });
  save.addEventListener('click', submit);

  const row = el('div', `flex items-center ${plain ? 'gap-3' : 'gap-2'}`);
  row.append(save);
  if (onCancel) {
    const cancel = el('button', BUTTON_SM, 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', onCancel);
    row.append(cancel);
  }
  if (plain) row.append(el('span', 'type-meta text-foreground-tertiary', 'Cmd or Ctrl + Enter saves'));
  else row.append(iconButton('paperclip', 'Attach files', () => input.click()), el('span', 'type-meta', 'Cmd or Ctrl + Enter saves'), el('span', 'flex-1'), count);
  paintFiles();
  sync();
  // The app shows the box's label above it; the page drawer's box keeps it for screen readers only
  if (plain) wrap.append(el('label', 'type-label text-foreground-tertiary', label), field, popup, row);
  else wrap.append(field, popup, files, problem, input, row);
  return wrap;
}

const blank = () => ({ text: '', mentions: [], files: [] });
const kept = (made) => ({ text: made.text.trim(), mentions: made.mentions.filter((mention) => made.text.includes(mention.label)), files: made.files });

/** The blocks of the tab for a page. `redraw(key)` draws the tab again and gives focus to the control marked `key`. */
export function notesTab(page, { redraw, openPage, goToCheck }) {
  const notes = store.get(page.path) ?? [];
  const helpers = { goToCheck, openPage: (path) => { const target = activePages().find((entry) => entry.path === path); if (target) openPage(target.id); } };
  if (!drafts.has(page.path)) drafts.set(page.path, blank());
  const add = composer({
    state: drafts.get(page.path),
    page,
    label: page.words?.label ?? `Add a note to ${page.path}`,
    saveLabel: 'Add note',
    restore: 'note-new',
    onSave: (made) => {
      store.set(page.path, [note(ME, Date.now(), '', kept(made)), ...notes]);
      drafts.delete(page.path);
      redraw('note-new');
    },
  });
  if (notes.length === 0) {
    if (page.words?.plain === true) {
      const bare = el('div', 'flex flex-col gap-1 py-3');
      bare.append(el('p', 'type-body-strong text-foreground', page.words.empty), el('p', 'type-body text-foreground-secondary', page.words.emptyWhy));
      return [add, bare, el('p', 'type-meta text-foreground-tertiary', page.words.footer)];
    }
    const empty = el('p', 'type-body text-foreground-secondary', page.words?.empty ?? 'No notes on this page yet. Write down what you changed and when, so the next drop or rise in its numbers has a reason beside it.');
    return [add, empty];
  }
  const list = el('ol', 'flex shrink-0 flex-col');
  list.setAttribute('aria-label', 'Notes, newest first');
  notes.forEach((entry) => {
    const item = el('li', 'flex gap-3 border-b border-border-subtle py-3 first:pt-0 last:border-b-0');
    const avatar = el('span', 'flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-subtle type-label text-foreground-secondary', initials(entry.author));
    avatar.setAttribute('aria-hidden', 'true');
    const body = el('div', 'flex min-w-0 flex-1 flex-col gap-2');
    const head = el('div', 'flex min-h-7 items-center gap-2');
    const when = el('time', 'type-meta num', STAMP.format(entry.at));
    when.dateTime = entry.at.toISOString();
    head.append(el('span', 'type-body-strong text-foreground', entry.author), when);
    if (entry.editedAt) {
      const edited = el('span', 'type-meta', 'edited');
      edited.dataset.tip = `Edited ${STAMP.format(entry.editedAt)}`;
      head.append(edited);
    }
    head.append(el('span', 'flex-1'));
    if (entry.author === ME && editing !== entry.id) {
      const edit = iconButton('pencil', 'Edit note', () => {
        editing = entry.id;
        redraw(`note-${entry.id}`);
      });
      const remove = iconButton('trash-2', 'Delete note', () => {
        store.set(page.path, notes.filter((other) => other.id !== entry.id));
        toast({
          title: 'Note deleted',
          tone: 'success',
          action: { label: 'Undo', run: () => { store.set(page.path, notes); redraw('note-new'); } },
        });
        redraw('note-new');
      });
      head.append(edit, remove);
    }
    body.append(head);
    if (editing === entry.id) {
      body.append(composer({
        state: { text: entry.text, mentions: [...entry.mentions], files: [...entry.files] },
        page,
        label: 'Edit note',
        saveLabel: 'Save',
        restore: `note-${entry.id}`,
        onCancel: () => {
          editing = null;
          redraw('note-new');
        },
        onSave: (made) => {
          const next = kept(made);
          if (next.text !== entry.text || next.files.length !== entry.files.length) {
            Object.assign(entry, next, { editedAt: new Date() });
          }
          editing = null;
          redraw('note-new');
        },
      }));
    } else {
      if (entry.text) body.append(renderText(entry, helpers));
      if (entry.files.length > 0) body.append(renderFiles(entry.files));
    }
    item.append(avatar, body);
    list.append(item);
  });
  if (page.words?.plain === true) return [add, list, el('p', 'type-meta text-foreground-tertiary', page.words.footer)];
  const foot = el('p', 'flex items-center gap-1.5 type-meta');
  foot.append(icon('info', 'size-icon-xs shrink-0'), page.words?.footer ?? 'Everyone in the workspace sees these notes. They stay with the address when the site is crawled again.');
  return [add, list, foot];
}
