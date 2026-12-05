/* global document, MutationObserver */
/**
 * The inspector's tabs keep one width whether chosen or not: the app draws each label over an unseen copy in the
 * heavier weight (`ReservedLabel` in components/ui/tabs.tsx), so the tab is as wide as the bold text. The preview's
 * tab rows are plain buttons filled by many modules; this gives every tab of the inspector the same stacked label.
 */
/** Wraps a tab's label (its first text node) in the stacked label; a tab already wrapped has no bare text left. */
function reserve(tab) {
  const text = [...tab.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim() !== '');
  if (!text) return;
  const label = text.textContent.trim();
  const wrap = document.createElement('span');
  wrap.className = 'grid';
  const shown = document.createElement('span');
  shown.className = 'col-start-1 row-start-1';
  shown.textContent = label;
  const hidden = document.createElement('span');
  hidden.setAttribute('aria-hidden', 'true');
  hidden.className = 'invisible col-start-1 row-start-1 type-body-strong';
  hidden.textContent = label;
  wrap.append(shown, hidden);
  text.replaceWith(wrap);
}

const inspector = document.getElementById('inspector');
if (inspector) {
  const sweep = () => inspector.querySelectorAll('[role="tablist"] > [role="tab"]').forEach(reserve);
  sweep();
  new MutationObserver(sweep).observe(inspector, { childList: true, subtree: true });
}
