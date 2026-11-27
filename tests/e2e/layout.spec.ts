import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loadDemo, readItems } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('each view sets its own page title and moves focus to its heading', async ({ page }) => {
  await loadDemo(page);
  await expect(page).toHaveTitle('Demo hardware store | Stockroom');

  await page.getByRole('link', { name: 'Count', exact: true }).click();
  await expect(page).toHaveTitle('Count items | Stockroom');
  // Counting keeps the scan field focused, so a scanner can be used straight away.
  await expect(page.getByTestId('scan-input')).toBeFocused();

  await page.getByRole('link', { name: 'Variance', exact: true }).click();
  await expect(page).toHaveTitle('Variance report | Stockroom');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.getByRole('link', { name: 'Merge', exact: true }).click();
  await expect(page).toHaveTitle('Share and merge counts | Stockroom');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveTitle('Settings | Stockroom');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('the skip link stays on the current view and lands on its heading', async ({ page }) => {
  await loadDemo(page);
  await page.getByRole('link', { name: 'Variance', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.locator('a.skip').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('a dialog returns focus to the button that opened it', async ({ page }) => {
  await loadDemo(page);
  const del = page.getByRole('button', { name: 'Delete this stock-take' });
  await del.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(del).toBeFocused();
});

test('counting explains itself first and says what to do when nothing matches', async ({
  page,
}) => {
  await loadDemo(page);
  await page.getByTestId('start-count').click();
  await expect(page.getByRole('heading', { name: 'How to count' })).toBeVisible();
  const [first] = await readItems(page);
  await page.getByRole('button', { name: /^Type .* for me$/ }).click();
  await expect(page.getByTestId('scan-input')).toHaveValue(first!.sku);
  await page.getByTestId('scan-input').press('Enter');
  await expect(page.getByTestId('item-card')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How to count' })).toHaveCount(0);

  await page.getByTestId('scan-input').fill('zzzzqq');
  await page.getByTestId('scan-input').press('Enter');
  await expect(page.getByTestId('status')).toContainText('Nothing matches "zzzzqq"');
  await expect(page.getByTestId('status')).toContainText('scan the barcode');
});

test('the phone layout has no horizontal scroll at 320 and keeps the bottom tab bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await loadDemo(page);
  for (const name of ['Count', 'Variance', 'Merge', 'Overview']) {
    await page.getByRole('link', { name, exact: true }).click();
    expect(await noHorizontalScroll(page), name).toBe(true);
  }
  const box = await page.locator('nav.tabbar').boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(630);
  expect(box!.width).toBe(320);
});

test.describe('wide screens', () => {
  for (const width of [900, 1440]) {
    test(`left rail, side-by-side count and a real variance table at ${width}px`, async ({
      browser,
    }, testInfo) => {
      const ctx = await browser.newContext({
        ...testInfo.project.use,
        viewport: { width, height: 900 },
        hasTouch: false,
        isMobile: false,
      });
      const page = await ctx.newPage();
      await loadDemo(page);
      await page.getByTestId('simulate').click();
      await expect(page.getByText('Merged')).toBeVisible();

      const nav = page.locator('nav.tabbar');
      const navBox = await nav.boundingBox();
      expect(navBox!.x).toBe(0);
      expect(navBox!.width).toBeLessThan(260);
      expect(await noHorizontalScroll(page)).toBe(true);

      await page.getByRole('link', { name: 'Count', exact: true }).click();
      const main = await page.locator('.count-main').boundingBox();
      const side = await page.locator('.count-side').boundingBox();
      expect(side!.x).toBeGreaterThan(main!.x + main!.width - 1);
      await expect(page.getByRole('heading', { name: 'Your last actions' })).toBeVisible();

      await page.getByRole('link', { name: 'Variance', exact: true }).click();
      const table = page.getByTestId('variance-list');
      await expect(table).toBeVisible();
      await expect(table.locator('thead th')).toHaveCount(6);
      await expect(table.locator('tbody th[scope=row]').first()).toBeVisible();
      // Short or over is spelled out in text, not only coloured.
      await expect(table.locator('.vstatus').first()).toHaveText(/Short|Over|Match|Not counted/);
      expect(await noHorizontalScroll(page)).toBe(true);
      await ctx.close();
    });
  }

  test('axe: wide layout has no violations (light and dark)', async ({ browser }, testInfo) => {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({
        ...testInfo.project.use,
        viewport: { width: 1280, height: 900 },
        hasTouch: false,
        isMobile: false,
        colorScheme: scheme,
      });
      const page = await ctx.newPage();
      await page.goto('./');
      await expect(page.getByTestId('load-demo')).toBeVisible();
      const check = async (label: string) => {
        const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(
          r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
          `${scheme} ${label}`,
        ).toEqual([]);
      };
      await check('home');
      await loadDemo(page);
      await page.getByTestId('simulate').click();
      await expect(page.getByText('Merged')).toBeVisible();
      await check('overview');
      await page.getByRole('link', { name: 'Count', exact: true }).click();
      await check('count (first use)');
      await page.getByRole('link', { name: 'Variance', exact: true }).click();
      await expect(page.getByTestId('variance-list')).toBeVisible();
      await check('variance table');
      await page.getByRole('link', { name: 'Merge', exact: false }).first().click();
      await expect(page.getByTestId('conflicts')).toContainText('Review');
      await check('merge');
      await ctx.close();
    }
  });
});
