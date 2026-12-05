/* global window */
/**
 * Sample Eventus notes for the Keywords and Prompts drawers (the Notes tab of il-notes.js): a few keywords and prompts
 * have notes, one with a mention and one with an attachment; every other keyword and prompt starts empty. Notes of a
 * keyword are kept under its text, so the Keywords drawer and the Cannibalization drawer show the same ones.
 */
import { seedNotes } from './il-notes.js';
import { activePages } from './il-model.js';
import { el } from './prompts-parts.js';

const words = (label, placeholder, empty, footer) => ({ label, placeholder, empty, footer });

/** The subject il-notes draws a tab for: shaped like a page, keyed `keyword:<text>` or `prompt:<id>`. */
export const keywordNotesSubject = (text) => ({
  id: null,
  path: `keyword:${text}`,
  words: words(
    `Add a note to ${text}`,
    'What you decided, what you changed on which page, what to check later. Type @ to mention a page or a teammate.',
    'No notes on this keyword yet. Write down what you changed and why, so the next move in its rank has a reason beside it.',
    'Everyone in the workspace sees these notes. They stay with the keyword, so they also show wherever it opens.',
  ),
});

export const promptNotesSubject = (id, text) => ({
  id: null,
  path: `prompt:${id}`,
  words: words(
    `Add a note to the prompt ${text}`,
    'What you saw in the answers, what you changed on the site, what to check later. Type @ to mention a page or a teammate.',
    'No notes on this prompt yet. Write down what the answers say about the brand and what you changed, so the next shift has a reason beside it.',
    'Everyone in the workspace sees these notes. They stay with the prompt.',
  ),
});

const CSV = 'data:text/csv;charset=utf-8,' + encodeURIComponent('query,position,page\nsoc service provider,8,/soc-service-provider\nsoc service provider,19,/solutions/mssp\n');

seedNotes('keyword:soc service provider', [
  { author: 'Arjun Mehta', at: '2026-11-03T11:30:00', text: 'Two of our pages rank for this keyword. Kept /soc-service-provider as the target and linked to it from @/solutions/mssp. Export of both positions attached.', mentions: [{ type: 'page', label: '@/solutions/mssp', path: '/solutions/mssp' }], files: [{ name: 'soc-service-provider-positions.csv', size: 118, type: 'text/csv', url: CSV }] },
  { author: 'Priya Nair', at: '2026-10-28T15:10:00', text: 'Check the rank again after the title change goes live.' },
]);
seedNotes('keyword:managed security service provider', [
  { author: 'Meera Iyer', at: '2026-11-02T09:20:00', text: 'Asked @Arjun Mehta to add a comparison table to the target page before the Q4 push.', mentions: [{ type: 'user', label: '@Arjun Mehta' }] },
]);
seedNotes('keyword:security service provider', [
  { author: 'Priya Nair', at: '2026-10-30T13:45:00', text: 'Paused new links to this keyword until the pricing page is rewritten.' },
]);
seedNotes('prompt:p9', [
  { author: 'Arjun Mehta', at: '2026-11-01T10:05:00', text: 'Our site shows up in the ChatGPT answers but not in the others. Added a comparison section to @/solutions/mssp.', mentions: [{ type: 'page', label: '@/solutions/mssp', path: '/solutions/mssp' }] },
]);
seedNotes('prompt:p39', [
  { author: 'Priya Nair', at: '2026-10-29T16:30:00', text: 'Google AI Mode cites a competitor report here. Ask @Meera Iyer for our own data page.', mentions: [{ type: 'user', label: '@Meera Iyer' }] },
  { author: 'Sanjay Rao', at: '2026-10-22T12:00:00', text: 'Run again after the schema fix.' },
]);

/** The tab label's note count, as the Pages drawer shows it: a small badge and a screen reader count. */
export function noteBadge(count, plural) {
  const badge = el('span', 'ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-neutral-subtle px-1 type-label num text-neutral-text', String(count));
  badge.setAttribute('aria-hidden', 'true');
  return [badge, el('span', 'sr-only', `, ${plural(count, 'note')}`)];
}

/** A page named in a note opens its live address: the page drawer belongs to Internal links. */
export function openSitePage(id) {
  const target = activePages().find((entry) => entry.id === id);
  if (target) window.open(`https://eventussecurity.com${target.path}`, '_blank', 'noopener');
}
