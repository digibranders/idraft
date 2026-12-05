/* global window */
/**
 * The app's MetricStrip in its page size (`md`): one panel in a row, each cell a label above a 24 px figure. One row when
 * every cell gets 140 px, else two (23 section 2.3). Used by Issues and Pages > Overview.
 */
import { el } from './aiov-parts.js';

const MIN_CELL = 140;

/** `{ root, set(items) }`; an item is `{ label, value, hint, onOpen? }`, and `onOpen` makes the cell a link-like button. */
export function createMdStrip(label) {
  const root = el('div');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);
  const list = el('dl', 'grid overflow-hidden rounded-lg border border-border bg-surface');
  root.append(list);

  function fit() {
    const count = list.children.length;
    const width = list.clientWidth;
    if (count === 0 || width === 0) return;
    const columns = width >= count * MIN_CELL + (count - 1) ? count : Math.min(count, Math.max(2, Math.min(Math.ceil(count / 2), Math.floor(width / MIN_CELL))));
    list.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    [...list.children].forEach((cell, index) => {
      cell.classList.toggle('border-l', index % columns !== 0);
      cell.classList.toggle('border-border-subtle', index % columns !== 0 || index >= columns);
      cell.classList.toggle('border-t', index >= columns);
    });
  }
  new window.ResizeObserver(fit).observe(list);

  function set(items) {
    list.replaceChildren(
      ...items.map(({ label: name, value, hint, onOpen }) => {
        const cell = el('div', `flex min-w-0 flex-col px-5 py-3${onOpen ? ' relative hover:bg-surface-hover' : ''}`);
        const dt = el('dt', 'flex min-w-0 items-center gap-1 type-meta');
        dt.append(el('span', 'block min-w-0 truncate text-foreground-tertiary', name));
        const dd = el('dd', `flex min-w-0 flex-col outline-none focus-visible:focus-ring-inset${onOpen ? ' cursor-pointer after:absolute after:inset-0' : ''}`);
        const line = el('span', 'flex min-w-0 items-baseline gap-2');
        line.append(el('span', 'shrink-0 num text-foreground type-metric', value));
        dd.append(line);
        dd.tabIndex = 0;
        if (hint) dd.dataset.tip = hint;
        dd.setAttribute('aria-label', `${name}: ${value}.${hint ? ` ${hint}` : ''}`);
        if (onOpen) {
          dd.setAttribute('role', 'link');
          dd.addEventListener('click', onOpen);
          dd.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') onOpen();
          });
        }
        cell.append(dt, dd);
        return cell;
      }),
    );
    fit();
  }
  return { root, set };
}
