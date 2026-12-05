/* global document */
/**
 * The header pieces every page shares (docs/superpowers/plans/2026-12-05-page-headers-everywhere.md), as the app builds
 * them: the Filter bar of the page header, and the period button and icon actions of the top bar, in the fixed order
 * period, Sync, Import, Export, Add, before the notifications. Plain DOM, as canni.js drew them first.
 */
import { GHOST, SECONDARY, button } from './kw-grouped-cells.js';
import { popover } from './perf-ui.js';
import { el, icon } from './aiov-parts.js';

const MENU_ITEM = 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover';

/** A menu row; `checked` shows a check, `detail` is a short fact at its end. */
export function menuItem(panel, api, label, { iconName, detail, checked, run }) {
  const node = el('button', MENU_ITEM);
  node.type = 'button';
  node.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemcheckbox');
  if (checked !== undefined) node.setAttribute('aria-checked', String(checked));
  node.append(iconName ? icon(iconName, 'size-icon-sm text-foreground-tertiary') : el('span', 'size-4'), el('span', 'flex-1 truncate', label));
  if (detail) node.append(el('span', 'type-label text-foreground-tertiary whitespace-nowrap', detail));
  if (checked) node.append(icon('check', 'size-icon-sm text-primary-text'));
  node.addEventListener('click', () => {
    api.close();
    run();
  });
  panel.append(node);
  return node;
}

/**
 * The "+ Filter" bar of Keywords: pick a field, then a value; each chosen value is a chip, and "Clear filters" drops them.
 * `fields` are `{ id, label, options: [{ id, label }] }`, single choice; `get(id)` is the chosen option id or `undefined`,
 * `set(id, value | undefined)` changes it. Returns `{ node, render }`; call `render()` after the state changed.
 */
export function filterBar({ fields, get, set, clear, extra = [] }) {
  const line = el('div', 'flex min-w-0 flex-1 basis-24 flex-wrap items-center gap-2');
  const add = button(GHOST, 'h-control px-3', [icon('plus', 'shrink-0 size-icon'), document.createTextNode('Filter')], 'Add a filter');
  popover(add, (panel, api) => {
    const open = fields.filter((field) => get(field.id) === undefined);
    const pickField = () => {
      panel.replaceChildren();
      panel.classList.add('p-1', 'flex', 'flex-col');
      open.forEach((field) => menuItem(panel, { close: () => {} }, field.label, { run: () => pickValue(field) }).append(icon('chevron-right', 'size-icon-sm text-foreground-tertiary')));
    };
    const pickValue = (field) => {
      panel.replaceChildren();
      const back = el('button', `${MENU_ITEM} text-foreground-secondary`);
      back.type = 'button';
      back.append(icon('chevron-left', 'size-icon-sm'), el('span', '', field.label));
      back.addEventListener('click', pickField);
      panel.append(back);
      field.options.forEach((option) => menuItem(panel, api, option.label, { checked: get(field.id) === option.id, run: () => set(field.id, option.id) }));
    };
    pickField();
  }, { label: 'Add a filter' });

  const render = () => {
    const chips = fields.flatMap((field) => {
      const value = get(field.id);
      if (value === undefined) return [];
      const label = field.options.find((option) => option.id === value)?.label ?? value;
      const chip = button(SECONDARY, 'h-control-sm pl-2 pr-1', [el('span', 'text-foreground-secondary', `${field.label}:`), el('span', '', label), icon('x', 'shrink-0 size-icon-sm text-foreground-tertiary')], `Remove filter ${field.label}: ${label}`);
      chip.addEventListener('click', () => set(field.id, undefined));
      return [chip];
    });
    const everyChosen = fields.every((field) => get(field.id) !== undefined);
    line.replaceChildren(...(everyChosen ? [] : [add]), ...chips, ...extra);
    if (chips.length > 0) {
      const all = el('button', 'type-body text-link hover:underline', 'Clear filters');
      all.type = 'button';
      all.addEventListener('click', clear);
      line.append(all);
    }
  };
  return { node: line, render };
}

const PERIOD_BUTTON = 'relative hidden md:inline-flex h-control shrink-0 whitespace-nowrap px-3 rounded-md border border-border bg-surface items-center justify-center gap-2 type-body-strong text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected';

/** The period button of the top bar, opening a list of choices: `choices` are `{ id, label, detail }`. */
export function periodControl({ name, choices, get, set }) {
  const label = el('span', '');
  const node = el('button', PERIOD_BUTTON);
  node.type = 'button';
  node.append(icon('calendar', 'size-icon text-foreground-tertiary'), label, icon('chevron-down', 'size-icon-sm text-foreground-tertiary'));
  popover(node, (panel, api) => {
    panel.classList.add('p-1', 'flex', 'flex-col');
    choices.forEach((choice) => menuItem(panel, api, choice.label, { detail: choice.detail, checked: get() === choice.id, run: () => set(choice.id) }));
  }, { label: name });
  const render = () => {
    const current = choices.find((choice) => choice.id === get());
    label.textContent = current?.label ?? '';
    node.setAttribute('aria-label', `${name}: ${current?.label ?? ''}`);
    if (current?.detail) node.dataset.tip = current.detail;
  };
  return { node, render };
}

/** An icon button of the top bar; with `items` (`[{ label, iconName, run }]`) it opens a menu, otherwise it runs `run`. */
export function actionButton({ iconName, label, items, run }) {
  const node = button(GHOST, 'size-control', [icon(iconName, 'shrink-0 size-icon-md')], label);
  node.dataset.tip = label;
  if (items) {
    popover(node, (panel, api) => {
      panel.classList.add('p-1', 'flex', 'flex-col');
      items.forEach((item) => menuItem(panel, api, item.label, { iconName: item.iconName, run: item.run }));
    }, { label });
  } else node.addEventListener('click', run);
  return node;
}

/** Puts the page's top bar controls before the notifications and takes them away when the page is left. */
export function topBarGroup(...nodes) {
  const group = el('span', 'flex items-center gap-1 sm:gap-3');
  group.append(...nodes);
  return {
    mount: () => {
      if (!group.isConnected) document.querySelector('[data-popup="pop-notifications"]')?.before(group);
    },
    unmount: () => group.remove(),
  };
}
