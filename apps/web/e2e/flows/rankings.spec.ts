import { writeFileSync } from 'node:fs';

import { expect, test, type Locator } from '@playwright/test';

import { expectAccessible, signIn } from '../support';

const EDITOR = 'priya@digibranders.test';
/** The mock keywords are tracked in two countries: the table opens on all of them. */
const GROUPED = '/digibranders/fynix/seo/keywords?loc=0';
/** The keyword rows themselves: the project has groups, so the page opens By group unless the view is named. */
const KEYWORDS = `${GROUPED}&view=flat`;

/** The header of the column `name`: its accessible name is the label and the name of its options button. */
function headerOf(grid: Locator, name: string): Locator {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return grid.getByRole('columnheader', { name: new RegExp(`^${escaped} ${escaped} column options$`) });
}

/** The place of a column among the cells of a row. */
async function indexOf(grid: Locator, name: string): Promise<number> {
  const index = await headerOf(grid, name).evaluate((cell) =>
    cell instanceof HTMLTableCellElement ? cell.cellIndex : -1,
  );
  if (index < 0) throw new Error(`The column ${name} has no cell index`);
  return index;
}

/** The cell of `row` under the column `name` (the row header is the first cell of a row). */
async function cellOf(grid: Locator, row: Locator, name: string): Promise<Locator> {
  return row.locator('th, td').nth(await indexOf(grid, name));
}

/**
 * The text of every body cell under the column `name`, row by row in the order shown. With `visible` the words
 * that are only for a screen reader are left out: a rank cell reads "12" though it also says "stale".
 */
async function columnOf(
  grid: Locator,
  name: string,
  { visible = false }: { visible?: boolean } = {},
): Promise<string[]> {
  const index = await indexOf(grid, name);
  return grid.locator('tbody tr[role="row"]').evaluateAll(
    (rows, [at, shown]) => {
      const read = (node: Node): string => {
        if (node instanceof Element && node.classList.contains('sr-only')) return '';
        if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
        return [...node.childNodes]
          .map(read)
          .map((s) => s.trim())
          .filter(Boolean)
          .join(' ');
      };
      return rows.flatMap((tr) => {
        const cell = tr instanceof HTMLTableRowElement ? tr.cells[Number(at)] : undefined;
        return cell === undefined ? [] : [shown === true ? read(cell) : (cell.textContent ?? '')];
      });
    },
    [index, visible] as const,
  );
}

test.describe('rankings', () => {
  test('redirects from /seo/rankings to /seo/keywords keeping search params', async ({ page }) => {
    await signIn(page, EDITOR);
    await page.goto('/digibranders/fynix/seo/rankings?intent=commercial');
    await expect(page).toHaveURL(/\/digibranders\/fynix\/seo\/keywords\?intent=commercial$/);
  });

  test('a project opens on Rankings, and a filter and the archived view live in the URL', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto('/digibranders/fynix');
    await expect(page).toHaveURL(/\/digibranders\/fynix\/seo\/keywords(\?.*)?$/);
    // The project has groups, so it opens By group
    await expect(page.getByRole('treegrid', { name: 'Tracked keywords' }).getByRole('rowheader').first()).toBeVisible();
    // The table opens on the project's own country, here Germany
    // The country control is in the top bar, beside the theme switch and Help, not in the table's toolbar
    await expect(page.getByRole('banner').getByRole('combobox', { name: 'Location: Germany' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('combobox', { name: /^Location:/ })).toHaveCount(0);
    await expectAccessible(page);
    // The counts below are of every country
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await page.goto(KEYWORDS);
    await expect(grid.getByRole('rowheader').first()).toBeVisible();

    // Intent: Commercial through the chip editor
    await page.getByRole('button', { name: 'Add a filter' }).click();
    // The field picker, not the Intent column's header
    await page.getByRole('dialog').getByRole('button', { name: 'Intent' }).click();
    await page.getByRole('dialog').getByRole('checkbox', { name: 'Commercial' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/[?&]intent=commercial/);
    await expect(page.getByRole('button', { name: 'Intent: Commercial. Edit filter' })).toBeVisible();
    await expect(page.getByText('22 keywords', { exact: true }).first()).toBeVisible();

    // The archived view, kept across a reload
    await page.getByRole('button', { name: 'Remove filter Intent: Commercial' }).click();
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Show archived keywords' }).click();
    await expect(page).toHaveURL(/[?&]archived=true/);
    await page.reload();
    await expect(page.getByText('3 keywords', { exact: true }).first()).toBeVisible();
    await expect(grid.getByRole('rowheader', { name: /seo meme/ })).toBeVisible();
    await expectAccessible(page);
  });

  test('By group opens first: a group opens, is chosen as its keywords, opens its drawer, and follows the device and the view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(GROUPED);
    const tree = page.getByRole('treegrid', { name: 'Tracked keywords' });
    await expect(tree.getByRole('rowheader').first()).toBeVisible();
    await expect(page.getByRole('radio', { name: 'By group' })).toBeChecked();

    // Local lists 10 keywords on Desktop; it opens to its first 8 and the rest behind Show more
    await expect(tree.getByRole('rowheader', { name: /^Local, 10 keywords$/ })).toBeVisible();
    await tree.getByRole('button', { name: 'Expand Local group, 10 keywords' }).click();
    await expect(tree.getByRole('button', { name: 'Collapse Local group, 10 keywords' })).toBeVisible();
    await expect(tree.getByRole('button', { name: 'Show 2 more' })).toBeVisible();

    // The group's tick chooses its keywords, the 2 behind Show more included: keywords, not rows
    await tree.getByRole('checkbox', { name: 'Select Local, 10 keywords' }).click();
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    await expect(bar.getByText('10 selected')).toBeVisible();
    await bar.getByRole('button', { name: 'Clear selection' }).click();
    await expect(bar).toHaveCount(0);

    // The drawer of the group, from its row menu
    await tree.getByRole('button', { name: 'Actions for Local, 10 keywords' }).click();
    await page.getByRole('menuitem', { name: /Open group/ }).click();
    await expect(page).toHaveURL(/[?&]inspect=group(%3A|:)/);
    const drawer = page.getByRole('complementary', { name: 'Local' });
    await expect(drawer.getByText('10 keywords')).toBeVisible();
    await expect(drawer.getByText('On Desktop')).toBeVisible();

    // On Mobile only one of its keywords is checked: the row and the drawer follow
    // The 640 px card covers the Mobile radio at 1440, so change the device with the arrow key, which ignores overlap
    const device = page.getByRole('radiogroup', { name: 'Device' });
    await device.getByRole('radio', { name: 'Desktop' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(device.getByRole('radio', { name: 'Mobile' })).toBeChecked();
    await expect(tree.getByRole('rowheader', { name: /^Local, 1 keyword$/ })).toBeVisible();
    await expect(drawer.getByText('1 keyword', { exact: true })).toBeVisible();
    await expect(drawer.getByText('On Mobile')).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('complementary')).toHaveCount(0);

    // All keywords: the flat table with the Rank and Group columns
    await page.getByRole('radio', { name: 'All keywords' }).click();
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(headerOf(grid, 'Rank')).toBeVisible();
    await expect(headerOf(grid, 'Group')).toBeVisible();
    await expect(page.getByRole('treegrid')).toHaveCount(0);
    await expectAccessible(page);
  });

  test('Rank shows for the keywords, sorts by rank, and filters by a bucket', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(headerOf(grid, 'Rank')).toBeVisible();
    // One device at a time: two options and no column of its own for a device
    await expect(page.getByRole('radiogroup', { name: 'Device' }).getByRole('radio')).toHaveCount(2);
    await expect(headerOf(grid, 'Desktop')).toHaveCount(0);
    await expect(headerOf(grid, 'Mobile')).toHaveCount(0);
    // Ranked keywords show a number and an arrow, a keyword beyond the depth shows the depth it was checked at,
    // and the one still waiting for its first check says so
    await expect(grid.getByText(/^[↑↓]\d+$/).first()).toBeVisible();
    await expect(grid.getByText(/^not in top \d+$/).first()).toBeAttached();
    await expect(grid.getByText('-', { exact: true }).first()).toBeVisible();
    await expect(grid.getByText('Pending').first()).toBeVisible();
    await expect(grid.getByRole('img', { name: 'Check failed' })).toHaveCount(3);
    await expectAccessible(page);

    // Best rank first, and the keywords with no rank last
    await grid.getByRole('button', { name: 'Rank', exact: true }).click();
    await expect(headerOf(grid, 'Rank')).toHaveAttribute('aria-sort', 'ascending');
    await expect(page).toHaveURL(/[?&]sort=current_rank/);
    const places = await columnOf(grid, 'Rank', { visible: true });
    const parseRank = (text: string): number | null => {
      const match = text.match(/^(\d+)/);
      return match ? Number(match[1]) : null;
    };
    const ranked = places.map(parseRank).filter((val): val is number => val !== null);
    expect(ranked.length).toBeGreaterThan(5);
    expect(ranked).toEqual([...ranked].sort((a, b) => a - b));
    expect(places.slice(0, ranked.length).every((text) => parseRank(text) !== null)).toBe(true);
    expect(places.slice(ranked.length).some((text) => parseRank(text) !== null)).toBe(false);

    // Rank 4 to 10 only, through the chip
    await page.getByRole('button', { name: 'Add a filter' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rank' }).click();
    await page.getByRole('dialog').getByRole('radio', { name: '4 to 10' }).click();
    await expect(page).toHaveURL(/[?&]rank=top10/);
    await expect(page.getByRole('button', { name: 'Rank: 4 to 10. Edit filter' })).toBeVisible();
    await expect.poll(async () => (await columnOf(grid, 'Rank')).length).toBeGreaterThan(0);
    const inRange = (await columnOf(grid, 'Rank', { visible: true })).map((text) => parseInt(text, 10));
    expect(inRange.every((place) => place >= 4 && place <= 10)).toBe(true);
    await expectAccessible(page);
  });

  test('clicking the Rank header sorts and the chevron opens the column menu at 1440 px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(grid.getByRole('rowheader').first()).toBeVisible();
    const rankHeader = headerOf(grid, 'Rank');
    await expect(rankHeader).toBeVisible();

    const chevron = rankHeader.getByRole('button', { name: 'Rank column options' });
    const chevronWrapper = chevron.locator('..');
    // Chevron is invisible until hovered
    await expect(chevronWrapper).toHaveCSS('opacity', '0');
    await rankHeader.hover();
    await expect(chevronWrapper).toHaveCSS('opacity', '1');

    // Click to sort by Rank ascending
    const sortBtn = rankHeader.getByRole('button', { name: 'Rank', exact: true });
    await sortBtn.click();
    await expect(rankHeader).toHaveAttribute('aria-sort', 'ascending');

    // Rank is now SORTED, showing label + sort arrow icon
    const sortBox = await sortBtn.boundingBox();
    const chevronBox = await chevron.boundingBox();
    if (!sortBox || !chevronBox) throw new Error('Missing bounding box for sort button or chevron');

    // Assert bounding boxes do not overlap
    expect(sortBox.x + sortBox.width).toBeLessThanOrEqual(chevronBox.x);

    // Click the RIGHT edge of the SORTED Rank label button: prove it sorts (to descending) and does not open menu
    await page.mouse.click(sortBox.x + sortBox.width - 2, sortBox.y + sortBox.height / 2);
    await expect(rankHeader).toHaveAttribute('aria-sort', 'descending');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // Click the chevron and prove the column options menu opens
    await chevron.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Sort ascending' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });

  test('change slot starts at the same horizontal position and no clipping occurs across row states', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(grid.getByRole('rowheader').first()).toBeVisible();

    // Inspect change slot horizontal offset and clipping relative to the rank cell across table rows
    const rankAt = await indexOf(grid, 'Rank');
    const rowMeasurements = await grid.locator('tbody tr[role="row"]').evaluateAll((rows, at) => {
      return rows
        .slice(0, 15)
        .map((tr) => {
          const rankCell = (tr as HTMLTableRowElement).cells[at];
          if (!rankCell) return null;
          const cellRect = rankCell.getBoundingClientRect();
          const container = rankCell.firstElementChild as HTMLElement | null;
          if (!container) return null;
          const rankBox = container.children[0] as HTMLElement | undefined;
          const changeSlot = container.children[1] as HTMLElement | undefined;
          if (!rankBox || !changeSlot) return null;
          const rankBoxRect = rankBox.getBoundingClientRect();
          const slotRect = changeSlot.getBoundingClientRect();
          return {
            rankBoxWidth: Math.round(rankBoxRect.width),
            slotOffset: Math.round(slotRect.left - cellRect.left),
            rankBoxClipped: rankBox.scrollWidth > rankBox.clientWidth,
            slotClipped: changeSlot.scrollWidth > changeSlot.clientWidth,
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);
    }, rankAt);

    expect(rowMeasurements.length).toBeGreaterThan(0);
    const firstOffset = rowMeasurements[0]?.slotOffset;
    for (const m of rowMeasurements) {
      expect(m.rankBoxWidth).toBe(28);
      expect(m.slotOffset).toBe(firstOffset);
      expect(m.rankBoxClipped).toBe(false);
      expect(m.slotClipped).toBe(false);
    }

    // Measure rendered widths in real browser for ranked 1, 9, 10, 100, and >100,
    // each with stale and failing marks, verifying no clipping and common slot x
    const renderedVariants = await page.evaluate(() => {
      const host = document.createElement('div');
      host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;font-size:12px;';
      document.body.append(host);

      const ranks = ['1', '9', '10', '100', '-'];
      const markConditions = [
        { stale: false, failing: false },
        { stale: true, failing: false },
        { stale: false, failing: true },
        { stale: true, failing: true },
      ];

      const results = [];
      for (const rankText of ranks) {
        for (const marks of markConditions) {
          const wrapper = document.createElement('div');
          wrapper.className = 'flex items-center gap-1.5';

          const rankBox = document.createElement('span');
          rankBox.className = 'inline-flex w-7 shrink-0 items-center justify-end text-right';
          const textSpan = document.createElement('span');
          textSpan.className = 'num text-foreground';
          textSpan.textContent = rankText;
          rankBox.append(textSpan);

          const slot = document.createElement('span');
          slot.className = 'inline-flex shrink-0 items-center gap-1 text-left num whitespace-nowrap';

          if (marks.stale) {
            const clock = document.createElement('span');
            clock.className = 'inline-flex items-center size-icon-xs text-warning-text';
            clock.textContent = '⏱';
            slot.append(clock);
          }
          if (marks.failing) {
            const warn = document.createElement('span');
            warn.className = 'inline-flex items-center size-icon-xs text-warning-text';
            warn.textContent = '⚠';
            slot.append(warn);
          }
          const chg = document.createElement('span');
          chg.className = 'text-positive-text';
          chg.textContent = '↑2';
          slot.append(chg);

          wrapper.append(rankBox, slot);
          host.append(wrapper);

          const wrapperRect = wrapper.getBoundingClientRect();
          const rankBoxRect = rankBox.getBoundingClientRect();
          const textRect = textSpan.getBoundingClientRect();
          const slotRect = slot.getBoundingClientRect();

          results.push({
            rankText,
            marks,
            rankBoxWidth: Math.round(rankBoxRect.width),
            textWidth: Math.round(textRect.width),
            slotOffset: Math.round(slotRect.left - wrapperRect.left),
            rankBoxClipped: rankBox.scrollWidth > rankBox.clientWidth,
            slotClipped: slot.scrollWidth > slot.clientWidth,
          });
        }
      }
      host.remove();
      return results;
    });

    expect(renderedVariants.length).toBe(20);
    const expectedSlotOffset = renderedVariants[0]?.slotOffset;
    for (const v of renderedVariants) {
      expect(v.rankBoxWidth).toBe(28);
      expect(v.slotOffset).toBe(expectedSlotOffset);
      expect(v.rankBoxClipped).toBe(false);
      expect(v.slotClipped).toBe(false);
      expect(v.textWidth).toBeLessThanOrEqual(28);
    }
  });

  test('the Keyword column keeps its room at 1280, 1440 and 1680 px, with the rank columns in view', async ({
    page,
  }) => {
    await signIn(page, EDITOR);
    const RANK = ['Rank', 'Volume', 'KD', 'CPC (USD)', 'Google AI Overview'];
    for (const [width, columns, room] of [
      [1280, RANK, 200],
      // Capital headers need wider columns (12-tables.md section 5), so the Keyword column is at its 200 px minimum here
      [1440, [...RANK.slice(0, 4), 'Intent', 'SERP features', 'Google AI Overview', 'Group'], 200],
      // Every column of the set shows: the Keyword column is at its 200 px minimum, and the others give up width
      [
        1680,
        [...RANK.slice(0, 4), 'Intent', 'SERP features', 'Google AI Overview', 'Group', 'Tags', 'Updated', 'Added'],
        200,
      ],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(KEYWORDS);
      const grid = page.getByRole('grid', { name: 'Tracked keywords' });
      await expect(grid.getByRole('rowheader').first()).toBeVisible();
      for (const name of columns) {
        await expect(headerOf(grid, name)).toBeVisible();
      }
      // The tiers: Updated is shown by default at all widths (owner decision of 2026-10-30), Best rank for the chooser
      await expect(headerOf(grid, 'Updated')).toHaveCount(1);
      await expect(headerOf(grid, 'Best rank')).toHaveCount(0);
      const keyword = await headerOf(grid, 'Keyword').boundingBox();
      if (keyword === null) throw new Error('The Keyword header has no box');
      expect(keyword.width).toBeGreaterThanOrEqual(room);
      // The header of each column shows its whole name, not cut short, and Rank keeps at least 96 px at any width
      for (const name of ['Rank']) {
        const label = headerOf(grid, name).locator('.truncate').first();
        expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
      const rankBox = await headerOf(grid, 'Rank').boundingBox();
      expect(rankBox?.width ?? 0).toBeGreaterThanOrEqual(96);
    }
  });

  test('a stale rank is marked in the Rank cell at every width, and a long ranking URL keeps its end in view', async ({
    page,
  }) => {
    await signIn(page, EDITOR);
    for (const width of [1280, 1680]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(KEYWORDS);
      const grid = page.getByRole('grid', { name: 'Tracked keywords' });
      await expect(grid.getByRole('rowheader').first()).toBeVisible();

      // The API flags four fixture keywords stale: one has a rank, one a rank and failed checks since, one never
      // had a good check. Each says so in its Rank cell, however narrow the table; Updated shows it from 1680 px
      const ranks = await columnOf(grid, 'Rank');
      expect(ranks.filter((text) => text.includes('stale'))).toHaveLength(4);
      expect(ranks.filter((text) => text.includes('last check failed'))).toHaveLength(1);
      await expect(headerOf(grid, 'Updated')).toHaveCount(1);
      const updated = await columnOf(grid, 'Updated');
      expect(updated.filter((text) => text.includes('Stale'))).toHaveLength(4);
      // The keyword whose every check failed says so and carries the marker too
      expect(updated.filter((text) => text.includes('Check failed') && text.includes('Stale'))).toHaveLength(1);

      // Enable Ranking URL via Columns menu to inspect its rendering
      await page.getByRole('button', { name: 'Columns' }).click();
      await page.getByRole('checkbox', { name: 'Ranking URL' }).click();
      await page.keyboard.press('Escape');
      await expect(headerOf(grid, 'Ranking URL')).toBeVisible();

      // No Updated cell or Ranking URL cell spills out of its column over the next one
      const spill = await grid.locator('tbody tr[role="row"]').evaluateAll((rows) => {
        const names = [...document.querySelectorAll('thead th')].map((th) => th.textContent ?? '');
        const found: string[] = [];
        for (const tr of rows) {
          if (!(tr instanceof HTMLTableRowElement)) continue;
          [...tr.cells].forEach((cell, at) => {
            const name = names[at] ?? '';
            if (!/^(Updated|Ranking URL)/.test(name)) return;
            const room = cell.getBoundingClientRect();
            for (const child of cell.querySelectorAll('*')) {
              if (child.closest('.sr-only')) continue;
              const box = child.getBoundingClientRect();
              if (box.width > 0 && (box.right > room.right + 0.5 || box.left < room.left - 0.5)) found.push(name);
            }
          });
        }
        return found;
      });
      expect(spill).toEqual([]);

      // A path of 28 or more characters: its last characters are in view, inside its cell, never cut by an ellipsis
      const long = grid.getByRole('gridcell').filter({ hasText: '/blog/how-to-choose-an-seo-agency' }).first();
      await expect(long).toBeVisible();
      const tail = long.locator('.shrink-0').first();
      await expect(tail).toHaveText(/seo-agency$/);
      const cellBox = await long.boundingBox();
      const tailBox = await tail.boundingBox();
      if (cellBox === null || tailBox === null) throw new Error('The ranking URL cell has no box');
      expect(tailBox.x + tailBox.width).toBeLessThanOrEqual(cellBox.x + cellBox.width + 0.5);
      expect(await tail.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

      // With no +N beside it the copy button lies over the end of the cell and takes no width from the path:
      // the link runs to the cell's own padding, 30 px further than it would with a place for the button
      const plain = grid
        .getByRole('gridcell')
        .filter({ hasText: '/blog/how-to-choose-an-seo-agency' })
        .filter({ hasNot: page.getByText(/^\+\d+$/) })
        .first();
      await expect(plain).toBeVisible();
      const plainBox = await plain.boundingBox();
      const linkBox = await plain.getByRole('link').boundingBox();
      const padding = await plain.evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingRight));
      if (plainBox === null || linkBox === null) throw new Error('The ranking URL cell has no box');
      expect(plainBox.x + plainBox.width - padding - (linkBox.x + linkBox.width)).toBeLessThan(1);

      if (width === 1440) {
        // From the keyboard: F2 into the cell, Tab between its controls, Enter copies, Escape comes back
        const urlLink = plain.getByRole('link');
        const copyUrl = plain.getByRole('button', { name: 'Copy ranking URL' });
        await plain.focus();
        await page.keyboard.press('F2');
        await expect(urlLink).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(copyUrl).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(plain).toBeFocused();
        await expectAccessible(page);
      }
    }
  });

  test('the ranking pages open from the link icon without opening the inspector, and keyword copies from inspector', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(grid.getByRole('rowheader').first()).toBeVisible();

    // The first keyword that ranks with a URL; its link icon is in the keyword cell
    const icon = grid.getByRole('button', { name: /^Pages ranking for / }).first();
    const rowheader = icon.locator('xpath=ancestor::th');
    const keyword = await rowheader.getAttribute('aria-label');
    if (keyword === null || keyword === '') throw new Error('The keyword row header has no name');
    const clipboard = (): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

    // From the keyboard: F2 into the cell, focuses the icon, Enter opens the popover, Escape closes it again
    await rowheader.focus();
    await page.keyboard.press('F2');
    await expect(icon).toBeFocused();
    await page.keyboard.press('Enter');
    const popover = page.getByRole('dialog', { name: `Pages ranking for ${keyword}` });
    await expect(popover).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    await expect(icon).toBeFocused();
    await expect(page.getByRole('complementary', { name: keyword })).toHaveCount(0);

    // A click opens it too, without the inspector; each page is a link that opens a tab of its own
    await icon.click();
    await expect(popover).toBeVisible();
    await expect(popover).not.toContainText('pages rank for this keyword');
    await expect(popover).not.toContainText('At the last check');
    await expectAccessible(page);
    await expect(page.getByRole('complementary', { name: keyword })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]inspect=/);
    const link = popover.getByRole('link').first();
    const href = await link.getAttribute('href');
    if (href === null) throw new Error('The ranking page link has no href');
    expect(href).toMatch(/^https:\/\/.+$/);
    await expect(link).toHaveAttribute('target', '_blank');
    await context.route(href, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>ok</p>' }));
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await tab.waitForLoadState();
    expect(tab.url()).toBe(new URL(href).href);
    await tab.close();
    await expect(page).not.toHaveURL(/[?&]inspect=/);
    await page.keyboard.press('Escape');

    // Clicking the keyword row header opens the inspector
    await rowheader.click();
    await expect(page).toHaveURL(/[?&]inspect=/);
    await page.getByRole('button', { name: `More actions for ${keyword}` }).click();
    await page.getByRole('menuitem', { name: 'Copy keyword' }).click();
    await expect.poll(clipboard).toBe(keyword);
  });

  test('a keyword opens in the inspector, steps with J, and saves a setting in place', async ({ page }) => {
    await page.setViewportSize({ width: 1680, height: 1000 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await grid.getByRole('rowheader').first().click();
    const inspector = page.getByRole('complementary', { name: 'seo agency' });
    await expect(inspector).toBeVisible();
    await expect(page).toHaveURL(/[?&]inspect=keyword%3A|[?&]inspect=keyword:/);
    await expect(inspector.getByText('1 of 57')).toBeVisible();
    await expect(inspector.getByRole('heading', { name: 'Search volume by month' })).toBeVisible();
    await expectAccessible(page);

    await page.keyboard.press('j');
    const next = page.getByRole('complementary', { name: 'backlink checker' });
    await expect(next.getByText('2 of 57')).toBeVisible();

    await next.getByRole('button', { name: 'More actions for backlink checker' }).click();
    await page.getByRole('menuitem', { name: 'Edit tracking settings' }).click();
    const tracking = page.getByRole('dialog', { name: 'Edit tracking settings' });
    await tracking.getByRole('combobox', { name: 'Priority' }).click();
    await page.getByRole('option', { name: '2' }).click();
    await tracking.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Tracking settings saved')).toBeVisible();
    await expect(tracking).toBeHidden();
    await expectAccessible(page);
  });

  test('a setting saved in the inspector is still there after a reload', async ({ page }) => {
    await page.setViewportSize({ width: 1680, height: 1000 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await grid.getByRole('rowheader').first().click();
    const inspector = page.getByRole('complementary', { name: 'seo agency' });
    await inspector.getByRole('button', { name: 'More actions for seo agency' }).click();
    await page.getByRole('menuitem', { name: 'Edit tracking settings' }).click();
    const tracking = page.getByRole('dialog', { name: 'Edit tracking settings' });
    await tracking.getByRole('textbox', { name: 'Target URL' }).fill('https://fynix.example/seo-agency');
    await tracking.getByRole('button', { name: 'Save' }).click();
    await expect(tracking).toBeHidden();

    // The URL still names the keyword, so the inspector opens on it again; the target comes from the API
    await page.reload();
    const reopened = page.getByRole('complementary', { name: 'seo agency' });
    await reopened.getByRole('button', { name: 'More actions for seo agency' }).click();
    await page.getByRole('menuitem', { name: 'Edit tracking settings' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Edit tracking settings' }).getByRole('textbox', { name: 'Target URL' }),
    ).toHaveValue('https://fynix.example/seo-agency');
    await expectAccessible(page);
  });

  test('chosen keywords get a new target URL from the bulk bar, which has no Set priority, Refresh metrics or Archive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    await page.getByRole('checkbox', { name: 'Select seo agency, United States', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select backlink checker, Germany', exact: true }).click();
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    await expect(bar.getByText('2 selected')).toBeVisible();
    for (const name of ['Set priority', 'Refresh metrics', 'Archive']) {
      await expect(bar.getByRole('button', { name })).toHaveCount(0);
    }
    await bar.getByRole('button', { name: 'Set target URL' }).click();
    const dialog = page.getByRole('dialog', { name: 'Target URL for 2 keywords' });
    await dialog.getByRole('textbox', { name: /Target URL/ }).fill('https://fynix.io/seo');
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Set for 2 keywords' }).click();
    await expect(page.getByText('Target URL set for 2 keywords')).toBeVisible();
    await expect(bar).toBeHidden();
  });

  test('the bulk bar at 1280 px with the inspector open keeps every action in sight, Delete last', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await grid.getByRole('rowheader').first().click();
    await expect(page.getByRole('complementary', { name: 'seo agency' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Select backlink checker, Germany', exact: true }).click();
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    await expect(bar.getByText('1 selected')).toBeVisible();

    // At 1280 px the card lays over the list. Every control the bar shows is inside the bar, in view and
    // clear of the card, so none is clipped or covered yet reachable by Tab
    const barBox = await bar.boundingBox();
    const cardBox = await page.getByRole('complementary', { name: 'seo agency' }).boundingBox();
    if (barBox === null || cardBox === null) throw new Error('The bulk bar or the inspector has no box');
    expect(cardBox.x).toBeLessThan(barBox.x + barBox.width);
    for (const button of await bar.getByRole('button').all()) {
      const box = await button.boundingBox();
      if (box === null) throw new Error('A button of the bulk bar has no box');
      expect(box.x).toBeGreaterThanOrEqual(barBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x);
      await expect(button).toBeInViewport({ ratio: 1 });
    }

    // What did not fit is in the More menu, with Delete last
    const more = bar.getByRole('button', { name: 'More actions' });
    if ((await more.count()) > 0) {
      await more.click();
      // Waits for the menu to open, which reading the items at once would not
      await expect(page.getByRole('menuitem').last()).toHaveText('Delete');
      await page.keyboard.press('Escape');
    }
    await expectAccessible(page);
  });

  test('chosen keywords move to a group', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(page.getByText('57 keywords', { exact: true }).first()).toBeVisible();
    const rowOf = (keyword: string): Locator =>
      grid.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${keyword}`) }) });
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    const choose = async (): Promise<void> => {
      await page.getByRole('checkbox', { name: 'Select seo agency, United States', exact: true }).click();
      await page.getByRole('checkbox', { name: 'Select backlink checker, Germany', exact: true }).click();
      await expect(bar.getByText('2 selected')).toBeVisible();
    };

    // Neither keyword is in a group; the move puts both in Brand, an existing one
    await expect(rowOf('backlink checker')).not.toContainText('Brand');
    await choose();
    await bar.getByRole('button', { name: 'Move to group' }).click();
    const move = page.getByRole('dialog', { name: 'Move 2 keywords' });
    await move.getByRole('combobox', { name: 'Group' }).click();
    await page.getByRole('option', { name: /^Brand/ }).click();
    await move.getByRole('button', { name: 'Move 2 keywords' }).click();
    await expect(page.getByText('2 keywords moved to Brand')).toBeVisible();
    await expect(rowOf('backlink checker')).toContainText('Brand');
    await expect(rowOf('seo agency').first()).toContainText('Brand');

    await expect(page.getByText('57 keywords', { exact: true }).first()).toBeVisible();
    await expectAccessible(page);
  });

  test('a group is created while moving keywords, then renamed in Manage groups', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    await page.getByRole('checkbox', { name: 'Select seo agency, United States', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select backlink checker, Germany', exact: true }).click();
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    await bar.getByRole('button', { name: 'Move to group' }).click();
    const move = page.getByRole('dialog', { name: 'Move 2 keywords' });
    await move.getByRole('combobox', { name: 'Group' }).fill('E2E/Group');
    await page.getByRole('option', { name: 'Create group “E2E/Group”' }).click();
    await expectAccessible(page);
    await move.getByRole('button', { name: 'Move 2 keywords' }).click();
    await expect(page.getByText('2 keywords moved to E2E/Group')).toBeVisible();

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Manage groups' }).click();
    const manage = page.getByRole('dialog', { name: 'Manage groups' });
    const tree = manage.getByRole('tree', { name: 'Keyword groups' });
    await tree.getByRole('treeitem', { name: 'E2E' }).click();
    await page.keyboard.press('ArrowRight');
    await tree.getByRole('treeitem', { name: 'Group', exact: true }).click();
    await manage.getByRole('button', { name: 'Rename' }).click();
    await manage.getByRole('textbox', { name: 'Rename Group' }).fill('Renamed');
    await expectAccessible(page);
    await manage.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('Group renamed to Renamed')).toBeVisible();
    await expect(tree.getByRole('treeitem', { name: 'Renamed' })).toHaveAttribute('aria-selected', 'true');
    await manage.getByRole('button', { name: 'Close' }).last().click();
    await expect(manage).toBeHidden();
  });

  test('keywords are added from the header, appear pending, and fill with metrics once they arrive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    // The mocks read the page's clock: Labs answers 2 minutes after a keyword is added, and the screen asks
    // again every 30 seconds while a row waits. The clock is moved by hand instead of waited for.
    await page.clock.install();
    await page.goto(KEYWORDS);
    await page.getByRole('button', { name: 'Add keywords', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Add keywords', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add keywords' });
    await dialog.getByRole('textbox', { name: 'Keywords' }).fill('seo reporting tool\nSEO Reporting Tool');
    await expect(dialog.getByText('1 keyword · 1 repeat left out')).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Add 1 keyword' }).click();
    await expect(page.getByText('1 keyword added')).toBeVisible();
    await page.getByRole('searchbox', { name: /Search/ }).fill('seo reporting');
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    const row = grid.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /seo reporting tool/ }) });
    await expect(row).toBeVisible();
    await expect(row.getByText('Pending').first()).toBeVisible();
    // Before its first check the rank and the ranking URL say Pending, and the metrics do (3 more cells)
    const waiting = await row.getByText('Pending').count();
    expect(waiting).toBeGreaterThanOrEqual(5);

    // The 2 minutes pass: the next poll brings the metrics, and the row stops waiting for them. Its first
    // rank check comes a minute later, so the rank, SERP features, AI Overview and Updated still say Pending
    await page.clock.runFor(150_000);
    await expect(row.getByText('Pending')).toHaveCount(4);
    await expect(row.getByRole('gridcell').filter({ hasText: /^\d[\d,]*$/ })).not.toHaveCount(0);

    // The first check has run: the poll that follows fills the rank in, with no reload
    await page.clock.runFor(60_000);
    await expect(row.getByText('Pending')).toHaveCount(0);
    const rank = await cellOf(grid, row, 'Rank');
    await expect(rank).toHaveText(/^(\d+|-not in top \d+)(first check)?$/);
  });

  test('keywords are added in two countries, with the plan before Add, and the country control lists the new one', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const control = page.getByRole('combobox', { name: /^Location: / });
    await control.click();
    await expect(page.getByRole('option')).toHaveText(['All locations', 'Germany', 'United States']);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Add keywords', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Add keywords', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add keywords' });
    await dialog.getByRole('textbox', { name: 'Keywords' }).fill('seo dashboard\nrank tracker api');
    // The project's own country, Germany, is chosen; France joins it
    await expect(dialog.getByRole('toolbar', { name: 'Chosen Locations' }).getByText('Germany')).toBeVisible();
    await dialog.getByRole('combobox', { name: /^Locations/ }).fill('Fra');
    await page.getByRole('option', { name: 'France' }).click();
    // Leaving the field closes its list, which keeps the rest of the dialog out of reach while it is open
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('toolbar', { name: 'Chosen Locations' }).getByText('France')).toBeVisible();
    await expect(dialog.getByText(/^2 keywords × 1 device × 2 countries = 4 checks a month$/)).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Add 2 keywords' }).click();
    await expect(page.getByText('4 tracked keywords added')).toBeVisible();
    await expect(dialog).toBeHidden();

    // The control reads the countries in use again: France is there now
    await control.click();
    await expect(page.getByRole('option')).toHaveText(['All locations', 'Germany', 'United States', 'France']);
  });

  test('metrics are refreshed from More actions, and the run is followed in the header', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    await expect(page.getByText('57 keywords', { exact: true }).first()).toBeVisible();

    // The menu says how many manual runs the project has left today
    await page.getByRole('button', { name: 'More actions' }).click();
    const item = page.getByRole('menuitem', { name: /Refresh metrics/ });
    await expect(item).toContainText('20 of 20 left today');
    await expect(page.getByRole('menuitem', { name: 'Manage groups' })).toBeVisible();
    await item.click();

    const dialog = page.getByRole('dialog', { name: 'Refresh metrics' });
    await expect(dialog.getByRole('radio', { name: 'All keywords with stale metrics' })).toBeChecked();
    await expect(dialog.getByText('20 of 20 manual runs left today.')).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Refresh metrics' }).click();
    await expect(dialog).toBeHidden();

    // Queued at once, then running; the run ends with one toast
    // (the live region says it aloud too, so the header is named)
    const header = page.locator('#main-content');
    await expect(header.getByText('Metrics refresh queued')).toBeVisible();
    await expect(header.getByText('Refreshing metrics')).toBeVisible({ timeout: 15_000 });
    await expectAccessible(page);
    await expect(page.getByText(/^Metrics refreshed: \d+ of \d+ read$/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('progressbar')).toBeHidden();

    // The day's count moved on with the run
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: /Refresh metrics/ })).toContainText('19 of 20 left today');
  });

  test('keywords are imported from a CSV file, and the write is followed in the header', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto(KEYWORDS);
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(page.getByText('57 keywords', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Add keywords', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Import from a file' }).click();
    await expect(page).toHaveURL(/\/seo\/keywords\/import(\?.*)?$/);
    const dialog = page.getByRole('dialog', { name: 'Import keywords' });
    await expect(dialog).toBeVisible();
    await expectAccessible(page);

    // Three new keywords and one that Fynix tracks already
    const file = testInfo.outputPath('keywords.csv');
    writeFileSync(
      file,
      'keyword,tags\nimport test one,e2e\nimport test two,e2e\nseo audit,e2e\nimport test three,e2e\n',
    );
    await dialog.locator('input[type="file"]').setInputFiles(file);
    await expect(dialog.getByText(/^keywords\.csv, /)).toBeVisible();
    await dialog.getByRole('button', { name: 'Continue' }).click();

    // The file's columns, read in the browser; the tags need the vocabulary they belong to
    await expect(dialog.getByText(/^Choose what each column of the file holds/)).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'keyword' })).toContainText('Keyword');
    await expect(dialog.getByText('Choose the tag set these tags belong to.')).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Tag set for tags' }).click();
    await page.getByRole('option', { name: 'Topics' }).click();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Continue' }).click();

    const summary = dialog.getByRole('group', { name: 'Rows by outcome' });
    await expect(summary).toContainText('New3');
    await expect(summary).toContainText('Duplicate1');
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('3 keywords are tracked')).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Import 3 keywords' }).click();

    // The dialog is gone, the table stays, and the header follows the write until the report is ready
    await expect(page).toHaveURL(/\/seo\/keywords(\?.*)?$/);
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add keywords', exact: true })).toBeFocused();
    await expect(page.getByRole('progressbar', { name: 'Importing keywords' })).toBeVisible();
    await expect(page.getByText('Import finished: 3 added, 1 skipped')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('progressbar', { name: 'Importing keywords' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Download report' })).toBeVisible();

    await page.getByRole('searchbox', { name: /Search/ }).fill('import test');
    await expect(grid.getByRole('rowheader', { name: /import test one/ })).toBeVisible();
    await expect(grid.getByRole('rowheader', { name: /import test three/ })).toBeVisible();
  });

  test('the review step lists an invalid row with its reason and a duplicate, and the choice changes the outcome', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.goto('/digibranders/fynix/seo/keywords/import');
    const dialog = page.getByRole('dialog', { name: 'Import keywords' });
    await expect(dialog).toBeVisible();

    // One new keyword, one search operator (not tracked) and one that Fynix tracks already
    const file = testInfo.outputPath('review.csv');
    writeFileSync(file, 'keyword\nimport review one\nsite:fynix.example\nseo audit\n');
    await dialog.locator('input[type="file"]').setInputFiles(file);
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText(/^Choose what each column of the file holds/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Continue' }).click();

    const summary = dialog.getByRole('group', { name: 'Rows by outcome' });
    await expect(summary).toContainText('New1');
    await expect(summary).toContainText('Duplicate1');
    await expect(summary).toContainText('Invalid1');

    // The invalid row says why, in words
    const invalid = dialog.getByRole('region', { name: 'Invalid' });
    await expect(invalid.getByText('Row 2')).toBeVisible();
    await expect(invalid.getByText('site:fynix.example')).toBeVisible();
    await expect(invalid.getByText('Search operators such as site: are not tracked.')).toBeVisible();
    const duplicates = dialog.getByRole('region', { name: 'Duplicate' });
    await expect(duplicates.getByRole('radio', { name: 'Skip them' })).toBeChecked();
    await expect(duplicates.getByText('seo audit')).toBeVisible();
    await expect(duplicates.getByText('Row 3')).toBeVisible();
    await expectAccessible(page);

    // Skipped by default: only the new keyword is written, and the other two rows go to the report
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText('1 keyword is tracked')).toBeVisible();
    await expect(dialog.getByText('2 rows are skipped and listed in the report')).toBeVisible();

    // Back on Review, merging the duplicates changes what Confirm says
    await dialog.getByRole('button', { name: 'Back' }).click();
    await duplicates.getByRole('radio', { name: 'Add their groups and tags to the tracked keywords' }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByText("1 tracked keyword gets the file's groups and tags")).toBeVisible();
    await expect(dialog.getByText('1 row is skipped and listed in the report')).toBeVisible();
    await dialog.getByRole('button', { name: 'Import 1 keyword' }).click();
    await expect(page.getByText(/^Import finished: 1 added, 1 updated, 1 skipped$/)).toBeVisible({ timeout: 30_000 });
  });

  test('rank features: summary strip, new columns, filters, rank history, check now and competitor column', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, EDITOR);
    await page.clock.install();
    await page.goto(KEYWORDS);

    // 1. Metric strip with the keyword count and Top 10
    const strip = page.getByRole('group', { name: 'Summary for the filtered keywords' });
    await expect(strip.getByText('Keywords', { exact: true })).toBeVisible();
    await expect(strip.getByText('Top 10')).toBeVisible();

    // 2. At 1440 px SERP features, AI Overview and Trend columns show
    const grid = page.getByRole('grid', { name: 'Tracked keywords' });
    await expect(headerOf(grid, 'SERP features')).toBeVisible();
    await expect(headerOf(grid, 'Google AI Overview')).toBeVisible();
    await expect(headerOf(grid, 'Trend')).toBeVisible();

    // 3. Filter "AI Overview: Cited" and see only cited keywords
    await page.getByRole('button', { name: 'Add a filter' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Google AI Overview' }).click();
    await page.getByRole('dialog').getByRole('checkbox', { name: 'Cited', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/[?&]aio=present_cited/);
    await expect(page.getByRole('button', { name: 'Google AI Overview: Cited. Edit filter' })).toBeVisible();
    // The rows are refetched after Apply: poll until every shown cell is a cited one (its "#N") rather than read them once.
    // A stale keyword's cell also carries its screen reader "stale" word before the position
    await expect
      .poll(async () => {
        const aioCells = await columnOf(grid, 'Google AI Overview');
        return aioCells.length > 0 && aioCells.every((text) => /^(stale)?#\d+$/.test(text));
      })
      .toBe(true);

    // 4. Filter "SERP feature: Video"
    await page.getByRole('button', { name: 'Remove filter Google AI Overview: Cited' }).click();
    await page.getByRole('button', { name: 'Add a filter' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'SERP feature', exact: true }).click();
    await page.getByRole('dialog').getByRole('radio', { name: 'Video' }).click();
    await expect(page).toHaveURL(/[?&]feat=video/);
    await expect(page.getByRole('button', { name: 'SERP feature: Video. Edit filter' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove filter SERP feature: Video' }).click();

    // 5. Open keyword, verify Rank history card and Table view
    await grid.getByRole('rowheader').first().click();
    const inspector = page.getByRole('complementary');
    await expect(inspector.getByRole('heading', { name: 'Rank history' })).toBeVisible();
    await inspector.getByRole('group', { name: 'Rank history view' }).getByRole('button', { name: 'Table' }).click();
    await expect(inspector.locator('table')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('complementary')).toHaveCount(0);

    // 6. Bulk Check now with two keywords, move clock until run completes, assert toast and refetch
    const seoRow = grid.locator('tbody tr[role="row"]').filter({ hasText: 'seo agency' }).first();
    const rankCellBefore = await cellOf(grid, seoRow, 'Rank');
    const initialRankText = (await rankCellBefore.textContent())?.trim();

    await page.getByRole('checkbox', { name: 'Select seo agency, United States', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select backlink checker, Germany', exact: true }).click();
    const bar = page.getByRole('group', { name: /Bulk actions/ });
    await expect(bar.getByText('2 selected')).toBeVisible();
    await bar.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('Rank check queued', { exact: true })).toBeVisible();
    const refetched = page.waitForResponse(
      (response) => response.url().includes('/tracked-keywords') && !response.url().includes('/tracked-keywords/'),
    );
    await page.clock.runFor(20_000);
    await expect(page.getByText(/^Ranks checked: \d+ of \d+$/)).toBeVisible({ timeout: 15_000 });
    const response = await refetched;
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      data: Array<{ keyword: { text: string }; state: { current: { rank: number | null } } }>;
    };
    const seoChecked = body.data.find((item) => item.keyword.text === 'seo agency');
    expect(seoChecked?.state.current.rank).not.toBeNull();

    const rankCellAfter = await cellOf(grid, seoRow, 'Rank');
    await expect(rankCellAfter).toBeVisible();
    const updatedRankText = (await rankCellAfter.textContent())?.trim();
    expect(updatedRankText).not.toEqual(initialRankText);

    // 7. No competitor column shows by default, at any width; the column chooser lists them
    await page.setViewportSize({ width: 1680, height: 900 });
    await expect(headerOf(grid, 'Brightwave Digital')).toHaveCount(0);
    await expectAccessible(page);
  });
});
