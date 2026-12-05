/* global FileReader */
/**
 * Internal links dialogs: Tier rules (spec 5.2), Import tiers from CSV (5.3) and Crawl settings (7.8).
 * Each one changes the model in il-model.js and asks the page to draw again.
 */
import { APP_BUTTON_SM, APP_ICON_BUTTON } from './il-ui.js';
import { BUTTON, FIELD, button, checkRow, icon, iconButton, toast } from './perf-ui.js';
import { INPUT, PRIMARY_DISABLED, confirmDialog, field, fieldError, openDialog } from './kw-dialog.js';
import { el } from './prompts-parts.js';
import { crawlSettings, crawls, parseTierCsv, pages, plural, refresh, pageById, rulePreviewPages, rules, setTier, state, tierBadge, tierLabel, tiers } from './il-model.js';

const SELECT = `${INPUT} pr-8`;
const MATCH = [['exact', 'Path is'], ['prefix', 'Path starts with'], ['pattern', 'Path matches']];
const SCHEDULE = [['weekly', 'Weekly'], ['biweekly', 'Every two weeks'], ['monthly', 'Monthly'], ['off', 'Off']];
export const ALERT_IMPORTANT = [['1', 'T1 only'], ['2', 'T1 and T2']];
export const ALERT_CHANNELS = [['app', 'In the app'], ['email', 'By email'], ['slack', 'In Slack']];
export const ALERT_THRESHOLD_ERROR = 'Enter a whole number from 1 to 50.';
/** True for a whole number from 1 to 50 (the text of a number input). */
export const validThreshold = (text) => /^\d+$/.test(String(text).trim()) && Number(text) >= 1 && Number(text) <= 50;

function select(options, value, label, onChange, className = SELECT) {
  const node = el('select', className);
  node.setAttribute('aria-label', label);
  options.forEach(([optionValue, text]) => {
    const option = el('option', '', text);
    option.value = optionValue;
    node.append(option);
  });
  node.value = value;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

const tierOptions = () => [...tiers.map((tier) => [tier.id, tierLabel(tier.id)]), ['none', 'Untiered']];

// -------------------------------------------------------------------------------------------------
// Tier rules

export function openRules() {
  const original = JSON.stringify(rules);
  const draft = rules.map((rule) => ({ ...rule }));
  const errors = new Map();
  const dirty = () => JSON.stringify(draft) !== original;
  let save = null;
  const syncSave = () => {
    if (save) save.disabled = !dirty();
  };
  const frame = openDialog({
    title: 'Tier rules',
    description: 'Rules tag pages by their path. The first rule that matches a page sets its tier, and a tier set by hand always wins.',
    width: 'lg',
    onCancel: () => {
      if (!dirty()) return true;
      confirmDialog({ title: 'Discard unsaved changes?', description: 'Your edits to the rules will be lost.', confirmLabel: 'Discard changes', danger: true, onConfirm: frame.close });
      return false;
    },
  });
  const list = el('ol', 'flex flex-col gap-3');
  const GHOST = APP_ICON_BUTTON;
  const SMALL_SELECT = `${FIELD} pr-6`;
  const previewText = (rule) => {
    const matching = rulePreviewPages(rule, rules.filter((saved) => saved.id !== rule.id)).length;
    return `Matches ${plural(matching, 'page')}. Sets the tier of ${plural(matching, 'page')} with the saved rules.`;
  };
  const counted = new Set();

  const move = (index, delta) => {
    [draft[index], draft[index + delta]] = [draft[index + delta], draft[index]];
    draw();
  };
  const row = (rule, index) => {
    const item = el('li', 'flex flex-col gap-1');
    const line = el('div', 'flex flex-wrap items-center gap-2');
    const preview = el('div', 'flex flex-wrap items-center gap-3 pl-8');
    const drawPreview = () => {
      syncSave();
      preview.replaceChildren();
      const message = errors.get(rule.id);
      if (message) {
        const error = el('span', 'type-meta text-negative-text', message);
        error.id = `rule-error-${rule.id}`;
        preview.append(error);
      }
      if (!counted.has(rule.id)) {
        const count = el('button', 'h-control-sm px-2 rounded-md flex items-center whitespace-nowrap type-body-strong text-foreground-secondary hover:bg-surface-hover', 'Count pages');
        count.type = 'button';
        count.setAttribute('aria-label', `Count pages for rule ${index + 1}`);
        count.addEventListener('click', () => {
          counted.add(rule.id);
          drawPreview();
        });
        preview.append(count);
        return;
      }
      preview.append(el('span', 'num type-meta text-foreground-tertiary', rule.value ? previewText(rule) : 'Enter a path to see how many pages match.'));
    };
    const input = el('input', `${FIELD} min-w-40 flex-1`);
    input.value = rule.value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', `Rule ${index + 1} path`);
    input.addEventListener('focus', () => {
      if (!counted.has(rule.id)) {
        counted.add(rule.id);
        drawPreview();
      }
    });
    input.addEventListener('input', () => {
      rule.value = input.value.trim();
      counted.add(rule.id);
      if (errors.delete(rule.id)) input.removeAttribute('aria-invalid');
      drawPreview();
    });
    const order = el('span', 'w-6 num type-label text-foreground-tertiary', String(index + 1));
    const match = select(MATCH, rule.match, `Rule ${index + 1} match type`, (value) => {
      rule.match = value;
      counted.add(rule.id);
      drawPreview();
    }, `${SMALL_SELECT} w-40`);
    const tier = select(tierOptions().filter(([id]) => id !== 'none'), rule.tier, `Rule ${index + 1} tier`, (value) => {
      rule.tier = value;
      counted.add(rule.id);
      drawPreview();
    }, `${SMALL_SELECT} w-48`);
    const up = iconButton('chevron-up', `Move rule ${index + 1} up`, () => move(index, -1), GHOST);
    up.disabled = index === 0;
    const down = iconButton('chevron-down', `Move rule ${index + 1} down`, () => move(index, 1), GHOST);
    down.disabled = index === draft.length - 1;
    const remove = iconButton('trash-2', `Delete rule ${index + 1}`, () => {
      draft.splice(index, 1);
      errors.delete(rule.id);
      draw();
    }, GHOST);
    [up, down, remove].forEach((node) => node.classList.remove('border-border', 'bg-surface', 'size-control-sm'));
    if (errors.has(rule.id)) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `rule-error-${rule.id}`);
    }
    line.append(order, match, input, tier, up, down, remove);
    item.append(line, preview);
    drawPreview();
    return item;
  };
  function draw() {
    list.replaceChildren(...draft.map(row));
    if (draft.length === 0) list.append(el('li', 'rounded-lg border border-border-subtle bg-surface-subtle px-4 py-6 type-body text-foreground-secondary', 'No rules yet. Add a rule to tag pages by URL, for example everything under /services/ as T1.'));
  }
  const add = button('Add rule', { iconName: 'plus', className: APP_BUTTON_SM, onClick: () => {
    draft.push({ id: `r${Date.now()}`, match: 'prefix', value: '/', tier: tiers[0]?.id ?? null });
    draw();
    list.lastElementChild.querySelector('input')?.focus();
  } });
  add.disabled = tiers.length === 0;
  frame.body.append(list, el('div', 'flex', ''));
  frame.body.lastChild.append(add);
  draw();

  save = button('Save rules', { className: PRIMARY_DISABLED, onClick: () => {
    errors.clear();
    draft.forEach((rule) => {
      if (!rule.value) errors.set(rule.id, 'Enter a path.');
      else if (!rule.value.startsWith('/')) errors.set(rule.id, 'Start the path with a slash.');
    });
    if (errors.size > 0) {
      draw();
      list.querySelector('[data-error]')?.closest('li').querySelector('input')?.focus();
      return;
    }
    rules.splice(0, rules.length, ...draft);
    refresh();
    frame.close();
    toast({ title: 'Rules saved', description: `${plural(rules.length, 'rule')} saved.`, tone: 'success' });
  } });
  save.disabled = true;
  frame.footer.append(save, button('Cancel', { className: BUTTON, onClick: frame.dismiss }));
}

// -------------------------------------------------------------------------------------------------
// Import tiers from CSV

export function openImportTiers() {
  const frame = openDialog({
    title: 'Import tiers from CSV',
    description: 'One page on each line, after a first line that names the columns url and tier. A tier is a code such as T1, a name, or none. Pages you list get a tier set by hand, which beats every rule.',
    width: 'md',
    onCancel: () => {
      if (text.value === '') return true;
      confirmDialog({ title: 'Discard the CSV text?', description: 'The lines you pasted will be lost.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true, onConfirm: frame.close });
      return false;
    },
  });
  const text = el('textarea', `${INPUT} h-auto min-h-40 py-2 resize-y`);
  text.rows = 8;
  text.placeholder = 'url,tier';
  text.spellcheck = false;
  text.autocomplete = 'off';
  text.setAttribute('aria-label', 'Tiers as CSV');
  const file = el('input', '');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.csv,text/csv';
  const result = el('div', 'flex flex-col gap-3');
  result.setAttribute('aria-live', 'polite');
  let checked = null;
  const apply = button('Apply tiers', { className: PRIMARY_DISABLED });
  apply.disabled = true;
  const reset = () => {
    checked = null;
    apply.disabled = true;
    apply.querySelector('span').textContent = 'Apply tiers';
    result.replaceChildren();
  };
  text.addEventListener('input', reset);
  file.addEventListener('change', () => {
    const [chosen] = file.files;
    file.value = '';
    if (!chosen) return;
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      text.value = String(reader.result);
      reset();
    });
    reader.readAsText(chosen);
  });
  const check = button('Check', { className: APP_BUTTON_SM, onClick: () => {
    checked = parseTierCsv(text.value);
    result.replaceChildren();
    const { accepted, pending, errors } = checked;
    result.className = 'mt-3 flex flex-col gap-3';
    if (accepted.length + pending.length + errors.length === 0) {
      result.append(el('p', 'type-body text-foreground-secondary', 'Nothing to import. Add the first line, then one address and tier on each line.'));
    }
    if (errors.length > 0) {
      const box = el('div', 'flex flex-col gap-2');
      const alert = el('div', 'flex items-start gap-2 rounded-md border border-negative-border bg-negative-subtle px-3 py-2 type-body text-foreground');
      alert.append(icon('circle-x', 'mt-0.5 size-icon shrink-0 text-negative-text'), el('p', '', `${plural(errors.length, 'line')} need${errors.length === 1 ? 's' : ''} fixing. Nothing is imported until every line is fixed.`));
      const list = el('ul', 'flex flex-col gap-1 pl-4 type-body text-foreground');
      errors.forEach((message) => list.append(el('li', 'list-disc', message)));
      box.append(alert, list);
      result.append(box);
    }
    const rows = [...accepted, ...pending.map((path) => ({ path, pending: true }))];
    if (rows.length > 0) {
      const section = el('section', 'flex flex-col gap-2');
      section.append(el('h3', 'type-body-strong', `${plural(rows.length, 'row')} ${rows.length === 1 ? 'is' : 'are'} ready`));
      const counts = new Map();
      accepted.forEach(({ tier }) => counts.set(tier, (counts.get(tier) ?? 0) + 1));
      const tally = el('ul', 'flex flex-wrap items-center gap-2');
      counts.forEach((count, tier) => {
        const item = el('li', 'flex items-center gap-1.5 num type-meta text-foreground-secondary');
        item.append(tierBadge(tier, { withName: true }), el('span', '', plural(count, 'row')));
        tally.append(item);
      });
      section.append(tally, el('p', 'type-meta text-foreground-secondary', 'Nothing is saved until you apply.'));
      if (pending.length > 0) section.append(el('p', 'type-meta text-foreground-secondary', `${plural(pending.length, 'row')} wait${pending.length === 1 ? 's' : ''} for a crawl that finds the address.`));
      section.append(el('p', 'type-meta text-foreground-secondary', 'This check reads the text on this page. The server checks it again when you apply, and may refuse lines this check cannot see, such as the address of another site.'));
      const table = el('table', 'w-full border-collapse');
      table.append(el('caption', 'sr-only', 'Rows to import'));
      const head = el('tr');
      ['Line', 'URL', 'Tier'].forEach((label) => {
        const th = el('th', 'h-row-header border-b border-border bg-surface-subtle px-3 text-left type-table-header text-foreground-tertiary', label);
        th.scope = 'col';
        head.append(th);
      });
      const thead = el('thead');
      thead.append(head);
      const body = el('tbody');
      rows.slice(0, 20).forEach((row, index) => {
        const tr = el('tr', 'h-row-compact border-b border-border-subtle');
        const url = el('td', 'max-w-72 truncate px-3 type-table', row.path ?? pageById(row.id).path);
        const tier = el('td', 'px-3');
        if (!row.pending) tier.append(tierBadge(row.tier));
        tr.append(el('td', 'px-3 num type-table', String(index + 2)), url, tier);
        body.append(tr);
      });
      table.append(thead, body);
      section.append(table);
      if (rows.length > 20) section.append(el('p', 'type-meta text-foreground-secondary', `Showing the first 20 of ${rows.length} rows.`));
      result.append(section);
    }
    apply.disabled = accepted.length === 0 || errors.length > 0;
    apply.querySelector('span').textContent = accepted.length > 0 ? `Apply ${plural(accepted.length, 'tier')}` : 'Apply tiers';
  } });
  apply.addEventListener('click', () => {
    if (!checked || checked.accepted.length === 0 || checked.errors.length > 0) return;
    const byTier = new Map();
    checked.accepted.forEach(({ id, tier }) => byTier.set(tier, [...(byTier.get(tier) ?? []), id]));
    byTier.forEach((ids, tier) => setTier(ids, tier));
    refresh();
    frame.close();
    toast({ title: 'Tiers imported', description: `${plural(checked.accepted.length, 'row')} applied.`, tone: 'success' });
  });
  const tools = el('div', 'mt-2 flex items-center gap-2');
  tools.append(button('Choose file', { className: APP_BUTTON_SM, onClick: () => file.click() }), check);
  const area = field('Tiers as CSV', text, { hint: 'Use full addresses that start with https://. Up to 20,000 rows. Or drop a .csv file onto the box.' });
  frame.body.append(area, file, tools, result);
  frame.footer.append(apply, button('Cancel', { className: BUTTON, onClick: frame.dismiss }));
}

// -------------------------------------------------------------------------------------------------
// Crawl settings

export function openCrawlSettings() {
  const frame = openDialog({ title: 'Crawl settings', description: 'How often the website is crawled and what the crawl covers.', width: 'md' });
  const draft = { ...crawlSettings, alerts: { ...crawlSettings.alerts } };
  const schedule = select(SCHEDULE, draft.schedule, 'Schedule', (value) => {
    draft.schedule = value;
  });
  const subdomains = el('input', INPUT);
  subdomains.value = draft.subdomains;
  subdomains.placeholder = 'blog.eventussecurity.com';
  subdomains.autocomplete = 'off';
  subdomains.addEventListener('input', () => {
    draft.subdomains = subdomains.value;
  });
  const importance = select(ALERT_IMPORTANT, String(draft.alerts.maxPosition), 'Important pages', (value) => {
    draft.alerts.maxPosition = Number(value);
  });
  const channel = select(ALERT_CHANNELS, draft.alerts.channel, 'Send the alert', (value) => {
    draft.alerts.channel = value;
  });
  const threshold = el('input', INPUT);
  threshold.type = 'number';
  threshold.min = '1';
  threshold.max = '50';
  threshold.step = '1';
  threshold.value = String(draft.alerts.threshold);
  threshold.addEventListener('input', () => {
    if (validThreshold(threshold.value)) draft.alerts.threshold = Number(threshold.value);
  });
  const thresholdSlot = el('div');
  const drawThreshold = (error) => {
    threshold.setAttribute('aria-invalid', String(Boolean(error)));
    thresholdSlot.replaceChildren(field('Alert when at least N links are lost', threshold, { hint: 'From 1 to 50', error }));
  };
  drawThreshold();
  const recent = el('table', 'w-full border-collapse');
  const head = el('tr');
  [['When', 'text-left'], ['Started by', 'text-left'], ['Pages', 'text-right'], ['Cost', 'text-right']].forEach(([label, align]) => {
    const th = el('th', `border-b border-border bg-surface-subtle px-3 py-2 type-table-header text-foreground-tertiary font-normal ${align}`, label);
    th.scope = 'col';
    head.append(th);
  });
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  crawls.forEach((crawl) => {
    const row = el('tr');
    ['', ' text-foreground-secondary', ' num text-right', ' num text-right'].forEach((extra, index) => {
      const value = [crawl.when, crawl.trigger, crawl.pages.toLocaleString('en-US'), `$${crawl.cost.toFixed(3)} est.`][index];
      row.append(el('td', `border-b border-border-subtle px-3 py-2 type-table text-foreground${extra}`, value));
    });
    body.append(row);
  });
  recent.append(thead, body);
  const panel = el('div', 'overflow-x-auto rounded-lg border border-border bg-surface');
  panel.append(recent);
  frame.body.append(
    field('Schedule', schedule, { hint: "Runs at night in the project's time zone" }),
    checkRow('Render JavaScript', draft.renderJs, (on) => {
      draft.renderJs = on;
    }),
    el('p', 'type-meta text-foreground-tertiary -mt-2 pl-2', 'For sites that build their pages in the browser. Costs 10 times as much per page.'),
    field('Allowed subdomains', subdomains, { hint: 'Comma separated, for example blog.eventussecurity.com. Leave empty to crawl only eventussecurity.com.' }),
    checkRow('Map internal links when a website is added', draft.mapOnAdd, (on) => {
      draft.mapOnAdd = on;
    }),
    el('h3', 'type-subsection-title pt-2', 'Alerts'),
    checkRow('Alert me when links to important pages are lost', draft.alerts.lostTop, (on) => {
      draft.alerts.lostTop = on;
    }),
    field('Important pages', importance),
    thresholdSlot,
    field('Send the alert', channel),
    el('h3', 'type-subsection-title pt-2', 'Recent crawls'),
    panel,
  );
  frame.footer.append(
    button('Save settings', { className: PRIMARY_DISABLED, onClick: () => {
      if (!validThreshold(threshold.value)) {
        drawThreshold(ALERT_THRESHOLD_ERROR);
        threshold.focus();
        return;
      }
      Object.assign(crawlSettings, { ...draft, subdomains: draft.subdomains.trim() });
      refresh();
      frame.close();
      toast({ title: 'Crawl settings saved', tone: 'success' });
    } }),
    button('Cancel', { className: BUTTON, onClick: frame.dismiss }),
  );
}

// -------------------------------------------------------------------------------------------------
// Add website (spec 9: the first crawl starts when a website is added)

const DOMAIN = /^(https?:\/\/)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i;

export function openAddWebsite() {
  const frame = openDialog({ title: 'Add website', description: 'The site Internal links maps for this project.', width: 'sm' });
  const input = el('input', INPUT);
  input.type = 'text';
  input.placeholder = 'eventussecurity.com';
  input.autocomplete = 'off';
  input.required = true;
  let mapNow = true;
  const holder = el('div', 'flex flex-col gap-1');
  const errorId = 'add-website-error';
  const draw = (error) => {
    input.setAttribute('aria-invalid', String(Boolean(error)));
    holder.replaceChildren(field('Website', input));
    if (error) {
      const message = fieldError(error);
      message.id = errorId;
      input.setAttribute('aria-describedby', errorId);
      holder.append(message);
      input.focus();
    } else input.removeAttribute('aria-describedby');
  };
  draw();
  const submit = () => {
    const value = input.value.trim();
    if (!value) return draw('Enter the website address.');
    if (!DOMAIN.test(value)) return draw('Enter a domain such as eventussecurity.com.');
    frame.close();
    if (mapNow) {
      state.review = 'first';
      refresh();
      return;
    }
    state.review = 'ready';
    refresh();
    toast({ title: 'Website added', description: 'Internal links will map it on the next weekly crawl, or press Crawl now.', tone: 'success' });
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    submit();
  });
  frame.body.append(
    holder,
    checkRow("Map this site's internal links now", true, (on) => {
      mapNow = on;
    }),
    el('p', 'type-meta text-foreground-tertiary -mt-2 pl-2', 'Crawls the site in the background. About $0.15 per 1,000 pages.'),
  );
  frame.footer.append(button('Add website', { className: PRIMARY_DISABLED, onClick: submit }), button('Cancel', { className: BUTTON, onClick: frame.dismiss }));
  input.focus();
}
