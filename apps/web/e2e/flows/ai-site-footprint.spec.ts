import { expect, test, type Locator, type Page } from '@playwright/test';

import { expectAccessible, signIn } from '../support';

/**
 * The Site footprint page (WP-79) against the mock API: the five tabs, both drawers with focus returning to the row,
 * brand and platform choices, adding and removing a brand, the paid read confirmation, and the page states.
 */
const ADMIN = 'tomas@digibranders.test';
const BASE = '/digibranders/fynix/ai/site-footprint';

const views = (page: Page): Locator => page.getByRole('navigation', { name: 'Site footprint views' });
const trigger = (page: Page, name: string): Locator => page.getByRole('combobox', { name: new RegExp(`^${name}: `) });

/**
 * The page never sends `mock_state` (the handler reads it for tests only), so a state is forced by adding it to the
 * footprint requests of the page, the way a test of the mock would.
 */
async function forceState(page: Page, state: string): Promise<void> {
  await page.addInitScript((forced) => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const url = new URL(request?.url ?? String(input), window.location.origin);
      if (!url.pathname.includes('/ai/site-footprint') || /\/(settings|brands)$/.test(url.pathname))
        return original(input, init);
      url.searchParams.set('mock_state', forced);
      return original(request === null ? url.toString() : new Request(url, request), init);
    };
  }, state);
}

async function open(page: Page, path = BASE): Promise<void> {
  await signIn(page, ADMIN);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Site footprint' })).toBeVisible();
}

async function choose(page: Page, name: string, option: string | RegExp): Promise<void> {
  await trigger(page, name).click();
  await page.getByRole('option', { name: option }).click();
}

test.describe('The Site footprint page (WP-79)', () => {
  test('walks the five tabs and each one draws its content', async ({ page }) => {
    await open(page);
    await expect(views(page).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
    for (const [tab, path] of [
      ['Pages', '/pages'],
      ['Prompts', '/prompts'],
      ['Competition', '/competition'],
      ['First-party reports', '/first-party'],
      ['Overview', ''],
    ] as const) {
      await views(page).getByRole('link', { name: tab }).click();
      await expect(page).toHaveURL(new RegExp(`${BASE}${path}(\\?|$)`));
      await expect(views(page).getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
    }
    await expectAccessible(page);
  });

  test('opens a page drawer and a prompt drawer and gives focus back to the row', async ({ page }) => {
    await open(page, `${BASE}/pages`);
    const pageRow = page
      .getByRole('table')
      .first()
      .getByRole('button', { name: /^Open \// })
      .first();
    await pageRow.click();
    const drawer = page.getByRole('complementary');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(pageRow).toBeFocused();

    await views(page).getByRole('link', { name: 'Prompts' }).click();
    const promptRow = page
      .getByRole('table')
      .first()
      .getByRole('button', { name: /^Open / })
      .first();
    await promptRow.click();
    await expect(page.getByRole('complementary')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('complementary')).toBeHidden();
    await expect(promptRow).toBeFocused();
  });

  test('switches the platform and shows No data for this platform for Gemini', async ({ page }) => {
    await open(page);
    await choose(page, 'Platform', 'ChatGPT');
    await expect(trigger(page, 'Platform')).toContainText('ChatGPT');
    await choose(page, 'Platform', 'Gemini');
    await expect(page.getByText('No data for this platform')).toBeVisible();
    await choose(page, 'Platform', 'All platforms');
    await expect(page.getByText('No data for this platform')).toBeHidden();
  });

  test('adds a brand, reads it as another brand and removes it', async ({ page }) => {
    await open(page);
    await trigger(page, 'Brand').click();
    await page.getByRole('option', { name: /Add a brand/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a brand' });
    await dialog.getByLabel('Domain').fill('example.org');
    await dialog.getByRole('button', { name: 'Add brand' }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger(page, 'Brand')).toContainText('example.org');
    await page.getByRole('button', { name: 'Remove brand' }).click();
    const confirm = page.getByRole('alertdialog');
    if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: /Remove/ }).click();
    await expect(page.getByText('example.org removed')).toBeVisible();
  });

  test('asks for confirmation before a paid read', async ({ page }) => {
    await open(page);
    await page
      .getByRole('button', { name: /^(Read now|Refresh now)$/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: /^(Read|Refresh) / });
    await expect(dialog.getByText(/Costs up to \$/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Confirm \$/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  for (const [state, title] of [
    ['disabled', 'Site footprint is off for this project'],
    ['market_unavailable', 'No data for this location'],
    ['no_read', /has not been read yet|have not been read yet/],
    ['no_market', 'This project has no data location'],
    ['reading', 'A read is under way'],
  ] as const) {
    test(`shows the ${state} state`, async ({ page }) => {
      await forceState(page, state);
      await open(page);
      await expect(page.getByText(title, { exact: typeof title === 'string' }).first()).toBeVisible();
    });
  }
});
