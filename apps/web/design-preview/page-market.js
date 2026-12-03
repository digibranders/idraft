/* global window */
/**
 * The market of a page, in the top bar. A page whose data comes from one fixed market (Site footprint, Cannibalization)
 * shows it here as a read-only chip, in the place where the other pages keep their Location control: a place with no
 * data is never offered as a choice. From md up; the name goes below lg and the tooltip carries it. A page that shows
 * the chip clears it when the person leaves.
 */
import { el, icon } from './aiov-parts.js';

const SHOWN = 'hidden md:flex size-control lg:w-auto lg:px-3 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-border-subtle bg-surface-subtle type-body text-foreground-secondary outline-none focus-visible:focus-ring';

let chip = null;

function ensure() {
  if (chip) return chip;
  chip = el('div', 'hidden');
  chip.tabIndex = 0;
  window.PreviewUI.$('#location-button')?.before(chip);
  return chip;
}

/** Shows the market: `place` is the text, `tip` says why it is fixed and what it holds. */
export function showTopbarMarket({ place, tip }) {
  const node = ensure();
  node.replaceChildren(icon('map-pin', 'size-icon-sm shrink-0 text-foreground-tertiary'), el('span', 'hidden lg:inline', place));
  node.dataset.tip = `${place}. ${tip}`;
  node.setAttribute('aria-label', `Market: ${place}. ${tip}`);
  node.className = SHOWN;
}

export function hideTopbarMarket() {
  if (chip) chip.className = 'hidden';
}
