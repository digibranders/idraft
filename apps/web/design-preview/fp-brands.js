/* global document, localStorage, URL */
/**
 * Brands of the Site footprint page: the sites it can look at besides the project's own. A brand is added here by
 * its domain and belongs to this page only, so looking at another site needs no new workspace or project. The list
 * is kept in the browser in this preview; the app keeps it with the project.
 */
import { BUTTON, BUTTON_PRIMARY, FIELD, iconButton } from './perf-ui.js';
import { el, icon } from './aiov-parts.js';

/** How many brands one project can add. Every brand is a paid read, so the list stays short. */
export const BRAND_LIMIT = 5;
/** The most one read of a site costs, both platforms, in US dollars (a worst-case estimate, shown before every read). */
export const ESTIMATE_USD = 1.9;

const KEY = 'fp.brands';
const PREVIEW_BRANDS = ['cleanstart.com'];

/**
 * Turns what a person typed (a domain, an address, with or without www) into the domain the page reads.
 * @returns {{ domain: string } | { error: string }}
 */
export function normalizeDomain(text) {
  const raw = text.trim().toLowerCase();
  if (raw === '') return { error: 'Enter a domain such as example.com.' };
  let host;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return { error: 'That is not a valid domain. Use a form like example.com.' };
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return { error: 'That is not a valid domain. Use a form like example.com.' };
  return { domain: host };
}

export function loadAdded() {
  try {
    // The preview starts with one added brand that has a real read; a visit that changed the list keeps its own
    const list = JSON.parse(localStorage.getItem(KEY) ?? JSON.stringify(PREVIEW_BRANDS));
    return Array.isArray(list) ? list.filter((domain) => typeof domain === 'string' && 'domain' in normalizeDomain(domain)).slice(0, BRAND_LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveAdded(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // A browser that refuses storage keeps the list for this visit only
  }
}

/**
 * The "Add a brand" dialog: one domain, checked as it is typed, with what a read costs said before anything is added.
 * `taken` maps the domains already in the list to why they cannot be added again.
 * @param {{ taken: Map<string, string>, count: number, onAdded: (domain: string) => void }} options
 */
export function openAddBrandDialog({ taken, count, onAdded }) {
  const dialog = el('dialog', 'm-auto rounded-xl border border-border bg-surface text-foreground shadow-dialog p-0 w-full max-w-(--container-dialog-md) backdrop:bg-(--scrim)');
  dialog.setAttribute('aria-labelledby', 'fp-brand-title');
  const shell = el('form', 'flex flex-col');
  shell.noValidate = true;
  dialog.append(shell);

  const head = el('header', 'px-4 py-3 border-b border-border flex items-center gap-3');
  const heading = el('h2', 'type-section-title flex-1', 'Add a brand');
  heading.id = 'fp-brand-title';
  head.append(heading, iconButton('x', 'Close', () => dialog.close()));

  const content = el('div', 'px-4 py-4 flex flex-col gap-3');
  const label = el('label', 'flex flex-col gap-1');
  label.append(el('span', 'type-label', 'Domain'), el('span', 'type-meta', 'A site to look at, such as example.com. A www or a path is ignored.'));
  const input = el('input', `${FIELD} w-full`);
  input.type = 'text';
  input.inputMode = 'url';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 253;
  input.placeholder = 'example.com';
  input.setAttribute('aria-describedby', 'fp-brand-error');
  label.append(input);
  const error = el('p', 'type-meta text-negative-text min-h-4');
  error.id = 'fp-brand-error';
  error.setAttribute('role', 'alert');
  const cost = el('div', 'rounded-md border border-border-subtle bg-surface-subtle px-3 py-2 flex gap-2 items-start');
  cost.append(icon('info', 'size-icon-sm mt-0.5 shrink-0 text-foreground-tertiary'), el('p', 'type-meta text-foreground-secondary', `Looking at a site is a paid read, up to about $${ESTIMATE_USD.toFixed(2)} for Google AI Overview and ChatGPT together. Nothing is read when you add the brand: you confirm the amount first.`));
  content.append(label, error, cost);

  const foot = el('footer', 'px-4 py-3 border-t border-border flex items-center gap-2');
  const counter = el('span', 'type-meta mr-auto num', `${count} of ${BRAND_LIMIT} brands added`);
  const cancel = el('button', BUTTON, 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const add = el('button', `${BUTTON_PRIMARY} disabled:bg-surface-disabled disabled:text-foreground-disabled`, 'Add brand');
  add.type = 'submit';
  foot.append(counter, cancel, add);
  shell.append(head, content, foot);

  function problem() {
    if (count >= BRAND_LIMIT) return `You can add up to ${BRAND_LIMIT} brands. Remove one first.`;
    const checked = normalizeDomain(input.value);
    if ('error' in checked) return checked.error;
    return taken.get(checked.domain) ?? null;
  }
  function show(message) {
    error.textContent = message ?? '';
    input.setAttribute('aria-invalid', String(message !== null && message !== undefined));
    input.classList.toggle('border-negative', Boolean(message));
  }
  add.disabled = count >= BRAND_LIMIT;
  if (count >= BRAND_LIMIT) show(problem());
  input.addEventListener('input', () => show(null));
  shell.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = problem();
    if (message) {
      show(message);
      input.focus();
      return;
    }
    const { domain } = normalizeDomain(input.value);
    dialog.close();
    onAdded(domain);
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
}
