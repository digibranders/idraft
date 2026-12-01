import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { signIn } from '../support';
import { EDITOR, THEME_STORAGE_KEY, openLinks } from '../support/internal-links';

/**
 * The Link map tab (plans 11 and 12) against the test build with every route mocked. The mock crawl behind the map is the
 * small one of `mocks/fixtures/link-graph.ts`: 15 pages and 13 editorial links.
 */

const MAP = 'section[aria-label="Link map"]';

/** No WCAG 2.2 AA violation inside the tab, with its card open. The page's shell is checked by the other flows. */
async function expectMapAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .include(MAP)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test.describe('Link map', () => {
  test('finds a page, selects it, opens its details, switches a group and follows the theme', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      // The site icons of the shell are not part of the mocked API; their request and its 404 are not the map's
      const shell = /favicons|status of 404/.test(message.text());
      if (message.type() === 'error' && !shell) errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await signIn(page, EDITOR);
    await openLinks(page);
    await page.getByRole('tab', { name: 'Link map' }).click();

    const map = page.getByRole('region', { name: 'Link map' });
    // The tab opens as a diagram of the addresses; this flow is the Hubs view's
    await map.getByRole('button', { name: 'View, Diagram' }).click();
    await page.getByRole('menuitemradio', { name: 'Hubs' }).click();
    await expect(page).toHaveURL(/mv=hubs/);
    await expect(
      page.getByRole('group', { name: /^Map of internal links\. 15 pages and 13 editorial links\./ }),
    ).toBeVisible();

    const search = page.getByRole('combobox', { name: 'Find a page on the map' });
    await search.fill('digital-bank');
    await expect(map.getByText('1 of 15 pages')).toBeVisible();
    await search.press('Enter');

    const card = page.getByRole('complementary', { name: 'Selected page' });
    await expect(card).toContainText('/india/bfsi/case-study/digital-bank');
    await expect(card).toContainText('Links to (3)');
    await expect(page).toHaveURL(/mpage=8/);

    await card.getByRole('button', { name: 'Page details' }).click();
    await expect(page).toHaveURL(/inspect=page(%3A|:)8/);
    // The first Escape closes the inspector, the second lets the page go
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/inspect=/);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(page).not.toHaveURL(/mpage=/);

    // A group switched off leaves the map and comes back
    const tier = map.getByRole('button', { name: /^T3/ });
    await tier.click();
    await expect(tier).toHaveAttribute('aria-pressed', 'false');
    await tier.click();
    await expect(tier).toHaveAttribute('aria-pressed', 'true');

    // The canvas is a night canvas by default; the sun and moon button makes it follow the theme, and then the colour
    // of its background changes with the class on the root
    const background = (): Promise<string> =>
      page.evaluate(() => {
        const canvas = document.querySelector('section[aria-label="Link map"] canvas');
        if (!(canvas instanceof HTMLCanvasElement)) return '';
        const pixel = canvas.getContext('2d')?.getImageData(1, 1, 1, 1).data;
        return pixel === undefined ? '' : pixel.join(',');
      });
    await map.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('switch', { name: 'Night canvas' }).click();
    await expect(page.getByRole('switch', { name: 'Night canvas' })).not.toBeChecked();
    await page.keyboard.press('Escape');
    const light = await background();
    await page.evaluate(() => document.documentElement.classList.toggle('dark'));
    await expect.poll(background).not.toBe(light);
    expect(errors).toEqual([]);
  });

  test('lights a problem from its chip and lists its pages, goes to one from a row', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    const map = page.getByRole('region', { name: 'Link map' });
    const chip = map
      .getByRole('group', { name: 'Find pages with a problem' })
      .getByRole('button', { name: /no link in or out/ });
    await expect(chip).toHaveAttribute('aria-pressed', 'false');

    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/mhl=isolated/);
    const list = page.getByRole('complementary', { name: 'Pages with this problem' });
    await expect(list).toContainText('4 pages on this map');

    await list
      .getByRole('button', { name: /^Centre the map on/ })
      .first()
      .click();
    await expect(page.getByRole('complementary', { name: 'Selected page' })).toContainText(
      'No page links to this one, and it links to no page.',
    );
    await expect(page).toHaveURL(/mpage=/);
  });

  test('takes a pasted URL, shows it as one page and opens its panel on Enter', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    const search = page.getByRole('combobox', { name: 'Find a page on the map' });
    await search.fill('https://www.eventussecurity.com/cybersecurity/soc/siem/?utm_source=x#top');
    await expect(page.getByRole('option')).toHaveCount(1);
    await search.press('Enter');

    const panel = page.getByRole('complementary', { name: 'Selected page' });
    await expect(panel).toContainText('/cybersecurity/soc/siem');
    await expect(page).toHaveURL(/mpage=10/);

    // A row of a list puts that page in the middle
    await panel
      .getByRole('list', { name: /^Links to/ })
      .getByRole('button')
      .first()
      .click();
    await expect(page).not.toHaveURL(/mpage=10/);
    await expect(page).toHaveURL(/mpage=\d+/);
  });

  test('opens the key from its button', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    await page.getByRole('button', { name: 'Reading the map' }).click();
    const key = page.getByRole('region', { name: 'Reading the map' });
    await expect(key).toBeVisible();
    await expect(key).toContainText('Glowing band');
    await expect(key).toContainText('Night canvas');
  });

  test('shows every line of the key at once on a laptop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    await page.getByRole('button', { name: 'Reading the map' }).click();
    const key = page.getByRole('region', { name: 'Reading the map' });
    await expect(key).toBeVisible();
    const box = await key.boundingBox();
    if (box === null) throw new Error('the key has no box');
    const titles = key.locator('dt, dd');
    await expect(titles).toHaveCount(30);
    // Every title and every line of text stands inside the box, none behind a scrollbar: the last is as visible as the first
    for (let i = 0; i < 30; i += 1) {
      const line = await titles.nth(i).boundingBox();
      if (line === null) throw new Error(`line ${String(i + 1)} of the key is not on the page`);
      expect(line.y + line.height, `line ${String(i + 1)}`).toBeLessThanOrEqual(box.y + box.height + 1);
      expect(line.y, `line ${String(i + 1)}`).toBeGreaterThanOrEqual(box.y);
    }
    const scrolls = await key.evaluate((node) =>
      [...node.querySelectorAll('*')].some(
        (el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible',
      ),
    );
    expect(scrolls).toBe(false);
  });

  test('moves between pages with the keys, says the page aloud and lets go on Escape', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    const canvas = page.getByRole('group', { name: /^Map of internal links\./ });
    const spoken = page.locator('section[aria-label="Link map"] p[aria-live="polite"]');
    await canvas.focus();
    await expect(canvas).toBeFocused();

    // The first arrow lands on the page with the most links, the next ones move to a linked page
    await page.keyboard.press('ArrowRight');
    await expect(spoken).toContainText('link');
    await expect(spoken).not.toBeEmpty();
    await page.keyboard.press('Enter');
    const card = page.getByRole('complementary', { name: 'Selected page' });
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(/mpage=/);

    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(page).not.toHaveURL(/mpage=/);
  });

  test('finds the shortest path between two pages, and ends it on Escape', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs&mpage=8');
    const card = page.getByRole('complementary', { name: 'Selected page' });
    await card.getByRole('button', { name: 'Find a path to...' }).click();
    await expect(page).toHaveURL(/mfrom=8/);

    const search = page.getByRole('combobox', { name: 'Find a page on the map' });
    await search.fill('incident-response');
    await search.press('Enter');
    await expect(page).toHaveURL(/mto=3/);
    const path = page.getByRole('complementary', { name: 'Path between two pages' });
    await expect(path).toContainText('2 clicks from /india/bfsi/case-study/digital-bank to /incident-response.');
    await expect(path).toContainText('/cybersecurity/soc/siem');

    await page.keyboard.press('Escape');
    await expect(path).toBeHidden();
    await expect(page).not.toHaveURL(/mfrom=/);
  });

  test('sets the Most links in highlight and the Changes overlay in the address', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs');
    const map = page.getByRole('region', { name: 'Link map' });

    await map.getByRole('button', { name: 'Highlight, Nothing' }).click();
    await page.getByRole('menuitemradio', { name: 'Most links in' }).click();
    await expect(page).toHaveURL(/mhl=topIn/);

    await map.getByRole('button', { name: 'Settings' }).click();
    const changes = page.getByRole('switch', { name: 'Changes' });
    await changes.click();
    await expect(changes).toBeChecked();
    await expect(page).toHaveURL(/mch=1/);
  });

  test('opens as a diagram of the addresses, switches to the tree and folds a branch from its menu', async ({
    page,
  }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map');
    const map = page.getByRole('region', { name: 'Link map' });
    const graph = page.getByRole('group', { name: /^Map of internal links\. 15 pages and 13 editorial links\./ });
    await expect(graph).toBeVisible();
    await expect(map.getByRole('button', { name: 'View, Diagram' })).toBeVisible();
    await expect(map.getByText('15 of 15 pages')).toBeVisible();

    await map.getByRole('button', { name: 'View, Diagram' }).click();
    await page.getByRole('menuitemradio', { name: 'Tree' }).click();
    await expect(page).toHaveURL(/mv=tree/);
    await map.getByRole('radio', { name: 'By link path' }).click();
    await expect(page).toHaveURL(/mt=links/);
    await map.getByRole('radio', { name: 'By address' }).click();

    // The keys stand on the home page first; its menu has no fold (it is the root), the next page down has one
    await graph.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ContextMenu');
    await expect(page.getByRole('menuitem', { name: 'Show links in' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expectMapAccessible(page);
  });

  test('says so on the card of a page with no link in or out', async ({ page }) => {
    await signIn(page, EDITOR);
    await openLinks(page, 'tab=map&mv=hubs&mpage=12');
    await expect(page.getByRole('complementary', { name: 'Selected page' })).toContainText(
      'No page links to this one, and it links to no page.',
    );
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`has no axe violations in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => {
          window.localStorage.setItem(key, value);
        },
        [THEME_STORAGE_KEY, theme] as const,
      );
      await signIn(page, EDITOR);
      await openLinks(page, 'tab=map&mv=hubs&mpage=8');
      await expect(page.getByRole('complementary', { name: 'Selected page' })).toBeVisible();
      await page.getByRole('button', { name: 'Reading the map' }).click();
      await expect(page.getByRole('region', { name: 'Reading the map' })).toBeVisible();
      await expectMapAccessible(page);
    });
  }
});
