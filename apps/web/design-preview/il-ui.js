/**
 * Internal links: the controls of the app that the shared preview helpers draw a little differently. `Button` of
 * components/ui/button.tsx has gap-2 and a 1 px border (transparent for the primary one); perf-ui.js BUTTON_SM has
 * gap-1.5, so a button here is 2 px narrower than in the app.
 */
export const APP_BUTTON_SM = 'inline-flex h-control-sm shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface px-2 whitespace-nowrap type-body-strong text-foreground hover:bg-surface-hover aria-expanded:bg-surface-selected';

/**
 * The segmented control of components/ui/segmented-control.tsx, size sm: joined radio buttons with an optional icon,
 * the chosen one in the primary tint, every segment as wide as its heavier label so nothing shifts on a choice.
 * `options` are [value, label, iconName?]; `icon` is the preview's icon factory.
 */
export function appSegmented(el, icon, options, value, label, onPick) {
  const group = el('div', 'flex w-fit');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  options.forEach(([id, text, iconName], index) => {
    const checked = id === value;
    const edge = `${index === 0 ? 'rounded-l-md' : '-ml-px'} ${index === options.length - 1 ? 'rounded-r-md' : ''}`;
    const node = el('button', `inline-flex h-control-sm shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 border px-2 transition-colors duration-(--duration-fast) ease-standard focus-visible:relative focus-visible:focus-ring-inset ${edge} ${checked ? 'relative border-primary-border bg-primary-subtle type-body-strong text-primary-text' : 'border-border bg-surface type-body text-foreground-secondary hover:bg-surface-hover hover:text-foreground'}`);
    node.type = 'button';
    node.setAttribute('role', 'radio');
    node.setAttribute('aria-checked', String(checked));
    if (iconName) node.append(icon(iconName, 'shrink-0 size-icon-sm'));
    const words = el('span', 'grid');
    words.append(el('span', 'col-start-1 row-start-1', text), el('span', 'invisible col-start-1 row-start-1 type-body-strong', text));
    node.append(words);
    node.addEventListener('click', () => onPick(id));
    group.append(node);
  });
  return group;
}

/** IconButton of the app (ghost, size-control-sm): 32 px square, the primary outline while it is on. */
export const APP_ICON_BUTTON = 'inline-flex size-control-sm shrink-0 items-center justify-center rounded-md border border-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground aria-pressed:border-primary aria-pressed:bg-surface-selected aria-pressed:text-foreground disabled:text-foreground-disabled disabled:hover:bg-transparent focus-visible:focus-ring';

/**
 * EmptyState of the app, region variant (components/app/status/empty-state.tsx): no border or fill, centred in a column
 * of max-w-dialog-sm with 32 px around it, a large icon over the title, the reason under it.
 */
export function appEmptyState(el, icon, { iconName, title, reason }) {
  const box = el('div', 'mx-auto flex max-w-dialog-sm flex-col items-center p-8 text-center');
  if (iconName) box.append(icon(iconName, 'mb-3 size-icon-lg text-foreground-tertiary'));
  box.append(el('h2', 'type-subsection-title text-foreground outline-none', title), el('p', 'mt-1 type-body text-foreground-secondary', reason));
  return box;
}
