import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loadDemo, readItems, wedgeScan } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function expectClean(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: no violations on any screen (${scheme})`, async ({ browser }, testInfo) => {
    const ctx = await browser.newContext({ ...testInfo.project.use, colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto('./');
    await expect(page.getByTestId('load-demo')).toBeVisible();
    await expectClean(page, 'home (empty)');

    await page.goto('#/new');
    await page.getByRole('button', { name: 'Try the sample file' }).click();
    await expect(page.getByTestId('import-result')).toBeVisible();
    await expectClean(page, 'new session');
    await page.goto('#/settings');
    await expectClean(page, 'settings');

    await loadDemo(page);
    await expectClean(page, 'overview');
    await page.getByTestId('simulate').click();
    await expect(page.getByText('Merged')).toBeVisible();

    await page.getByTestId('start-count').click();
    const items = await readItems(page);
    const it = items.find((i) => i.barcode)!;
    await page.locator('[data-testid=scan-input]').fill(it.barcode);
    await page.locator('[data-testid=scan-input]').press('Enter');
    await expect(page.getByTestId('item-card')).toBeVisible();
    await expectClean(page, 'count (item selected)');
    await page.getByTestId('set-total').click();
    await expectClean(page, 'keypad dialog');
    await page.keyboard.press('Escape');
    await wedgeScan(page, '9999999999999');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectClean(page, 'unknown barcode dialog');
    await page.keyboard.press('Escape');
    await page.getByTestId('todo-tab').click();
    await expectClean(page, 'count (not counted)');

    await page.getByRole('link', { name: 'Variance', exact: true }).click();
    await expect(page.getByTestId('variance-list')).toBeVisible();
    await expectClean(page, 'variance report');
    await page.getByTestId('recount-link').click();
    await expectClean(page, 'recount');
    await page.getByRole('link', { name: 'Merge', exact: false }).first().click();
    await expect(page.getByTestId('conflicts')).toContainText('Review');
    await expectClean(page, 'merge');
    await page.goto(page.url().replace(/\/sync$/, '/labels'));
    await expect(page.getByTestId('labels')).toBeVisible();
    await expectClean(page, 'labels');
    await ctx.close();
  });
}
