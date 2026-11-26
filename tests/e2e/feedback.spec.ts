import { expect, test } from '@playwright/test';
import { loadDemo, wedgeScan } from './helpers';

for (const [motion, expected] of [
  ['no-preference', 'shake'],
  ['reduce', 'none'],
] as const) {
  test(`error feedback respects prefers-reduced-motion (${motion})`, async ({
    browser,
  }, testInfo) => {
    const ctx = await browser.newContext({ ...testInfo.project.use, reducedMotion: motion });
    const page = await ctx.newPage();
    await loadDemo(page);
    await page.getByTestId('start-count').click();
    await expect(page.getByTestId('scan-input')).toBeFocused();
    await wedgeScan(page, '1234567890123');
    const status = page.getByTestId('status');
    // The message, icon and colour carry the result either way; only the movement is optional.
    await expect(status).toContainText('Unknown barcode');
    await expect(status).toHaveClass(/status-bad/);
    expect(await status.evaluate((el) => getComputedStyle(el).animationName)).toBe(expected);
    await ctx.close();
  });
}
