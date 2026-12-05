/* global document, window, location */
/**
 * The page actions of the app's top bar (components/app/shell/top-bar.tsx), for the pages that move them there: icon
 * buttons after the location, in the rule's order (Sync, Import, Export, Add). A page gives `build`, which returns the
 * buttons; they are in the bar while the page is shown and gone when it is left.
 */
import { GHOST, ICON_SM, PRIMARY, button } from './kw-grouped-cells.js';
import { el, icon } from './aiov-parts.js';
import { popover } from './perf-ui.js';

/** An icon-only button of the top bar: 36 px and an 18 px icon; the filled Add button is 32 px with a 16 px icon. */
export function topBarButton(iconName, label, { primary = false, tip = label } = {}) {
  const node = button(primary ? PRIMARY : GHOST, primary ? ICON_SM : 'size-control', [icon(iconName, `shrink-0 ${primary ? 'size-icon-sm' : 'size-icon-md'}`)], label);
  node.dataset.tip = tip;
  return node;
}

/** A top bar button that opens a menu of `items` ({ iconName, label, run }). */
export function topBarMenuButton(iconName, label, items, options) {
  const node = topBarButton(iconName, label, options);
  popover(node, (panel, api) => {
    panel.classList.add('p-1');
    items.forEach(({ iconName: itemIcon, label: text, run }) => {
      const item = el('button', 'w-full min-h-9 px-2 rounded-md flex items-center gap-2 type-body text-foreground text-left hover:bg-surface-hover focus-visible:bg-surface-hover');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.append(icon(itemIcon, 'size-icon-sm text-foreground-tertiary'), el('span', 'flex-1 truncate', text));
      item.addEventListener('click', () => {
        api.close();
        run();
      });
      panel.append(item);
    });
  }, { label });
  return node;
}

const placed = new Map();

/**
 * Puts `nodes` into the top bar after the location under `key`, in place of what `key` put there before. For a page
 * whose buttons change with its state (Crawl now while a crawl runs); `clearTopBarActions(key)` takes them out.
 */
export function setTopBarActions(key, nodes) {
  clearTopBarActions(key);
  const wrap = el('span', 'flex items-center gap-1 sm:gap-3');
  wrap.append(...nodes);
  document.getElementById('location-button')?.after(wrap);
  placed.set(key, wrap);
}

export function clearTopBarActions(key) {
  placed.get(key)?.remove();
  placed.delete(key);
}

/** Puts the buttons `build()` returns into the top bar, after the location, while `viewName` is the page shown. */
export function mountTopBarActions(viewName, build) {
  let wrap = null;
  const show = () => {
    wrap?.remove();
    wrap = el('span', 'flex items-center gap-1 sm:gap-3');
    wrap.append(...build());
    document.getElementById('location-button')?.after(wrap);
  };
  const hide = () => {
    wrap?.remove();
    wrap = null;
  };
  window.addEventListener('preview-route', (event) => {
    if (event.detail.view === viewName && wrap === null) show();
  });
  window.addEventListener('preview-leave', (event) => {
    if (event.detail.from === viewName) hide();
  });
  // The page the address opens on is entered before this module has listened
  const first = location.hash.replace(/^#\//, '').split(/[/?]/)[0];
  if (first === viewName) show();
}
